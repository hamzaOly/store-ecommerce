import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  FilesystemImageStore,
  imageStoreFromEnv,
  ImagesUnavailableError,
  isImageKey,
  MissingImageStore,
} from './image-store.js';

const P = '01a23631-61a1-7185-bfbc-ac10fc015cc2';
const I = '01a23631-61a4-7c2f-a99c-35a8a38b7ce2';
const KEY = `products/${P}/${I}.png`;

describe('image store', () => {
  let root = '';

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'images-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('recognises only server-shaped keys', () => {
    expect(isImageKey(KEY)).toBe(true);
    expect(isImageKey(`products/${P}/${I}.jpg`)).toBe(true);
    for (const key of [
      '',
      '../etc/passwd',
      `products/${P}/${I}.gif`,
      `products/${P}/${I}.png.tmp`,
      `products/${P}/../${I}.png`,
      `/products/${P}/${I}.png`,
      `products/${P.toUpperCase()}/${I}.png`,
      `products/${P}/${I}.png\n`,
      `products/${P}/${I}.png/x`,
      `other/${P}/${I}.png`,
      `products/${P}/nested/${I}.png`,
    ]) {
      expect({ key, ok: isImageKey(key) }).toEqual({ key, ok: false });
    }
  });

  it('writes with restricted permissions and reads back', async () => {
    const store = new FilesystemImageStore(root);
    const bytes = Buffer.from([1, 2, 3, 4]);
    await store.put(KEY, bytes);
    expect(await store.get(KEY)).toEqual(bytes);
    const file = join(root, KEY);
    expect((await stat(file)).mode & 0o777).toBe(0o640);
    expect((await stat(join(root, 'products', P))).mode & 0o777).toBe(0o750);
    expect(await readdir(join(root, 'products', P))).toEqual([`${I}.png`]);
  });

  it('answers null for a missing file and refuses bad keys', async () => {
    const store = new FilesystemImageStore(root);
    expect(await store.get(KEY)).toBeNull();
    for (const key of ['../x', `products/${P}/../../x.png`, '/etc/passwd']) {
      await expect(store.put(key, Buffer.alloc(1))).rejects.toThrow(
        'invalid image key',
      );
      await expect(store.get(key)).rejects.toThrow('invalid image key');
    }
    expect(await readdir(root)).toEqual([]);
  });

  it('needs an absolute directory', () => {
    expect(() => new FilesystemImageStore('relative/path')).toThrow('absolute');
  });

  it('is unavailable without a directory', async () => {
    const missing = new MissingImageStore();
    await expect(missing.put()).rejects.toBeInstanceOf(ImagesUnavailableError);
    await expect(missing.get()).rejects.toBeInstanceOf(ImagesUnavailableError);
    expect(imageStoreFromEnv({})).toBeInstanceOf(MissingImageStore);
    expect(imageStoreFromEnv({ IMAGE_STORE_DIR: '' })).toBeInstanceOf(
      MissingImageStore,
    );
    expect(imageStoreFromEnv({ IMAGE_STORE_DIR: root })).toBeInstanceOf(
      FilesystemImageStore,
    );
  });
});
