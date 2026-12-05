import {
  parseAuditExport,
  parseAuditQuery,
  parseSecurityQuery,
} from './audit-read.input.js';

const ID = '0197c6a0-0000-7000-8000-000000000001';

describe('audit read queries', () => {
  it('defaults to a page of fifty from the start', () => {
    expect(parseAuditQuery({})).toEqual({
      from: null,
      to: null,
      limit: 50,
      offset: 0,
      entityType: null,
      action: null,
      actorId: null,
      entityId: null,
      result: null,
    });
  });

  it('accepts every filter', () => {
    const q = parseAuditQuery({
      from: '2026-12-01',
      to: '2026-12-05',
      entityType: 'order',
      action: 'payment.verified',
      actorId: ID,
      entityId: ID,
      result: 'DENIED',
      limit: '100',
      offset: '200',
    });
    expect(q.limit).toBe(100);
    expect(q.offset).toBe(200);
    expect(q.result).toBe('DENIED');
  });

  it.each([
    { from: '2026-13-01' },
    { from: '2026-02-30' },
    { from: '2026-12-05T00:00:00Z' },
    { from: '2026-12-06', to: '2026-12-05' },
    { from: '2025-01-01', to: '2026-12-05' },
    { entityType: 'Order' },
    { action: 'payment verified' },
    { actorId: 'not-a-uuid' },
    { result: 'MAYBE' },
    { limit: '0' },
    { limit: '101' },
    { limit: '-1' },
    { offset: '1.5' },
    { unknown: 'x' },
    { action: ['a', 'b'] },
  ])('rejects %j', (query) => {
    expect(() => parseAuditQuery(query)).toThrow();
  });

  it('parses the security event filters', () => {
    const q = parseSecurityQuery({
      eventType: 'auth.signed_in',
      severity: 'HIGH',
      subjectUserId: ID,
      limit: '10',
    });
    expect(q.severity).toBe('HIGH');
    expect(q.limit).toBe(10);
  });

  it.each([
    { severity: 'LOW' },
    { eventType: 'Bad Type' },
    { subjectUserId: '1' },
    { entityType: 'order' },
  ])('rejects security query %j', (query) => {
    expect(() => parseSecurityQuery(query)).toThrow();
  });

  it('needs a whole window for an export and takes no paging', () => {
    const ok = parseAuditExport({
      from: '2026-12-01',
      to: '2026-12-05',
      action: 'payment.verified',
    });
    expect(ok.from).toBe('2026-12-01');
    expect(Object.keys(ok)).not.toContain('limit');
  });

  it.each([
    {},
    { from: '2026-12-01' },
    { to: '2026-12-05' },
    { from: '2026-12-01', to: '2026-12-05', limit: '10' },
    { from: '2026-12-01', to: '2026-12-05', offset: '1' },
    { from: '2025-01-01', to: '2026-12-05' },
  ])('rejects the export query %j', (query) => {
    expect(() => parseAuditExport(query)).toThrow();
  });
});
