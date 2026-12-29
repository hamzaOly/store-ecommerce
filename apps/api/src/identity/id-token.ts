import {
  createHash,
  createPublicKey,
  KeyObject,
  timingSafeEqual,
  verify,
} from 'node:crypto';
import { readFileSync } from 'node:fs';

export type SocialProvider = 'GOOGLE' | 'APPLE';

export const PROVIDERS: readonly SocialProvider[] = ['GOOGLE', 'APPLE'];

const ISSUERS: Record<SocialProvider, readonly string[]> = {
  GOOGLE: ['https://accounts.google.com', 'accounts.google.com'],
  APPLE: ['https://appleid.apple.com'],
};

const CANONICAL_ISSUER: Record<SocialProvider, string> = {
  GOOGLE: 'https://accounts.google.com',
  APPLE: 'https://appleid.apple.com',
};

export const MAX_TOKEN_LENGTH = 8192;
export const CLOCK_SKEW_SECONDS = 60;
const MIN_RSA_BITS = 2048;
const COMPACT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

export class IdTokenError extends Error {}

export type ProviderKeys = Map<string, KeyObject>;

export interface KeySource {
  find(kid: string): Promise<ProviderKeys>;
}

export type IdTokenConfig = {
  audiences: Partial<Record<SocialProvider, string>>;
  keys: Partial<Record<SocialProvider, ProviderKeys>>;
  remote?: Partial<Record<SocialProvider, KeySource>>;
};

export type VerifiedIdentity = {
  provider: SocialProvider;
  issuer: string;
  subject: string;
};

export function nonceHash(nonce: string): string {
  return createHash('sha256').update(nonce, 'utf8').digest('hex');
}

function decodeJson(part: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(
      Buffer.from(part, 'base64url').toString('utf8'),
    );
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new Error('not an object');
    }
    return value as Record<string, unknown>;
  } catch {
    throw new IdTokenError('token is malformed');
  }
}

function sameText(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
}

export function parseJwks(text: string): IdTokenConfig['keys'] {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new IdTokenError('JWKS is not valid JSON');
  }
  const result: IdTokenConfig['keys'] = {};
  for (const provider of PROVIDERS) {
    const set = (raw as Record<string, { keys?: unknown }> | null)?.[provider];
    if (set === undefined) {
      continue;
    }
    if (!Array.isArray(set?.keys)) {
      throw new IdTokenError(`JWKS for ${provider} has no keys`);
    }
    const keys: ProviderKeys = new Map();
    for (const jwk of set.keys as Record<string, unknown>[]) {
      if (
        jwk?.kty !== 'RSA' ||
        typeof jwk.kid !== 'string' ||
        (jwk.use !== undefined && jwk.use !== 'sig') ||
        (jwk.alg !== undefined && jwk.alg !== 'RS256') ||
        jwk.d !== undefined
      ) {
        throw new IdTokenError(`JWKS for ${provider} has an unusable key`);
      }
      const key = createPublicKey({
        key: { kty: 'RSA', n: jwk.n, e: jwk.e } as never,
        format: 'jwk',
      });
      if ((key.asymmetricKeyDetails?.modulusLength ?? 0) < MIN_RSA_BITS) {
        throw new IdTokenError(`JWKS for ${provider} has a short key`);
      }
      keys.set(jwk.kid, key);
    }
    result[provider] = keys;
  }
  return result;
}

export function loadJwks(path: string | undefined): IdTokenConfig['keys'] {
  if (path === undefined || path === '') {
    return {};
  }
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new IdTokenError('JWKS file is missing or unreadable');
  }
  return parseJwks(text);
}

export class IdTokenVerifier {
  constructor(private readonly config: IdTokenConfig) {}

  enabled(provider: SocialProvider): boolean {
    return (
      (this.config.audiences[provider] ?? '') !== '' &&
      (this.config.keys[provider]?.size ?? 0) > 0
    );
  }

  async prepare(provider: SocialProvider, token: string): Promise<void> {
    const source = this.config.remote?.[provider];
    if (
      source === undefined ||
      token.length > MAX_TOKEN_LENGTH ||
      !COMPACT.test(token)
    ) {
      return;
    }
    const { kid } = decodeJson(token.split('.')[0]);
    if (typeof kid === 'string') {
      this.config.keys[provider] = await source.find(kid);
    }
  }

  verify(
    provider: SocialProvider,
    token: string,
    nonce: string,
    nowSeconds = Math.floor(Date.now() / 1000),
  ): VerifiedIdentity {
    const audience = this.config.audiences[provider];
    const keys = this.config.keys[provider];
    if (!this.enabled(provider) || audience === undefined || !keys) {
      throw new IdTokenError('provider is not configured');
    }
    if (token.length > MAX_TOKEN_LENGTH || !COMPACT.test(token)) {
      throw new IdTokenError('token is malformed');
    }
    const [head, body, signature] = token.split('.');
    const header = decodeJson(head);
    if (header.alg !== 'RS256' || header.crit !== undefined) {
      throw new IdTokenError('token algorithm is not allowed');
    }
    const key =
      typeof header.kid === 'string' ? keys.get(header.kid) : undefined;
    if (key === undefined) {
      throw new IdTokenError('token key is unknown');
    }
    const valid = verify(
      'sha256',
      Buffer.from(`${head}.${body}`, 'utf8'),
      key,
      Buffer.from(signature, 'base64url'),
    );
    if (!valid) {
      throw new IdTokenError('token signature is invalid');
    }
    const claims = decodeJson(body);
    if (
      typeof claims.iss !== 'string' ||
      !ISSUERS[provider].includes(claims.iss)
    ) {
      throw new IdTokenError('token issuer is not allowed');
    }
    if (typeof claims.aud !== 'string' || claims.aud !== audience) {
      throw new IdTokenError('token audience is not allowed');
    }
    if (
      typeof claims.exp !== 'number' ||
      claims.exp <= nowSeconds - CLOCK_SKEW_SECONDS
    ) {
      throw new IdTokenError('token is expired');
    }
    if (
      typeof claims.iat !== 'number' ||
      claims.iat > nowSeconds + CLOCK_SKEW_SECONDS ||
      (claims.nbf !== undefined &&
        (typeof claims.nbf !== 'number' ||
          claims.nbf > nowSeconds + CLOCK_SKEW_SECONDS))
    ) {
      throw new IdTokenError('token is not yet valid');
    }
    if (
      typeof claims.nonce !== 'string' ||
      nonce === '' ||
      !sameText(claims.nonce, nonceHash(nonce))
    ) {
      throw new IdTokenError('token nonce does not match');
    }
    if (
      typeof claims.sub !== 'string' ||
      claims.sub.length < 1 ||
      claims.sub.length > 255
    ) {
      throw new IdTokenError('token subject is invalid');
    }
    return {
      provider,
      issuer: CANONICAL_ISSUER[provider],
      subject: claims.sub,
    };
  }
}
