import { createHash } from 'node:crypto';

import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { JobsService } from '@marinoscar/platform-api/jobs';
import { ObjectsService, StorageProviderRouter } from '@marinoscar/platform-api/storage';
import { Prisma } from '@prisma/client';

import { evidenceError } from './evidence.errors';
import { EVIDENCE_MIME_TYPES, SNIFF_BYTES, sniffMimeType, type EvidenceMimeType } from './evidence.sniff';

export const EVIDENCE_MAX_BYTES = 25 * 1024 * 1024;
/** How long a link to a file works. */
export const EVIDENCE_LINK_SECONDS = 5 * 60;

/** The job type. Permanent once jobs of this type exist: never rename it. */
export const EVIDENCE_OBJECT_REMOVE_JOB = 'evidence.object.remove';

/** What a storage row says about where its bytes are. */
export interface StoredFile {
  storageKey: string;
  storageProvider: string;
  bucket: string | null;
  mimeType: string;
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

  /** Reads the bytes as a stream to hash them and to see what they really are. */
  async inspect(file: StoredFile): Promise<{ sha256: string; sizeBytes: number; mimeType: EvidenceMimeType }> {
    const provider = await this.router.forObject(file);
    const stream = await provider.download(file.storageKey);
    const hash = createHash('sha256');
    let head = Buffer.alloc(0);
    let sizeBytes = 0;
    // Leaving the loop early destroys the stream.
    for await (const chunk of stream) {
      const bytes = Buffer.from(chunk as Uint8Array);
      sizeBytes += bytes.length;
      if (sizeBytes > EVIDENCE_MAX_BYTES) throw evidenceError('EVIDENCE_TOO_LARGE');
      hash.update(bytes);
      if (head.length < SNIFF_BYTES) head = Buffer.concat([head, bytes.subarray(0, SNIFF_BYTES - head.length)]);
    }
    const mimeType = sniffMimeType(head);
    if (!mimeType) throw evidenceError('EVIDENCE_TYPE_NOT_ALLOWED');
    return { sha256: hash.digest('hex'), sizeBytes, mimeType };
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
