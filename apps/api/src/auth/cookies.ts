import type { CookieOptions, Request } from 'express';

export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (typeof header !== 'string') {
    return undefined;
  }
  const values = header
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${name}=`))
    .map((part) => part.slice(name.length + 1));
  return values.length === 1 ? values[0] : undefined;
}

export function cookieOptions(
  sameSite: 'lax' | 'strict',
  maxAgeMs: number,
): CookieOptions {
  return {
    httpOnly: true,
    secure: true,
    sameSite,
    path: '/',
    maxAge: Math.max(0, Math.floor(maxAgeMs)),
  };
}

export function clearOptions(sameSite: 'lax' | 'strict'): CookieOptions {
  return { httpOnly: true, secure: true, sameSite, path: '/' };
}
