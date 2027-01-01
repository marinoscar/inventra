import { Injectable, type OnModuleInit } from '@nestjs/common';
import {
  AVATARS_KEY_PREFIX,
  ObjectProcessorRegistry,
  type ObjectProcessor,
  type ObjectProcessorResult,
  type StorageObject,
} from '@marinoscar/platform-api/storage';

import { EvidenceFiles, type StoredFile } from './evidence.files';

/** What an upload may be declared as and still be a photo. The register command reads the bytes whatever was declared. */
const DECLARED_PHOTO = /^(image\/|application\/octet-stream$)/i;

/**
 * Removes location data from every uploaded photo before the upload is `ready`,
 * so also when the browser did not redraw it. Required, not optional: an upload
 * whose location cannot be removed fails.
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
    const removed = await this.files.stripLocation(object as StoredFile);
    return { success: true, metadata: { removed } };
  }
}
