import {
  claimsFor,
  signToken,
  TEST_AUDIENCE,
  testKey,
} from '../../test/support/test-tokens.js';
import { GoogleKeys } from './google-keys.js';
import { IdTokenError, IdTokenVerifier } from './id-token.js';

const one = testKey('k1');
const two = testKey('k2');

function setup() {
  const state = { now: 10_000_000, calls: 0, ok: true, keys: [one.jwk] };
  const fetcher = (() => {
    state.calls += 1;
    return state.ok
      ? Promise.resolve(new Response(JSON.stringify({ keys: state.keys })))
      : Promise.reject(new Error('offline'));
  }) as unknown as typeof fetch;
  const source = new GoogleKeys(fetcher, () => state.now);
  return { state, source };
}

describe('GoogleKeys', () => {
  it('fetches once and serves known keys from memory', async () => {
    const { state, source } = setup();
    const both = await Promise.all([source.find('k1'), source.find('k1')]);
    expect(both[0].has('k1')).toBe(true);
    await source.find('k1');
    expect(state.calls).toBe(1);
  });

  it('refetches for a new key at most once a minute', async () => {
    const { state, source } = setup();
    await source.find('k1');
    state.keys = [two.jwk];
    expect((await source.find('k2')).has('k2')).toBe(false);
    expect(state.calls).toBe(1);
    state.now += 60_001;
    expect((await source.find('k2')).has('k2')).toBe(true);
    expect(state.calls).toBe(2);
  });

  it('keeps the old keys when Google cannot be reached', async () => {
    const { state, source } = setup();
    await source.find('k1');
    state.ok = false;
    state.now += 2 * 60 * 60 * 1000;
    expect((await source.find('k1')).has('k1')).toBe(true);
    expect(state.calls).toBe(2);
  });

  it('lets the verifier check a token with fetched keys only', async () => {
    const { source } = setup();
    const now = Math.floor(Date.now() / 1000);
    const verifier = new IdTokenVerifier({
      audiences: TEST_AUDIENCE,
      keys: {},
      remote: { GOOGLE: source },
    });
    const good = signToken(one, claimsFor('GOOGLE', 's-1', 'n-1', now));
    await verifier.prepare('GOOGLE', good);
    expect(verifier.verify('GOOGLE', good, 'n-1', now).subject).toBe('s-1');
    const forged = signToken(two, claimsFor('GOOGLE', 's-1', 'n-1', now));
    await verifier.prepare('GOOGLE', forged);
    expect(() => verifier.verify('GOOGLE', forged, 'n-1', now)).toThrow(
      IdTokenError,
    );
  });
});
