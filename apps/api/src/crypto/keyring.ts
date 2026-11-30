import { readFileSync } from 'node:fs';

export const KEY_BYTES = 32;

export class KeyringError extends Error {}

export type Keyring = {
  readonly active: number;
  key(version: number): Buffer;
};

export function parseKeyring(text: string): Keyring {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new KeyringError('keyring is not valid JSON');
  }
  const data = raw as { active?: unknown; keys?: unknown };
  if (
    typeof data.active !== 'number' ||
    !Number.isInteger(data.active) ||
    data.active < 1 ||
    typeof data.keys !== 'object' ||
    data.keys === null
  ) {
    throw new KeyringError('keyring needs a positive active version and keys');
  }
  const keys = new Map<number, Buffer>();
  for (const [version, value] of Object.entries(data.keys)) {
    const number = Number(version);
    const key =
      typeof value === 'string'
        ? Buffer.from(value, 'base64')
        : Buffer.alloc(0);
    if (!Number.isInteger(number) || number < 1 || key.length !== KEY_BYTES) {
      throw new KeyringError(
        `keyring version ${version} is not a ${KEY_BYTES}-byte key`,
      );
    }
    keys.set(number, key);
  }
  if (!keys.has(data.active)) {
    throw new KeyringError('keyring has no key for the active version');
  }
  return {
    active: data.active,
    key(version: number): Buffer {
      const key = keys.get(version);
      if (key === undefined) {
        throw new KeyringError(`unknown key version ${version}`);
      }
      return key;
    },
  };
}

export function loadKeyring(path: string): Keyring {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new KeyringError('keyring file is missing or unreadable');
  }
  return parseKeyring(text);
}
