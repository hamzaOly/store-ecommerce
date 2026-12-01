import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import argon2 from 'argon2';
import pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/configure-app.js';
import { FieldCipher } from '../../src/crypto/field-cipher.js';
import { RATE_LIMIT_STORE } from '../../src/ratelimit/rate-limits.js';
import {
  PasswordBusyError,
  PasswordGate,
} from '../../src/staff/password-gate.js';
import { newTotpSecret, toBase32 } from '../../src/staff/totp.js';
import { MemoryRateLimitStore } from '../support/memory-rate-limit.js';

const ORIGIN = 'https://store.test';
const PASSWORD = 'correct horse battery staple 42';

describe('password checks outside the transaction (db)', () => {
  const migrator = new pg.Client({
    host: 'postgres',
    port: 5432,
    database: 'store_dev',
    user: 'store_migrator',
    password: readFileSync('/run/secrets/pg_migrator_password', 'utf8').trim(),
  });
  let app: INestApplication<App>;
  let mode: 'pass' | 'busy' | 'disable' = 'pass';
  let staffId: string;
  const login = `gate_${randomBytes(4).toString('hex')}`;
  const previousOrigins = process.env.ALLOWED_ORIGINS;
  const gate = new PasswordGate({ running: 4, waiting: 32 });
  const stub = {
    run: async <T>(work: () => Promise<T>): Promise<T> => {
      if (mode === 'busy') {
        throw new PasswordBusyError();
      }
      if (mode === 'disable') {
        await migrator.query(
          `UPDATE app.users SET status = 'DISABLED', updated_at = clock_timestamp() WHERE id = $1`,
          [staffId],
        );
      }
      return gate.run(work);
    },
  };
  const signIn = () =>
    request(app.getHttpServer())
      .post('/staff/auth/sign-in')
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ login, password: PASSWORD, code: '000000' }));
  const reasons = async () =>
    (
      await migrator.query<{ reason: string }>(
        `SELECT details->>'reason' AS reason FROM app.security_events
          WHERE subject_user_id = $1 AND event_type = 'staff.sign_in_failed'
          ORDER BY occurred_at, id`,
        [staffId],
      )
    ).rows.map((r) => r.reason);

  beforeAll(async () => {
    process.env.ALLOWED_ORIGINS = ORIGIN;
    await migrator.connect();
    staffId = (
      await migrator.query<{ id: string }>(
        `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
      )
    ).rows[0].id;
    await migrator.query(
      'INSERT INTO app.staff_accounts (user_id, login_name, created_by) VALUES ($1, $2, $1)',
      [staffId, login],
    );
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RATE_LIMIT_STORE)
      .useValue(new MemoryRateLimitStore())
      .overrideProvider(PasswordGate)
      .useValue(stub)
      .compile();
    const nest = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureApp(nest);
    await nest.init();
    app = nest;
    const sealed = moduleRef
      .get(FieldCipher)
      .seal('staff_credentials.totp_ciphertext', toBase32(newTotpSecret()));
    await migrator.query(
      `INSERT INTO app.staff_credentials (user_id, password_hash, totp_ciphertext, totp_key_version, totp_last_step)
       VALUES ($1, $2, $3, $4, NULL)`,
      [
        staffId,
        await argon2.hash(PASSWORD, { type: argon2.argon2id }),
        sealed.ciphertext,
        sealed.keyVersion,
      ],
    );
  });

  afterAll(async () => {
    await migrator.query(
      'DELETE FROM app.security_events WHERE subject_user_id = $1',
      [staffId],
    );
    await migrator.query(
      'DELETE FROM app.staff_credentials WHERE user_id = $1',
      [staffId],
    );
    await migrator.query('DELETE FROM app.staff_accounts WHERE user_id = $1', [
      staffId,
    ]);
    await migrator.query('DELETE FROM app.users WHERE id = $1', [staffId]);
    await migrator.end();
    await app.close();
    process.env.ALLOWED_ORIGINS = previousOrigins;
  });

  it('checks the password and then refuses a wrong second factor', async () => {
    mode = 'pass';
    await signIn().expect(401).expect({ error: 'sign_in_failed' });
    expect(await reasons()).toEqual(['second_factor']);
  });

  it('answers try_later when the gate is full, without recording a failure', async () => {
    mode = 'busy';
    await signIn().expect(503).expect({ error: 'try_later' });
    expect(await reasons()).toEqual(['second_factor']);
  });

  it('re-reads the account after the password check', async () => {
    mode = 'disable';
    await signIn().expect(401).expect({ error: 'sign_in_failed' });
    expect(await reasons()).toEqual(['second_factor', 'no_credential']);
  });
});
