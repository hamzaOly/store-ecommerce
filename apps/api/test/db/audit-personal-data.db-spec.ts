import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { World, type Placed } from './stage7-world.js';

const CHECK_VIOLATION = '23514';
const AUDIT = `INSERT INTO app.audit_logs (actor_kind, actor_id, entity_type, entity_id, action, result, correlation_id, details) VALUES ('SERVICE', NULL, 'order', $1::uuid, 'probe', 'SUCCEEDED', $1::uuid, $2::jsonb)`;
const EVENT = `INSERT INTO app.security_events (event_type, severity, correlation_id, details) VALUES ('probe', 'INFO', $1::uuid, $2::jsonb)`;
const EMAIL_IN_ROW = `details::text ~ '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+[.][A-Za-z]{2,}'`;
const PHONE_IN_ROW = `details::text ~ '[+][0-9]{8,15}'`;

describe('the database refuses raw personal data in audit details (db)', () => {
  const db = new pg.Client({
    host: 'postgres',
    port: 5432,
    database: 'store_dev',
    user: 'store_migrator',
    password: readFileSync('/run/secrets/pg_migrator_password', 'utf8').trim(),
  });

  beforeAll(async () => {
    await db.connect();
  });
  afterAll(async () => {
    await db.end();
  });

  async function inRollback(work: () => Promise<void>): Promise<void> {
    await db.query('BEGIN');
    try {
      await work();
    } finally {
      await db.query('ROLLBACK');
    }
  }

  const refused: [string, object][] = [
    ['an email key', { email: 'amal@example.com' }],
    ['a location key', { location: 'Salmiya' }],
    ['an email in a value', { note: 'mail amal@example.com now' }],
    ['a number with a plus in a value', { note: '+962795551234' }],
    ['a number in a nested list', { a: { b: ['x', 'call +962795551234'] } }],
  ];

  it.each(refused)('refuses %s in the audit log', (_name, details) =>
    inRollback(async () => {
      await expect(
        db.query(AUDIT, [randomUUID(), JSON.stringify(details)]),
      ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    }),
  );

  it.each(refused)('refuses %s in the security events', (_name, details) =>
    inRollback(async () => {
      await expect(
        db.query(EVENT, [randomUUID(), JSON.stringify(details)]),
      ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    }),
  );

  it('accepts the masked forms and ordinary values', () =>
    inRollback(async () => {
      const details = {
        phoneMasked: '+962*******34',
        emailMasked: 'a***@example.com',
        addressMasked: 'B***',
        sku: 'SKU-12345678',
        id: '0197c6a0-0000-7000-8000-000000000001',
        amountFils: 1200,
      };
      await db.query(AUDIT, [randomUUID(), JSON.stringify(details)]);
      await db.query(EVENT, [randomUUID(), JSON.stringify(details)]);
    }));
});

describe('the audit trail of real flows holds no raw personal data (db)', () => {
  const w = new World();
  let placed: Placed;

  beforeAll(async () => {
    await w.start();
    const wallet = await w.wallet('piiwallet');
    placed = await w.order();
    await w.confirmMessage(placed);
    await w.credit(placed, wallet, 1200).expect(201);
  });
  afterAll(async () => {
    await w.db.query(
      'DELETE FROM app.security_events WHERE subject_user_id = ANY($1)',
      [w.staffIds],
    );
    await w.db.query('DELETE FROM app.audit_logs WHERE actor_id = ANY($1)', [
      w.staffIds,
    ]);
    await w.stop();
  });

  it('keeps every audit row and security event free of emails and numbers', async () => {
    const flow = await w.db.query(
      `SELECT count(*)::int AS n FROM app.audit_logs WHERE entity_id = $1`,
      [placed.id],
    );
    expect(flow.rows[0].n).toBeGreaterThan(2);
    const audit = await w.db.query(
      `SELECT count(*)::int AS n FROM app.audit_logs WHERE ${EMAIL_IN_ROW} OR ${PHONE_IN_ROW}`,
    );
    const events = await w.db.query(
      `SELECT count(*)::int AS n FROM app.security_events WHERE ${EMAIL_IN_ROW} OR ${PHONE_IN_ROW}`,
    );
    expect([audit.rows[0].n, events.rows[0].n]).toEqual([0, 0]);
  });
});
