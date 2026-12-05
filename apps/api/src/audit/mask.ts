const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const E164 = /\+[0-9]{8,15}/g;
const PERSONAL = new Set(['phone', 'email', 'address', 'location']);
const SECRET = new Set([
  'password',
  'token',
  'otp',
  'secret',
  'card',
  'authorization',
  'cookie',
  'session',
]);
const DEPTH = 6;

export function maskPhone(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (digits.length < 6) {
    return '***';
  }
  const hidden = '*'.repeat(digits.length - 5);
  return `+${digits.slice(0, 3)}${hidden}${digits.slice(-2)}`;
}

export function maskEmail(value: string): string {
  const at = value.lastIndexOf('@');
  if (at < 1) {
    return '***';
  }
  return `${value.slice(0, 1)}***${value.slice(at)}`;
}

export function maskText(value: string): string {
  return value.length === 0 ? '***' : `${value.slice(0, 1)}***`;
}

function maskFor(key: string, value: unknown): string {
  if (typeof value !== 'string') {
    return '***';
  }
  if (key === 'phone') {
    return maskPhone(value);
  }
  if (key === 'email') {
    return maskEmail(value);
  }
  return maskText(value);
}

function scrubString(value: string): string {
  return value
    .replace(EMAIL, (m) => maskEmail(m))
    .replace(E164, (m) => maskPhone(m));
}

function scrub(value: unknown, depth: number): unknown {
  if (typeof value === 'string') {
    return scrubString(value);
  }
  if (depth >= DEPTH || value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((v) => scrub(v, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value)) {
    const name = key.toLowerCase();
    if (SECRET.has(name)) {
      throw new Error('audit details carry a secret key');
    }
    if (PERSONAL.has(name)) {
      out[`${key}Masked`] = maskFor(name, inner);
    } else {
      out[key] = scrub(inner, depth + 1);
    }
  }
  return out;
}

export function scrubDetails(
  details: Record<string, unknown>,
): Record<string, unknown> {
  return scrub(details, 0) as Record<string, unknown>;
}
