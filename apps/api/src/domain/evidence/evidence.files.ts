import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';

import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { JobsService } from '@marinoscar/platform-api/jobs';
import { ObjectsService, StorageProviderRouter, type StorageProvider } from '@marinoscar/platform-api/storage';
import { Prisma } from '@prisma/client';

import { evidenceError } from './evidence.errors';
import { LocationCheckError, removeLocation } from './evidence.location';
import { EVIDENCE_MIME_TYPES, SNIFF_BYTES, sniffMimeType, type EvidenceMimeType } from './evidence.sniff';

export const EVIDENCE_MAX_BYTES = 25 * 1024 * 1024;
/** The page of a PDF as the browser drew it: untrusted, so small and of a bounded size. */
export const PDF_PAGE_MAX_BYTES = 5 * 1024 * 1024;
export const PDF_PAGE_MAX_SIDE = 4096;
export const PDF_PAGE_MIME_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp'];
/** How long a link to a file works. */
export const EVIDENCE_LINK_SECONDS = 5 * 60;

/** The job type. Permanent once jobs of this type exist: never rename it. */
export const EVIDENCE_OBJECT_REMOVE_JOB = 'evidence.object.remove';

export const EVIDENCE_PREVIEW_JOB = 'evidence.preview.render';
/** The registered storage prefix of the small versions (`src/platform/storage/storage-prefixes.ts`). */
export const EVIDENCE_PREVIEWS_PREFIX_ID = 'evidence-previews';

/** What a storage row says about where its bytes are. */
export interface StoredFile {
  storageKey: string;
  storageProvider: string;
  bucket: string | null;
  mimeType: string;
}

/** A photo whose metadata is past the work budgets is refused, not kept unchecked. */
function withoutLocation(bytes: Buffer): Buffer | null {
  try {
    return removeLocation(bytes);
  } catch (error) {
    if (error instanceof LocationCheckError) throw evidenceError('EVIDENCE_NOT_CHECKABLE');
    throw error;
  }
}

/** What goes with the file, for the platform's own delete (which also audits it). */
export interface RemovePayload {
  objectId: string;
  orgId: string;
  userId: string;
}

/** The bytes behind evidence: reading, signing and removing, through the platform's storage slice. */
@Injectable()
export class EvidenceFiles {
  private readonly logger = new Logger(EvidenceFiles.name);

  constructor(
    private readonly router: StorageProviderRouter,
    private readonly objects: ObjectsService,
    private readonly jobs: JobsService,
  ) {}

  /** The whole file, refused past the evidence limit. */
  async read(file: StoredFile): Promise<Buffer> {
    const provider = await this.router.forObject(file);
    const stream = await provider.download(file.storageKey);
    const chunks: Buffer[] = [];
    let size = 0;
    // Leaving the loop early destroys the stream.
    for await (const chunk of stream) {
      const bytes = Buffer.from(chunk as Uint8Array);
      size += bytes.length;
      if (size > EVIDENCE_MAX_BYTES) throw evidenceError('EVIDENCE_TOO_LARGE');
      chunks.push(bytes);
    }
    return Buffer.concat(chunks);
  }

  /** The first `length` bytes, or all of a shorter file. */
  async head(file: StoredFile, length: number): Promise<Buffer> {
    const provider = await this.router.forObject(file);
    const stream = await provider.download(file.storageKey);
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of stream) {
      const bytes = Buffer.from(chunk as Uint8Array);
      chunks.push(bytes);
      size += bytes.length;
      if (size >= length) break;
    }
    return Buffer.concat(chunks).subarray(0, length);
  }

  /** The store that new files go to. */
  async activeStore(): Promise<{ provider: StorageProvider }> {
    return { provider: await this.router.forLocation(null) };
  }

  async write(provider: StorageProvider, key: string, bytes: Buffer, mimeType: string): Promise<void> {
    await provider.upload(key, Readable.from([bytes]), { mimeType });
  }

  /** Rewrites a file without its location data. True when there was some. */
  async stripLocation(file: StoredFile): Promise<boolean> {
    const cleaned = removeLocation(await this.read(file));
    if (!cleaned) return false;
    await this.write(await this.router.forObject(file), file.storageKey, cleaned, file.mimeType);
    return true;
  }

  /**
   * Reads the bytes to see what they really are and to hash them. A photo that
   * still says where it was taken is rewritten first, whatever it was declared
   * as, so the stored file and its hash are without it.
   */
  async inspect(file: StoredFile): Promise<{ sha256: string; sizeBytes: number; mimeType: EvidenceMimeType }> {
    let bytes = await this.read(file);
    const mimeType = sniffMimeType(bytes.subarray(0, SNIFF_BYTES));
    if (!mimeType) throw evidenceError('EVIDENCE_TYPE_NOT_ALLOWED');
    const cleaned = mimeType.startsWith('image/') ? withoutLocation(bytes) : null;
    if (cleaned) {
      bytes = cleaned;
      await this.write(await this.router.forObject(file), file.storageKey, bytes, mimeType);
    }
    return { sha256: createHash('sha256').update(bytes).digest('hex'), sizeBytes: bytes.length, mimeType };
  }

  /**
   * A link that expires. The store serves the type declared at upload, so a file
   * declared as anything else is handed over as a download, never rendered.
   */
  async signedUrl(file: StoredFile): Promise<string> {
    const provider = await this.router.forObject(file);
    const inline = (EVIDENCE_MIME_TYPES as readonly string[]).includes(file.mimeType.toLowerCase());
    return provider.getSignedDownloadUrl(file.storageKey, {
      expiresIn: EVIDENCE_LINK_SECONDS,
      responseContentDisposition: inline ? 'inline' : 'attachment',
    });
  }

  /**
   * Removes a file that no evidence uses, bytes and row. Called after the
   * commit that let go of it; if the store cannot be reached, a job retries.
   */
  async remove(payload: RemovePayload): Promise<void> {
    try {
      await this.removeNow(payload);
    } catch (error) {
      this.logger.warn(`Could not remove storage object ${payload.objectId}, queued: ${error instanceof Error ? error.message : String(error)}`);
      await this.jobs.enqueue({
        type: EVIDENCE_OBJECT_REMOVE_JOB,
        reason: 'rerun',
        subjectType: 'storage_object',
        subjectId: payload.objectId,
        payload: { ...payload },
        orgId: payload.orgId,
      });
    }
  }

  /** The platform's delete, which also takes an object nobody owns. Already gone is done. */
  async removeNow({ objectId, orgId, userId }: RemovePayload): Promise<void> {
    try {
      await this.objects.delete(objectId, userId, orgId, { canDeleteAny: true });
    } catch (error) {
      const gone = error instanceof NotFoundException || (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025');
      if (!gone) throw error;
    }
  }
}
