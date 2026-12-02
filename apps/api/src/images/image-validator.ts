import { crc32 } from 'node:zlib';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MIN_SIDE = 16;
export const MAX_SIDE = 4096;

export type ImageKind = 'png' | 'jpeg';

export class ImageError extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

export type Inspected = {
  kind: ImageKind;
  width: number;
  height: number;
  clean: Buffer;
};

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const PNG_KEEP = new Set([
  'IHDR',
  'PLTE',
  'IDAT',
  'IEND',
  'tRNS',
  'gAMA',
  'cHRM',
  'sRGB',
  'sBIT',
  'bKGD',
  'pHYs',
]);
const PNG_CRITICAL = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND']);
const PNG_COLOR: Record<number, number[]> = {
  0: [1, 2, 4, 8, 16],
  2: [8, 16],
  3: [1, 2, 4, 8],
  4: [8, 16],
  6: [8, 16],
};

function checkSize(width: number, height: number): void {
  if (
    width < MIN_SIDE ||
    height < MIN_SIDE ||
    width > MAX_SIDE ||
    height > MAX_SIDE
  ) {
    throw new ImageError('dimensions');
  }
}

function inspectPng(bytes: Buffer): Inspected {
  const kept: Buffer[] = [PNG_SIGNATURE];
  let offset = PNG_SIGNATURE.length;
  let width = 0;
  let height = 0;
  let first = true;
  let data = false;
  let ended = false;
  while (offset < bytes.length) {
    if (ended) {
      throw new ImageError('trailing_data');
    }
    if (offset + 12 > bytes.length) {
      throw new ImageError('truncated');
    }
    const length = bytes.readUInt32BE(offset);
    if (length > 0x7fffffff || offset + 12 + length > bytes.length) {
      throw new ImageError('truncated');
    }
    const type = bytes.toString('latin1', offset + 4, offset + 8);
    if (!/^[A-Za-z]{4}$/.test(type)) {
      throw new ImageError('corrupt');
    }
    const end = offset + 12 + length;
    if (
      crc32(bytes.subarray(offset + 4, end - 4)) !== bytes.readUInt32BE(end - 4)
    ) {
      throw new ImageError('corrupt');
    }
    if (first && (type !== 'IHDR' || length !== 13)) {
      throw new ImageError('corrupt');
    }
    if (type === 'IHDR') {
      if (!first) {
        throw new ImageError('corrupt');
      }
      width = bytes.readUInt32BE(offset + 8);
      height = bytes.readUInt32BE(offset + 12);
      const depth = bytes[offset + 16];
      const color = bytes[offset + 17];
      if (
        !(PNG_COLOR[color] ?? []).includes(depth) ||
        bytes[offset + 18] !== 0 ||
        bytes[offset + 19] !== 0 ||
        bytes[offset + 20] > 1
      ) {
        throw new ImageError('corrupt');
      }
      checkSize(width, height);
    }
    first = false;
    if (type === 'IDAT') {
      data = true;
    }
    if (type === 'IEND') {
      if (length !== 0) {
        throw new ImageError('corrupt');
      }
      ended = true;
    }
    const critical = type[0] === type[0].toUpperCase();
    if (critical && !PNG_CRITICAL.has(type)) {
      throw new ImageError('unsupported');
    }
    if (PNG_KEEP.has(type)) {
      kept.push(bytes.subarray(offset, end));
    }
    offset = end;
  }
  if (!ended || !data) {
    throw new ImageError('truncated');
  }
  return { kind: 'png', width, height, clean: Buffer.concat(kept) };
}

const SOF = new Set([0xc0, 0xc1, 0xc2]);
const SOF_OTHER = new Set([
  0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

function inspectJpeg(bytes: Buffer): Inspected {
  const kept: Buffer[] = [bytes.subarray(0, 2)];
  let offset = 2;
  let width = 0;
  let height = 0;
  let frame = false;
  let scan = false;
  for (;;) {
    if (offset + 2 > bytes.length || bytes[offset] !== 0xff) {
      throw new ImageError('corrupt');
    }
    while (bytes[offset + 1] === 0xff) {
      offset += 1;
      if (offset + 2 > bytes.length) {
        throw new ImageError('truncated');
      }
    }
    const marker = bytes[offset + 1];
    if (marker === 0xd9) {
      if (!frame || !scan) {
        throw new ImageError('corrupt');
      }
      if (offset + 2 !== bytes.length) {
        throw new ImageError('trailing_data');
      }
      kept.push(bytes.subarray(offset, offset + 2));
      break;
    }
    if (marker === 0x00 || marker === 0xd8) {
      throw new ImageError('corrupt');
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      kept.push(bytes.subarray(offset, offset + 2));
      offset += 2;
      continue;
    }
    if (offset + 4 > bytes.length) {
      throw new ImageError('truncated');
    }
    const length = bytes.readUInt16BE(offset + 2);
    const end = offset + 2 + length;
    if (length < 2 || end > bytes.length) {
      throw new ImageError('truncated');
    }
    if (SOF_OTHER.has(marker)) {
      throw new ImageError('unsupported');
    }
    if (SOF.has(marker)) {
      if (frame || length < 8 || bytes[offset + 4] !== 8) {
        throw new ImageError('corrupt');
      }
      height = bytes.readUInt16BE(offset + 5);
      width = bytes.readUInt16BE(offset + 7);
      checkSize(width, height);
      frame = true;
    }
    const drop = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!drop) {
      kept.push(bytes.subarray(offset, end));
    }
    offset = end;
    if (marker === 0xda) {
      scan = true;
      const start = offset;
      while (
        offset + 1 < bytes.length &&
        !(
          bytes[offset] === 0xff &&
          bytes[offset + 1] !== 0x00 &&
          !(bytes[offset + 1] >= 0xd0 && bytes[offset + 1] <= 0xd7)
        )
      ) {
        offset += 1;
      }
      if (offset + 1 >= bytes.length || offset === start) {
        throw new ImageError('truncated');
      }
      kept.push(bytes.subarray(start, offset));
    }
  }
  return { kind: 'jpeg', width, height, clean: Buffer.concat(kept) };
}

export function inspectImage(bytes: Buffer): Inspected {
  if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) {
    throw new ImageError('size');
  }
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return inspectPng(bytes);
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return inspectJpeg(bytes);
  }
  throw new ImageError('type');
}
