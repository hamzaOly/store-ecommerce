import { createPublicKey } from 'node:crypto';
import {
  IdTokenError,
  IdTokenVerifier,
  parseJwks,
  type SocialProvider,
} from './id-token.js';
import {
  claimsFor,
  hmacToken,
  signToken,
  TEST_AUDIENCE,
  testKey,
} from '../../test/support/test-tokens.js';

const google = testKey('g1');
const apple = testKey('a1');
const keys = parseJwks(
  JSON.stringify({
    GOOGLE: { keys: [google.jwk] },
    APPLE: { keys: [apple.jwk] },
  }),
);
const verifier = new IdTokenVerifier({ audiences: TEST_AUDIENCE, keys });
const now = Math.floor(Date.now() / 1000);

const refuse = (
  provider: SocialProvider,
  token: string,
  nonce: string,
  message: string,
) =>
  expect(() => verifier.verify(provider, token, nonce, now)).toThrow(
    new IdTokenError(message),
  );

describe('IdTokenVerifier', () => {
  it('accepts a valid Google token and returns the canonical issuer', () => {
    const token = signToken(google, claimsFor('GOOGLE', 's-1', 'n-1', now));
    expect(verifier.verify('GOOGLE', token, 'n-1', now)).toEqual({
      provider: 'GOOGLE',
      issuer: 'https://accounts.google.com',
      subject: 's-1',
    });
  });

  it('maps the short Google issuer to the canonical one', () => {
    const claims = {
      ...claimsFor('GOOGLE', 's-2', 'n', now),
      iss: 'accounts.google.com',
    };
    expect(
      verifier.verify('GOOGLE', signToken(google, claims), 'n', now).issuer,
    ).toBe('https://accounts.google.com');
  });

  it('accepts a valid Apple token', () => {
    const token = signToken(apple, claimsFor('APPLE', 'a-1', 'n', now));
    expect(verifier.verify('APPLE', token, 'n', now).subject).toBe('a-1');
  });

  it('refuses a Google key used for an Apple token', () => {
    const token = signToken(
      { ...google, kid: 'a1' },
      claimsFor('APPLE', 'x', 'n', now),
    );
    refuse('APPLE', token, 'n', 'token signature is invalid');
    const own = signToken(google, claimsFor('APPLE', 'x', 'n', now));
    refuse('APPLE', own, 'n', 'token key is unknown');
  });

  it('refuses alg none, HS256 and crit headers', () => {
    const claims = claimsFor('GOOGLE', 'x', 'n', now);
    const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const none = `${Buffer.from('{"alg":"none","kid":"g1"}').toString('base64url')}.${body}.e30`;
    refuse('GOOGLE', none, 'n', 'token algorithm is not allowed');
    const pem = createPublicKey(google.privateKey).export({
      type: 'spki',
      format: 'pem',
    });
    refuse(
      'GOOGLE',
      hmacToken(pem.toString(), claims, 'g1'),
      'n',
      'token algorithm is not allowed',
    );
    refuse(
      'GOOGLE',
      signToken(google, claims, { crit: ['exp'] }),
      'n',
      'token algorithm is not allowed',
    );
  });

  it('refuses a tampered payload', () => {
    const token = signToken(google, claimsFor('GOOGLE', 'x', 'n', now));
    const [h, , s] = token.split('.');
    const body = Buffer.from(
      JSON.stringify(claimsFor('GOOGLE', 'victim', 'n', now)),
    ).toString('base64url');
    refuse('GOOGLE', `${h}.${body}.${s}`, 'n', 'token signature is invalid');
  });

  it('checks issuer, audience, expiry, issue time, nonce and subject', () => {
    const base = claimsFor('GOOGLE', 'x', 'n', now);
    const t = (c: Record<string, unknown>) =>
      signToken(google, { ...base, ...c });
    refuse(
      'GOOGLE',
      t({ iss: 'https://evil.example' }),
      'n',
      'token issuer is not allowed',
    );
    refuse(
      'GOOGLE',
      t({ aud: 'other-client' }),
      'n',
      'token audience is not allowed',
    );
    refuse(
      'GOOGLE',
      t({ aud: [TEST_AUDIENCE.GOOGLE] }),
      'n',
      'token audience is not allowed',
    );
    refuse('GOOGLE', t({ exp: now - 61 }), 'n', 'token is expired');
    refuse('GOOGLE', t({ exp: undefined }), 'n', 'token is expired');
    refuse('GOOGLE', t({ iat: now + 120 }), 'n', 'token is not yet valid');
    refuse('GOOGLE', t({ nbf: now + 120 }), 'n', 'token is not yet valid');
    refuse('GOOGLE', t({}), 'other-nonce', 'token nonce does not match');
    refuse('GOOGLE', t({ nonce: 'n' }), 'n', 'token nonce does not match');
    refuse('GOOGLE', t({}), '', 'token nonce does not match');
    refuse('GOOGLE', t({ sub: '' }), 'n', 'token subject is invalid');
    refuse(
      'GOOGLE',
      t({ sub: 'x'.repeat(256) }),
      'n',
      'token subject is invalid',
    );
    expect(
      verifier.verify('GOOGLE', t({ exp: now - 30 }), 'n', now).subject,
    ).toBe('x');
  });

  it('refuses malformed and oversized tokens', () => {
    refuse('GOOGLE', 'a.b', 'n', 'token is malformed');
    refuse('GOOGLE', `${'a'.repeat(8200)}.b.c`, 'n', 'token is malformed');
    refuse('GOOGLE', 'bm90IGpzb24.e30.e30', 'n', 'token is malformed');
  });

  it('is disabled without an audience or keys', () => {
    const off = new IdTokenVerifier({
      audiences: { GOOGLE: TEST_AUDIENCE.GOOGLE },
      keys: {},
    });
    const token = signToken(google, claimsFor('GOOGLE', 'x', 'n', now));
    expect(off.enabled('GOOGLE')).toBe(false);
    expect(() => off.verify('GOOGLE', token, 'n', now)).toThrow(
      'provider is not configured',
    );
    const noAudience = new IdTokenVerifier({ audiences: {}, keys });
    expect(() => noAudience.verify('GOOGLE', token, 'n', now)).toThrow(
      'provider is not configured',
    );
  });

  it('refuses unusable JWKS entries', () => {
    const short = testKey('s', 1024);
    expect(() =>
      parseJwks(JSON.stringify({ GOOGLE: { keys: [short.jwk] } })),
    ).toThrow('short key');
    expect(() =>
      parseJwks(
        JSON.stringify({ GOOGLE: { keys: [{ ...google.jwk, alg: 'HS256' }] } }),
      ),
    ).toThrow('unusable key');
    const priv = google.privateKey.export({ format: 'jwk' });
    expect(() =>
      parseJwks(JSON.stringify({ GOOGLE: { keys: [{ ...priv, kid: 'p' }] } })),
    ).toThrow('unusable key');
    expect(() => parseJwks('nope')).toThrow('JWKS is not valid JSON');
  });
});
