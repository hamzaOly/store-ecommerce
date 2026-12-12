import { clientAddress, setClientIpHeader } from './client-address.js';

const H = 'x-store-client-ip';
const req = (peer: string | undefined, value?: string | string[]) => ({
  socket: { remoteAddress: peer },
  headers: value === undefined ? {} : { [H]: value },
});

describe('clientAddress', () => {
  afterEach(() => setClientIpHeader(undefined));

  it('uses the socket address when the header is not configured', () => {
    expect(clientAddress(req('10.0.0.5', '9.9.9.9'))).toBe('10.0.0.5');
    setClientIpHeader('   ');
    expect(clientAddress(req('10.0.0.5', '9.9.9.9'))).toBe('10.0.0.5');
    expect(clientAddress(req(undefined))).toBe('unknown');
    expect(clientAddress({ socket: { remoteAddress: '10.0.0.5' } })).toBe(
      '10.0.0.5',
    );
  });

  describe('with the header configured', () => {
    beforeEach(() => setClientIpHeader(' X-Store-Client-IP '));

    it.each([
      ['10.1.2.3', '203.0.113.7', '203.0.113.7'],
      ['172.18.0.4', '203.0.113.7', '203.0.113.7'],
      ['192.168.1.9', ' 203.0.113.7 ', '203.0.113.7'],
      ['127.0.0.1', '203.0.113.7', '203.0.113.7'],
      ['169.254.1.1', '203.0.113.7', '203.0.113.7'],
      ['::1', '203.0.113.7', '203.0.113.7'],
      ['fd00::2', '203.0.113.7', '203.0.113.7'],
      ['fe80::1', '203.0.113.7', '203.0.113.7'],
      ['::ffff:10.0.0.2', '203.0.113.7', '203.0.113.7'],
      ['10.1.2.3', '2001:db8::7', '2001:db8::7'],
      ['10.1.2.3', '2001:DB8::7', '2001:db8::7'],
      ['10.1.2.3', '::ffff:203.0.113.7', '203.0.113.7'],
    ])('private peer %s with %s gives %s', (peer, value, want) => {
      expect(clientAddress(req(peer, value))).toBe(want);
    });

    it.each(['8.8.8.8', '172.32.0.1', '192.169.0.1', '2001:db8::1'])(
      'ignores the header from the public peer %s',
      (peer) => {
        expect(clientAddress(req(peer, '203.0.113.7'))).toBe(peer);
      },
    );

    it.each([
      'not-an-ip',
      '',
      '   ',
      '1.1.1.1, 2.2.2.2',
      '203.0.113.7:443',
      '[2001:db8::1]:443',
      '203.0.113.7/24',
      '999.1.1.1',
      '203.0.113.7\n1.1.1.1',
    ])('falls back to the socket for %j', (value) => {
      expect(clientAddress(req('10.0.0.5', value))).toBe('10.0.0.5');
    });

    it('falls back when the header is missing or repeated', () => {
      expect(clientAddress(req('10.0.0.5'))).toBe('10.0.0.5');
      expect(clientAddress(req('10.0.0.5', ['1.1.1.1', '2.2.2.2']))).toBe(
        '10.0.0.5',
      );
    });

    it('falls back when the peer is unknown', () => {
      expect(clientAddress(req(undefined, '203.0.113.7'))).toBe('unknown');
    });
  });
});
