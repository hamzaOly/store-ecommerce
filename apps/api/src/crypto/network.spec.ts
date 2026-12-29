import { randomBytes } from 'node:crypto';
import { parseKeyring } from './keyring.js';
import { NetworkFingerprint, normalizeAddress } from './network.js';
import { PhoneIndex } from './phone.js';

const keyring = parseKeyring(
  JSON.stringify({
    active: 1,
    keys: { 1: randomBytes(32).toString('base64') },
  }),
);

describe('NetworkFingerprint', () => {
  const networks = new NetworkFingerprint(keyring);

  it('reduces IPv4-mapped IPv6 addresses to IPv4', () => {
    expect(normalizeAddress('::FFFF:10.1.2.3')).toBe('10.1.2.3');
    expect(normalizeAddress(' 2001:DB8::1 ')).toBe('2001:db8::1');
    expect(networks.of('::ffff:10.1.2.3')).toEqual(networks.of('10.1.2.3'));
  });

  it('is a 32-byte keyed value that differs per address and per key', () => {
    const value = networks.of('10.1.2.3');
    expect(value).toHaveLength(32);
    expect(value).not.toEqual(networks.of('10.1.2.4'));
    const other = new NetworkFingerprint(
      parseKeyring(
        JSON.stringify({
          active: 1,
          keys: { 1: randomBytes(32).toString('base64') },
        }),
      ),
    );
    expect(other.of('10.1.2.3')).not.toEqual(value);
  });

  it('never equals a phone blind index made with the same key', () => {
    const phones = new PhoneIndex(keyring);
    expect(networks.of('+962790000001')).not.toEqual(
      phones.index('+962790000001').index,
    );
  });
});
