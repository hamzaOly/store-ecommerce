import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, resolve, sep } from 'node:path';

export const IMAGE_STORE = Symbol('IMAGE_STORE');

export class ImagesUnavailableError extends Error {}

export interface ImageStore {
  put(key: string, bytes: Buffer): Promise<void>;
  get(key: string): Promise<Buffer | null>;
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const KEY = new RegExp(`^products/${UUID}/${UUID}\\.(png|jpg)$`);
const EVIDENCE_KEY = new RegExp(`^evidence/${UUID}/${UUID}\\.(png|jpg)$`);

export const EVIDENCE_STORE = Symbol('EVIDENCE_STORE');

export function isImageKey(key: string): boolean {
  return KEY.test(key);
}

export function isEvidenceKey(key: string): boolean {
  return EVIDENCE_KEY.test(key);
}

export class FilesystemImageStore implements ImageStore {
  private readonly root: string;

  constructor(
    root: string,
    private readonly pattern: RegExp = KEY,
  ) {
    if (!isAbsolute(root)) {
      throw new Error('image directory must be absolute');
    }
    this.root = resolve(root);
  }

  private path(key: string): string {
    if (!this.pattern.test(key)) {
      throw new Error('invalid image key');
    }
    const target = resolve(this.root, key);
    if (!target.startsWith(this.root + sep)) {
      throw new Error('invalid image key');
    }
    return target;
  }

  async put(key: string, bytes: Buffer): Promise<void> {
    const target = this.path(key);
    await mkdir(dirname(target), { recursive: true, mode: 0o750 });
    const temporary = `${target}.${randomBytes(6).toString('hex')}.tmp`;
    await writeFile(temporary, bytes, { flag: 'wx', mode: 0o640 });
    await rename(temporary, target);
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.path(key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw error;
    }
  }
}

export class MissingImageStore implements ImageStore {
  put(): Promise<void> {
    return Promise.reject(new ImagesUnavailableError());
  }

  get(): Promise<Buffer | null> {
    return Promise.reject(new ImagesUnavailableError());
  }
}

export function imageStoreFromEnv(env: NodeJS.ProcessEnv): ImageStore {
  const dir = env.IMAGE_STORE_DIR;
  return dir !== undefined && dir !== ''
    ? new FilesystemImageStore(dir)
    : new MissingImageStore();
}

export function evidenceStoreFromEnv(env: NodeJS.ProcessEnv): ImageStore {
  const dir = env.EVIDENCE_STORE_DIR;
  return dir !== undefined && dir !== ''
    ? new FilesystemImageStore(dir, EVIDENCE_KEY)
    : new MissingImageStore();
}

export const IMAGE_SCANNER = Symbol('IMAGE_SCANNER');

export type ScanVerdict = 'CLEAN' | 'REJECTED';

export interface ImageScanner {
  scan(bytes: Buffer): Promise<ScanVerdict>;
}

export class StructuralScanner implements ImageScanner {
  scan(): Promise<ScanVerdict> {
    return Promise.resolve('CLEAN');
  }
}
