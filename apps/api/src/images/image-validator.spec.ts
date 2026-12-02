import {
  inspectImage,
  ImageError,
  MAX_IMAGE_BYTES,
  MAX_SIDE,
  MIN_SIDE,
} from './image-validator.js';
import {
  ihdr,
  jpegBytes,
  jpegSegment,
  pngBytes,
  pngChunk,
  pngFrom,
} from './image-fixtures.js';

const reason = (work: () => unknown): string => {
  try {
    work();
  } catch (error) {
    return error instanceof ImageError ? error.reason : 'other';
  }
  return 'accepted';
};

describe('image validation', () => {
  it('accepts a PNG and reports its size', () => {
    const found = inspectImage(pngBytes(32, 20));
    expect(found).toMatchObject({ kind: 'png', width: 32, height: 20 });
    expect(inspectImage(found.clean).kind).toBe('png');
  });

  it('accepts a JPEG and reports its size', () => {
    const found = inspectImage(jpegBytes(40, 24));
    expect(found).toMatchObject({ kind: 'jpeg', width: 40, height: 24 });
    expect(inspectImage(found.clean).kind).toBe('jpeg');
  });

  it('removes text, time and EXIF data from a PNG', () => {
    const noisy = pngBytes(32, 32, [
      pngChunk('tEXt', Buffer.from('GPS\0secret')),
      pngChunk('eXIf', Buffer.from('exif-data')),
      pngChunk('tIME', Buffer.alloc(7)),
      pngChunk('pHYs', Buffer.alloc(9)),
    ]);
    const found = inspectImage(noisy);
    expect(found.clean.includes(Buffer.from('secret'))).toBe(false);
    expect(found.clean.includes(Buffer.from('exif-data'))).toBe(false);
    expect(found.clean.includes(Buffer.from('pHYs'))).toBe(true);
    expect(found.clean.length).toBeLessThan(noisy.length);
  });

  it('removes EXIF and comments from a JPEG but keeps the picture data', () => {
    const noisy = jpegBytes(32, 32, [
      jpegSegment(0xe1, Buffer.from('Exif\0\0GPS-here')),
      jpegSegment(0xfe, Buffer.from('a comment')),
      jpegSegment(0xed, Buffer.from('Photoshop 3.0')),
    ]);
    const found = inspectImage(noisy);
    expect(found.clean.includes(Buffer.from('GPS-here'))).toBe(false);
    expect(found.clean.includes(Buffer.from('a comment'))).toBe(false);
    expect(found.clean.includes(Buffer.from('Photoshop'))).toBe(false);
    expect(found.clean.includes(Buffer.from('JFIF'))).toBe(true);
    expect(found.clean.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
    expect(inspectImage(found.clean).width).toBe(32);
  });

  it('refuses empty, oversized and unknown files', () => {
    expect(reason(() => inspectImage(Buffer.alloc(0)))).toBe('size');
    expect(reason(() => inspectImage(Buffer.alloc(MAX_IMAGE_BYTES + 1)))).toBe(
      'size',
    );
    expect(reason(() => inspectImage(Buffer.from('GIF89a.....')))).toBe('type');
    expect(
      reason(() =>
        inspectImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')),
      ),
    ).toBe('type');
    expect(reason(() => inspectImage(Buffer.from('RIFF....WEBPVP8 ')))).toBe(
      'type',
    );
    expect(reason(() => inspectImage(Buffer.from('%PDF-1.7')))).toBe('type');
    expect(reason(() => inspectImage(Buffer.from('MZ\x90\0\x03')))).toBe(
      'type',
    );
  });

  it('refuses sizes outside the limits', () => {
    expect(reason(() => inspectImage(pngBytes(MIN_SIDE - 1, 32)))).toBe(
      'dimensions',
    );
    expect(reason(() => inspectImage(pngBytes(MIN_SIDE, MIN_SIDE)))).toBe(
      'accepted',
    );
    expect(reason(() => inspectImage(jpegBytes(32, MIN_SIDE - 1)))).toBe(
      'dimensions',
    );
    expect(reason(() => inspectImage(jpegBytes(MAX_SIDE + 1, 32)))).toBe(
      'dimensions',
    );
    expect(reason(() => inspectImage(jpegBytes(MAX_SIDE, MAX_SIDE)))).toBe(
      'accepted',
    );
  });

  it('refuses truncated, corrupt and padded PNG files', () => {
    const good = pngBytes(32, 32);
    expect(reason(() => inspectImage(good.subarray(0, good.length - 5)))).toBe(
      'truncated',
    );
    expect(reason(() => inspectImage(good.subarray(0, 30)))).toBe('truncated');
    const flipped = Buffer.from(good);
    flipped[good.length - 20] ^= 0xff;
    expect(reason(() => inspectImage(flipped))).toBe('corrupt');
    expect(
      reason(() =>
        inspectImage(
          Buffer.concat([good, Buffer.from('<?php system($_GET[1]); ?>')]),
        ),
      ),
    ).toBe('trailing_data');
    expect(
      reason(() =>
        inspectImage(Buffer.concat([good, pngChunk('IEND', Buffer.alloc(0))])),
      ),
    ).toBe('trailing_data');
    expect(
      reason(() =>
        inspectImage(pngBytes(32, 32, [pngChunk('ABCD', Buffer.alloc(2))])),
      ),
    ).toBe('unsupported');
    expect(
      reason(() =>
        inspectImage(
          Buffer.concat([
            Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
            pngChunk('IDAT', Buffer.alloc(3)),
          ]),
        ),
      ),
    ).toBe('corrupt');
  });

  it('refuses truncated, corrupt and padded JPEG files', () => {
    const good = jpegBytes(32, 32);
    expect(reason(() => inspectImage(good.subarray(0, good.length - 2)))).toBe(
      'truncated',
    );
    expect(reason(() => inspectImage(good.subarray(0, 10)))).toBe('truncated');
    expect(
      reason(() =>
        inspectImage(
          Buffer.concat([good, Buffer.from('<script>alert(1)</script>')]),
        ),
      ),
    ).toBe('trailing_data');
    expect(
      reason(() =>
        inspectImage(
          Buffer.concat([good.subarray(0, 2), Buffer.from('not a marker')]),
        ),
      ),
    ).toBe('type');
    expect(
      reason(() =>
        inspectImage(
          Buffer.concat([good.subarray(0, 3), Buffer.from('not a marker')]),
        ),
      ),
    ).toBe('truncated');
    expect(
      reason(() => inspectImage(Buffer.from([0xff, 0xd8, 0xff, 0xd9]))),
    ).toBe('corrupt');
    const lossless = Buffer.from(good);
    const at = lossless.indexOf(Buffer.from([0xff, 0xc0]));
    lossless[at + 1] = 0xc3;
    expect(reason(() => inspectImage(lossless))).toBe('unsupported');
    const deep = Buffer.from(good);
    deep[deep.indexOf(Buffer.from([0xff, 0xc0])) + 4] = 12;
    expect(reason(() => inspectImage(deep))).toBe('corrupt');
  });

  it('never lets a script survive inside a metadata segment', () => {
    const wrapped = jpegBytes(32, 32, [
      jpegSegment(0xe1, Buffer.from('<script>alert(1)</script>')),
    ]);
    const out = inspectImage(wrapped).clean;
    expect(out.includes(Buffer.from('<script>'))).toBe(false);
  });

  it('refuses a PNG without picture data or with a bad header or end', () => {
    const empty = Buffer.alloc(0);
    expect(
      reason(() =>
        inspectImage(pngFrom([ihdr(32, 32, 8, 0), pngChunk('IEND', empty)])),
      ),
    ).toBe('truncated');
    const idat = pngChunk('IDAT', Buffer.from([1, 2, 3]));
    expect(
      reason(() =>
        inspectImage(
          pngFrom([ihdr(32, 32, 8, 0), idat, pngChunk('IEND', empty)]),
        ),
      ),
    ).toBe('accepted');
    for (const [depth, color] of [
      [3, 0],
      [8, 1],
      [16, 3],
      [1, 2],
      [8, 5],
      [0, 0],
    ]) {
      expect({
        depth,
        color,
        result: reason(() =>
          inspectImage(
            pngFrom([
              ihdr(32, 32, depth, color),
              idat,
              pngChunk('IEND', empty),
            ]),
          ),
        ),
      }).toEqual({ depth, color, result: 'corrupt' });
    }
    expect(
      reason(() =>
        inspectImage(
          pngFrom([ihdr(32, 32, 8, 0, 2), idat, pngChunk('IEND', empty)]),
        ),
      ),
    ).toBe('corrupt');
    expect(
      reason(() =>
        inspectImage(
          pngFrom([
            ihdr(32, 32, 8, 0),
            idat,
            pngChunk('IEND', Buffer.from([0])),
          ]),
        ),
      ),
    ).toBe('corrupt');
  });
});
