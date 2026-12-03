import type { ImageStore } from '../../src/images/image-store.js';

export class MemoryImageStore implements ImageStore {
  readonly files = new Map<string, Buffer>();

  put(key: string, bytes: Buffer): Promise<void> {
    this.files.set(key, Buffer.from(bytes));
    return Promise.resolve();
  }

  get(key: string): Promise<Buffer | null> {
    return Promise.resolve(this.files.get(key) ?? null);
  }
}
