import { fields, invalid } from '../auth/body.js';
import { MAX_IMAGE_BYTES } from '../images/image-validator.js';
import { isUuid } from './catalog-admin.input.js';

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

export function parseUpload(input: unknown): {
  bytes: Buffer;
  variantId: string | null;
} {
  const body = fields(input, ['data', 'variantId']);
  const data = body.data;
  if (
    typeof data !== 'string' ||
    data.length === 0 ||
    data.length % 4 !== 0 ||
    data.length > Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 4 ||
    !BASE64.test(data)
  ) {
    throw invalid();
  }
  let variantId: string | null = null;
  if (Object.prototype.hasOwnProperty.call(body, 'variantId')) {
    if (body.variantId !== null) {
      if (!isUuid(body.variantId)) {
        throw invalid();
      }
      variantId = body.variantId;
    }
  }
  return { bytes: Buffer.from(data, 'base64'), variantId };
}

export function parsePosition(input: unknown): number {
  const body = fields(input, ['position']);
  const value = body.position;
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > 99
  ) {
    throw invalid();
  }
  return value;
}
