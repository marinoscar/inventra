import { Injectable, type OnModuleInit } from '@nestjs/common';
import {
  AVATARS_KEY_PREFIX,
  ObjectProcessorRegistry,
  type ObjectProcessor,
  type ObjectProcessorResult,
  type StorageObject,
} from '@marinoscar/platform-api/storage';

import { EVIDENCE_MAX_BYTES, EvidenceFiles, type StoredFile } from './evidence.files';
import { SNIFF_BYTES, sniffMimeType } from './evidence.sniff';

/** What an upload may be declared as and still be a photo. The bytes decide. */
const DECLARED_PHOTO = /^(image\/|application\/octet-stream$)/i;

/**
 * Removes location data from every uploaded photo before the upload is `ready`,
 * so also when the browser did not redraw it. Required, not optional: an upload
 * whose location cannot be removed fails.
 *
 * Only what the bytes say is a JPEG, PNG, WebP or HEIC, and could be kept as
 * evidence (25 MB), is read whole or rewritten. Anything else passes untouched:
 * it is another feature's file.
 */
@Injectable()
export class EvidenceLocationProcessor implements ObjectProcessor, OnModuleInit {
  readonly name = 'strip-location';
  readonly priority = 10;

  constructor(
    private readonly registry: ObjectProcessorRegistry,
    private readonly files: EvidenceFiles,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  canProcess(object: StorageObject): boolean {
    return DECLARED_PHOTO.test(object.mimeType) && !object.storageKey.startsWith(AVATARS_KEY_PREFIX);
  }

  async process(object: StorageObject): Promise<ObjectProcessorResult> {
    return { success: true, metadata: { removed: await this.strip(object) } };
  }

  private async strip(object: StorageObject): Promise<boolean> {
    // Too large to be evidence, which `register` refuses.
    if (object.size > BigInt(EVIDENCE_MAX_BYTES)) return false;
    const file = object as StoredFile;
    const type = sniffMimeType(await this.files.head(file, SNIFF_BYTES));
    return type?.startsWith('image/') ? this.files.stripLocation(file) : false;
  }
}
