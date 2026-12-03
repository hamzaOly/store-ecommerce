import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  EVIDENCE_STORE,
  IMAGE_SCANNER,
  ImagesUnavailableError,
  isEvidenceKey,
  type ImageScanner,
  type ImageStore,
} from '../images/image-store.js';
import { ImageError, inspectImage } from '../images/image-validator.js';

export type SavedEvidence = {
  key: string;
  sha256: Buffer;
  mediaType: string;
  size: number;
};

@Injectable()
export class EvidenceService {
  constructor(
    @Inject(EVIDENCE_STORE) private readonly store: ImageStore,
    @Inject(IMAGE_SCANNER) private readonly scanner: ImageScanner,
  ) {}

  async save(orderId: string, bytes: Buffer): Promise<SavedEvidence> {
    let inspected;
    try {
      inspected = inspectImage(bytes);
    } catch (error) {
      if (error instanceof ImageError) {
        throw new BadRequestException({
          error: 'invalid_image',
          reason: error.reason,
        });
      }
      throw error;
    }
    if ((await this.scanner.scan(inspected.clean)) !== 'CLEAN') {
      throw new BadRequestException({ error: 'invalid_image', reason: 'scan' });
    }
    const png = inspected.kind === 'png';
    const key = `evidence/${orderId}/${randomUUID()}.${png ? 'png' : 'jpg'}`;
    try {
      await this.store.put(key, inspected.clean);
    } catch (error) {
      if (error instanceof ImagesUnavailableError) {
        throw new ServiceUnavailableException({
          error: 'evidence_unavailable',
        });
      }
      throw error;
    }
    return {
      key,
      sha256: createHash('sha256').update(inspected.clean).digest(),
      mediaType: png ? 'image/png' : 'image/jpeg',
      size: inspected.clean.length,
    };
  }

  async read(
    key: string,
  ): Promise<{ bytes: Buffer; mediaType: string } | null> {
    if (!isEvidenceKey(key)) {
      return null;
    }
    try {
      const bytes = await this.store.get(key);
      return bytes === null
        ? null
        : {
            bytes,
            mediaType: key.endsWith('.png') ? 'image/png' : 'image/jpeg',
          };
    } catch (error) {
      if (error instanceof ImagesUnavailableError) {
        throw new ServiceUnavailableException({
          error: 'evidence_unavailable',
        });
      }
      throw error;
    }
  }
}
