import { BadRequestException } from '@nestjs/common';
import { FEE_NOTICE_VERSION, parseCheckout } from './checkout.input.js';
import { newReference } from './checkout.service.js';

const KEY = 'a1b2c3d4e5f6a7b8';
const ADDRESS = { area: 'Area', block: '1', street: 'Street', building: '2' };

const refused = (body: unknown) =>
  expect(() => parseCheckout(body)).toThrow(BadRequestException);

describe('checkout input', () => {
  it('accepts a pickup request', () => {
    expect(
      parseCheckout({
        checkoutKey: KEY,
        deliveryMethod: 'PICKUP',
        consent: true,
      }),
    ).toEqual({ key: KEY, method: 'PICKUP' });
  });

  it('accepts a delivery request and trims and drops empty address fields', () => {
    const parsed = parseCheckout({
      checkoutKey: KEY,
      deliveryMethod: 'DELIVERY',
      feeNoticeVersion: FEE_NOTICE_VERSION,
      consent: true,
      address: { ...ADDRESS, area: '  Area  ', floor: '   ', notes: 'Gate 3' },
    });
    expect(parsed).toEqual({
      key: KEY,
      method: 'DELIVERY',
      feeNotice: FEE_NOTICE_VERSION,
      address: { ...ADDRESS, notes: 'Gate 3' },
    });
  });

  it('refuses bad keys, missing consent and unknown fields', () => {
    const base = { checkoutKey: KEY, deliveryMethod: 'PICKUP', consent: true };
    refused(null);
    refused([]);
    refused({ ...base, checkoutKey: 'short' });
    refused({ ...base, checkoutKey: `${KEY}!` });
    refused({ ...base, checkoutKey: 'x'.repeat(65) });
    refused({ ...base, checkoutKey: 5 });
    refused({ ...base, consent: false });
    refused({ ...base, consent: 'true' });
    refused({ checkoutKey: KEY, deliveryMethod: 'PICKUP' });
    refused({ ...base, totalFils: 1 });
    refused({ ...base, priceFils: 1 });
    refused({ ...base, deliveryMethod: 'SHIP' });
    refused({ ...base, deliveryMethod: undefined });
  });

  it('refuses an address or fee notice on pickup', () => {
    const base = { checkoutKey: KEY, deliveryMethod: 'PICKUP', consent: true };
    refused({ ...base, address: ADDRESS });
    refused({ ...base, feeNoticeVersion: FEE_NOTICE_VERSION });
  });

  it('checks delivery addresses', () => {
    const base = {
      checkoutKey: KEY,
      deliveryMethod: 'DELIVERY',
      feeNoticeVersion: FEE_NOTICE_VERSION,
      consent: true,
    };
    refused({ ...base });
    refused({ ...base, address: 'text' });
    refused({ ...base, address: { ...ADDRESS, area: '' } });
    refused({ ...base, address: { ...ADDRESS, area: '   ' } });
    refused({ ...base, address: { ...ADDRESS, block: undefined } });
    refused({ ...base, address: { ...ADDRESS, area: 'x'.repeat(61) } });
    refused({ ...base, address: { ...ADDRESS, block: 'x'.repeat(11) } });
    refused({ ...base, address: { ...ADDRESS, notes: 'x'.repeat(201) } });
    refused({ ...base, address: { ...ADDRESS, floor: 3 } });
    refused({ ...base, address: { ...ADDRESS, country: 'KW' } });
    refused({
      ...base,
      address: { ...ADDRESS, street: `a${String.fromCharCode(10)}b` },
    });
    refused({
      ...base,
      address: { ...ADDRESS, street: `a${String.fromCharCode(127)}` },
    });
    refused({ ...base, feeNoticeVersion: undefined, address: ADDRESS });
    refused({ ...base, feeNoticeVersion: '', address: ADDRESS });
    refused({ ...base, feeNoticeVersion: 'x'.repeat(65), address: ADDRESS });
    expect(() =>
      parseCheckout({
        ...base,
        address: { ...ADDRESS, area: 'x'.repeat(60), notes: 'y'.repeat(200) },
      }),
    ).not.toThrow();
  });
});

describe('order reference', () => {
  it('matches the database pattern and varies', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i += 1) {
      const reference = newReference();
      expect(reference).toMatch(
        /^KW-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/,
      );
      seen.add(reference);
    }
    expect(seen.size).toBe(200);
  });
});
