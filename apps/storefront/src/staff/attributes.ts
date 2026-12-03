const KEY = /^[a-z][a-z0-9_]{0,39}$/;

export function parseAttributes(
  text: string,
): Record<string, string | number> | null {
  const result: Record<string, string | number> = {};
  for (const line of text.split('\n')) {
    if (line.trim() === '') {
      continue;
    }
    const at = line.indexOf('=');
    if (at < 1) {
      return null;
    }
    const key = line.slice(0, at).trim();
    const value = line.slice(at + 1).trim();
    if (!KEY.test(key) || value === '' || key in result) {
      return null;
    }
    result[key] = /^-?\d{1,9}$/.test(value) ? Number(value) : value;
  }
  return result;
}

export function showAttributes(
  attributes: Record<string, string | number>,
): string {
  return Object.entries(attributes)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join('\n');
}
