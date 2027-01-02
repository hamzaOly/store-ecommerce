export const DEMO = import.meta.env.MODE === 'demo';

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

export function withBase(to: string, base = BASE): string {
  return `${base}${to}`;
}

export function withoutBase(pathname: string, base = BASE): string {
  if (pathname === base) {
    return '/';
  }
  return base !== '' && pathname.startsWith(`${base}/`)
    ? pathname.slice(base.length)
    : pathname;
}
