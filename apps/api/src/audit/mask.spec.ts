import { recordSecurityEvent } from '../identity/security-events.js';
import { recordAudit } from './audit-trail.js';
import { maskEmail, maskPhone, maskText, scrubDetails } from './mask.js';

describe('masking personal data', () => {
  it('keeps the country code and the last two digits of a phone', () => {
    expect(maskPhone('+962795551234')).toBe('+962*******34');
    expect(maskPhone('962795551234')).toBe('+962*******34');
    expect(maskPhone('123')).toBe('***');
  });

  it('keeps the first letter and the domain of an email', () => {
    expect(maskEmail('amal@example.com')).toBe('a***@example.com');
    expect(maskEmail('nope')).toBe('***');
  });

  it('keeps one character of free text', () => {
    expect(maskText('Block 4, Street 12')).toBe('B***');
    expect(maskText('')).toBe('***');
  });

  it('renames and masks the personal keys', () => {
    expect(
      scrubDetails({
        phone: '+962795551234',
        email: 'amal@example.com',
        address: 'Block 4, Street 12',
        location: 'Salmiya',
        count: 3,
      }),
    ).toEqual({
      phoneMasked: '+962*******34',
      emailMasked: 'a***@example.com',
      addressMasked: 'B***',
      locationMasked: 'S***',
      count: 3,
    });
  });

  it('masks a personal key that is not text', () => {
    expect(scrubDetails({ phone: 962795551234 })).toEqual({
      phoneMasked: '***',
    });
  });

  it('masks an email and an international number inside any text', () => {
    expect(
      scrubDetails({
        evidence: 'call +962795551234 or mail amal@example.com today',
        nested: { list: ['x', 'ask +962795550000'] },
      }),
    ).toEqual({
      evidence: 'call +962*******34 or mail a***@example.com today',
      nested: { list: ['x', 'ask +962*******00'] },
    });
  });

  it('leaves identifiers, references and plain numbers alone', () => {
    const same = {
      id: '0197c6a0-0000-7000-8000-000000000001',
      sku: 'SKU-12345678',
      reference: 'ST-ABCD-1234',
      amountFils: 1200,
      slug: 'blue-shirt',
    };
    expect(scrubDetails(same)).toEqual(same);
  });

  it('refuses a secret key at any depth', () => {
    expect(() => scrubDetails({ token: 'x' })).toThrow();
    expect(() => scrubDetails({ a: { b: [{ Password: 'x' }] } })).toThrow();
  });

  it('does not change its input', () => {
    const input = { phone: '+962795551234', list: [{ email: 'a@b.co' }] };
    const copy = JSON.parse(JSON.stringify(input)) as typeof input;
    scrubDetails(input);
    expect(input).toEqual(copy);
  });

  it('writes the masked details through recordAudit', async () => {
    let written: unknown[] = [];
    const tx = {
      $executeRaw: (_strings: TemplateStringsArray, ...values: unknown[]) => {
        written = values;
        return Promise.resolve(1);
      },
    };
    await recordAudit(tx as never, {
      actorId: '0197c6a0-0000-7000-8000-000000000001',
      entityType: 'order',
      entityId: '0197c6a0-0000-7000-8000-000000000002',
      action: 'create',
      details: { evidence: 'ring +962795551234', phone: '+962795551234' },
    });
    const json = written.find(
      (v) => typeof v === 'string' && v.startsWith('{'),
    ) as string;
    expect(JSON.parse(json)).toEqual({
      evidence: 'ring +962*******34',
      phoneMasked: '+962*******34',
    });
    expect(json).not.toContain('962795551234');
  });

  it('writes the masked reason of a security event', async () => {
    let written: unknown[] = [];
    const tx = {
      $executeRaw: (_strings: TemplateStringsArray, ...values: unknown[]) => {
        written = values;
        return Promise.resolve(1);
      },
    };
    await recordSecurityEvent(tx as never, {
      type: 'probe',
      severity: 'INFO',
      correlationId: '0197c6a0-0000-7000-8000-000000000001',
      reason: 'failed for amal@example.com',
    });
    const json = written.find(
      (v) => typeof v === 'string' && v.startsWith('{'),
    ) as string;
    expect(JSON.parse(json)).toEqual({ reason: 'failed for a***@example.com' });
  });
});
