import { isIP } from 'node:net';

interface AddressRequest {
  socket: { remoteAddress?: string };
  headers?: Record<string, string | string[] | undefined>;
}

let headerName = '';

export function setClientIpHeader(value: string | undefined): void {
  headerName = (value ?? '').trim().toLowerCase();
}

function unmap(address: string): string {
  return address.toLowerCase().startsWith('::ffff:') &&
    isIP(address.slice(7)) === 4
    ? address.slice(7)
    : address;
}

function isInternal(address: string): boolean {
  const ip = unmap(address);
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 10 ||
      a === 127 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254)
    );
  }
  if (isIP(ip) === 6) {
    const lower = ip.toLowerCase();
    return (
      lower === '::1' ||
      /^f[cd][0-9a-f]{2}:/.test(lower) ||
      /^fe[89ab][0-9a-f]:/.test(lower)
    );
  }
  return false;
}

export function clientAddress(req: AddressRequest): string {
  const peer = req.socket.remoteAddress ?? 'unknown';
  if (headerName === '' || !isInternal(peer)) {
    return peer;
  }
  const raw = req.headers?.[headerName];
  if (typeof raw !== 'string') {
    return peer;
  }
  const value = raw.trim();
  return isIP(value) === 0 ? peer : unmap(value).toLowerCase();
}
