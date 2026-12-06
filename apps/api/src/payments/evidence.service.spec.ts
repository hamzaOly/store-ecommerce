import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  ImagesUnavailableError,
  type ImageScanner,
  type ImageStore,
} from '../images/image-store.js';
import { jpegBytes, pngBytes } from '../images/image-fixtures.js';
import { MemoryImageStore } from '../../test/support/memory-image-store.js';
import { EvidenceService } from './evidence.service.js';

const clean: ImageScanner = { scan: () => Promise.resolve('CLEAN') };
const rejecting: ImageScanner = { scan: () => Promise.resolve('REJECTED') };
const down: ImageStore = {
  put: () => Promise.reject(new ImagesUnavailableError('down')),
  get: () => Promise.reject(new ImagesUnavailableError('down')),
};
const broken: ImageStore = {
  put: () => Promise.reject(new Error('disk')),
  get: () => Promise.reject(new Error('disk')),
};

describe('EvidenceService', () => {
  const order = randomUUID();

  it('stores a clean image and returns its hash and type', async () => {
    const store = new MemoryImageStore();
    const saved = await new EvidenceService(store, clean).save(
      order,
      pngBytes(32, 32),
    );
    expect(saved.mediaType).toBe('image/png');
    expect(saved.key.startsWith(`evidence/${order}/`)).toBe(true);
    expect(saved.sha256).toHaveLength(32);
    const read = await new EvidenceService(store, clean).read(saved.key);
    expect(read?.mediaType).toBe('image/png');
    expect(read?.bytes.length).toBe(saved.size);
  });

  it('keeps a jpeg as a jpeg', async () => {
    const saved = await new EvidenceService(new MemoryImageStore(), clean).save(
      order,
      jpegBytes(32, 32),
    );
    expect(saved.mediaType).toBe('image/jpeg');
    expect(saved.key.endsWith('.jpg')).toBe(true);
  });

  it('rejects bytes that are not an image', async () => {
    await expect(
      new EvidenceService(new MemoryImageStore(), clean).save(
        order,
        Buffer.from('not an image'),
      ),
    ).rejects.toMatchObject({ response: { error: 'invalid_image' } });
  });

  it('rejects an image the scanner refuses and stores nothing', async () => {
    const store = new MemoryImageStore();
    await expect(
      new EvidenceService(store, rejecting).save(order, pngBytes(32, 32)),
    ).rejects.toMatchObject({
      response: { error: 'invalid_image', reason: 'scan' },
    });
    expect(store.files.size).toBe(0);
  });

  it('answers 503 when the store is down and rethrows other errors', async () => {
    await expect(
      new EvidenceService(down, clean).save(order, pngBytes(32, 32)),
    ).rejects.toMatchObject({ response: { error: 'evidence_unavailable' } });
    await expect(
      new EvidenceService(broken, clean).save(order, pngBytes(32, 32)),
    ).rejects.toThrow('disk');
  });

  it('reads nothing for a foreign key or a missing file', async () => {
    const service = new EvidenceService(new MemoryImageStore(), clean);
    expect(await service.read('products/x.png')).toBeNull();
    expect(
      await service.read(`evidence/${order}/${randomUUID()}.png`),
    ).toBeNull();
  });

  it('maps store failures on read', async () => {
    const key = `evidence/${order}/${randomUUID()}.png`;
    await expect(
      new EvidenceService(down, clean).read(key),
    ).rejects.toMatchObject({ response: { error: 'evidence_unavailable' } });
    await expect(new EvidenceService(broken, clean).read(key)).rejects.toThrow(
      'disk',
    );
  });
});
