import { createHmac, generateKeyPairSync, KeyObject, sign } from 'node:crypto';
import type { SocialProvider } from '../../src/identity/id-token.js';
import { nonceHash } from '../../src/identity/id-token.js';

export type TestKey = { kid: string; privateKey: KeyObject; jwk: object };

export function testKey(kid: string, bits = 2048): TestKey {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: bits,
  });
  const jwk = {
    ...publicKey.export({ format: 'jwk' }),
    kid,
    use: 'sig',
    alg: 'RS256',
  };
  return { kid, privateKey, jwk };
}

export const TEST_AUDIENCE: Record<SocialProvider, string> = {
  GOOGLE: 'test-google-client',
  APPLE: 'test.apple.client',
};

export const TEST_ISSUER: Record<SocialProvider, string> = {
  GOOGLE: 'https://accounts.google.com',
  APPLE: 'https://appleid.apple.com',
};

const part = (value: object): string =>
  Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');

export function signToken(
  key: TestKey,
  claims: Record<string, unknown>,
  header: Record<string, unknown> = {},
): string {
  const head = part({ alg: 'RS256', typ: 'JWT', kid: key.kid, ...header });
  const body = part(claims);
  const signature = sign(
    'sha256',
    Buffer.from(`${head}.${body}`),
    key.privateKey,
  );
  return `${head}.${body}.${signature.toString('base64url')}`;
}

export function hmacToken(
  secret: string,
  claims: Record<string, unknown>,
  kid: string,
): string {
  const head = part({ alg: 'HS256', typ: 'JWT', kid });
  const body = part(claims);
  const mac = createHmac('sha256', secret)
    .update(`${head}.${body}`)
    .digest('base64url');
  return `${head}.${body}.${mac}`;
}

export function claimsFor(
  provider: SocialProvider,
  subject: string,
  nonce: string,
  now = Math.floor(Date.now() / 1000),
): Record<string, unknown> {
  return {
    iss: TEST_ISSUER[provider],
    aud: TEST_AUDIENCE[provider],
    sub: subject,
    iat: now,
    exp: now + 600,
    nonce: nonceHash(nonce),
  };
}
