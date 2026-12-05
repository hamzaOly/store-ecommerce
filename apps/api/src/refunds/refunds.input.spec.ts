import {
  parseExecution,
  parseRefundPolicy,
  parseRefundQuery,
  parseRefundRequest,
} from './refunds.input.js';

describe('refund input', () => {
  it('accepts a request and rejects bad keys, amounts and reasons', () => {
    const ok = { requestKey: 'k-1', amountFils: 5, reason: 'OVERPAYMENT' };
    expect(parseRefundRequest(ok)).toEqual(ok);
    for (const bad of [
      { ...ok, requestKey: '' },
      { ...ok, requestKey: ' k' },
      { ...ok, amountFils: 0 },
      { ...ok, amountFils: 1.5 },
      { ...ok, reason: 'OTHER' },
      { ...ok, extra: 1 },
    ]) {
      expect(() => parseRefundRequest(bad)).toThrow();
    }
  });

  it('takes no amount for a shortage', () => {
    expect(
      parseRefundRequest({ requestKey: 'k', reason: 'SUPPLIER_SHORTAGE' }),
    ).toEqual({
      requestKey: 'k',
      amountFils: null,
      reason: 'SUPPLIER_SHORTAGE',
    });
    expect(() =>
      parseRefundRequest({
        requestKey: 'k',
        amountFils: 5,
        reason: 'SUPPLIER_SHORTAGE',
      }),
    ).toThrow();
    expect(() =>
      parseRefundRequest({ requestKey: 'k', reason: 'OVERPAYMENT' }),
    ).toThrow();
  });

  it('checks the execution shape for each outcome', () => {
    expect(() => parseExecution({ outcome: 'TRANSFER_SENT' })).toThrow();
    expect(() =>
      parseExecution({
        outcome: 'FAILED',
        walletCode: 'w',
        outboundReference: 'r',
      }),
    ).toThrow();
    expect(() => parseExecution({ outcome: 'VERIFIED_COMPLETE' })).toThrow();
    expect(() =>
      parseExecution({ outcome: 'TRANSFER_SENT', outboundReference: 'r' }),
    ).toThrow();
    expect(parseExecution({ outcome: 'UNKNOWN' }).proof).toBeNull();
    expect(
      parseExecution({
        outcome: 'TRANSFER_SENT',
        walletCode: 'w1',
        outboundReference: 'ref-1',
      }).outboundReference,
    ).toBe('ref-1');
  });

  it('parses the list query and the policy', () => {
    expect(parseRefundQuery({ status: 'FAILED', limit: '5' })).toEqual({
      status: 'FAILED',
      limit: 5,
      offset: 0,
    });
    expect(() => parseRefundQuery({ status: 'X' })).toThrow();
    expect(() => parseRefundQuery({ limit: '101' })).toThrow();
    expect(parseRefundPolicy({ thresholdFils: 10 }).activeFrom).toBeNull();
    expect(() => parseRefundPolicy({ thresholdFils: 0 })).toThrow();
    expect(() =>
      parseRefundPolicy({ thresholdFils: 1, activeFrom: 'tomorrow' }),
    ).toThrow();
  });
});
