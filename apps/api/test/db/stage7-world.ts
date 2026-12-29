import { FEE_NOTICE_VERSION } from '../../src/orders/checkout.input.js';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { SessionService } from '../../src/auth/session.service.js';
import { configureApp } from '../../src/configure-app.js';
import { PhoneIndex } from '../../src/crypto/phone.js';
import { HoldReleaseService } from '../../src/holds/hold-release.service.js';
import {
  EVIDENCE_STORE,
  IMAGE_SCANNER,
  type ImageScanner,
  type ScanVerdict,
} from '../../src/images/image-store.js';
import { pngBytes } from '../../src/images/image-fixtures.js';
import { FakeOtpSender } from '../../src/identity/otp-sender.js';
import {
  RATE_LIMIT_POLICIES,
  RATE_LIMIT_STORE,
  RATE_LIMITS,
} from '../../src/ratelimit/rate-limits.js';
import { PAYPAL_CLIENT } from '../../src/online/paypal.client.js';
import { FakePayPal } from '../support/fake-paypal.js';
import { MemoryImageStore } from '../support/memory-image-store.js';
import {
  MemoryRateLimitStore,
  RELAXED_LIMITS,
} from '../support/memory-rate-limit.js';

export const ORIGIN = 'https://store.test';
const CUSTOMER = '__Host-store_session';
const STAFF = '__Host-store_staff';
export const PAYEE = 'SYNTHETIC-PAYEE-ACCOUNT-0001';

export type Who = { id: string; phone: string; cookie: string };
export type Placed = {
  reference: string;
  who: Who;
  id: string;
  createdAt: Date;
};

export class World {
  constructor(private readonly strictLimits = false) {}

  readonly t = randomBytes(3).toString('hex');
  readonly store = new MemoryImageStore();
  readonly paypal = new FakePayPal();
  readonly verdict: { value: ScanVerdict } = { value: 'CLEAN' };
  readonly staff: Record<string, string> = {};
  readonly ids: Record<string, string> = {};
  readonly staffIds: string[] = [];
  readonly previousOrigins = process.env.ALLOWED_ORIGINS;
  admin = '';
  app!: INestApplication<App>;
  sweeper!: HoldReleaseService;
  otp!: FakeOtpSender;
  sessions!: SessionService;
  private phones!: PhoneIndex;
  private product = '';
  private counter = 0;
  readonly db = new pg.Client({
    host: 'postgres',
    port: 5432,
    database: 'store_dev',
    user: 'store_migrator',
    password: readFileSync('/run/secrets/pg_migrator_password', 'utf8').trim(),
  });

  one = async (sql: string, params: unknown[] = []) =>
    (await this.db.query<{ id: string }>(sql, params)).rows[0].id;
  count = async (sql: string, params: unknown[] = []) =>
    Number((await this.db.query<{ n: string }>(sql, params)).rows[0].n);

  async start(): Promise<void> {
    process.env.ALLOWED_ORIGINS = ORIGIN;
    await this.db.connect();
    this.admin = await this.one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
    );
    await this.db.query(`SELECT set_config('app.actor_id', $1, false)`, [
      this.admin,
    ]);
    await this.db.query(
      `INSERT INTO app.order_policies (version, reservation_minutes, extension_minutes, max_extensions, max_open_orders_per_user, active_from, created_by)
       VALUES ((SELECT coalesce(max(version), 0) + 1 FROM app.order_policies), 60, 30, 2, 50, clock_timestamp() - interval '1 minute', $1)`,
      [this.admin],
    );
    await this.db.query(
      `INSERT INTO app.payment_policies (version, settlement_window_minutes, active_from, created_by)
       VALUES ((SELECT coalesce(max(version), 0) + 1 FROM app.payment_policies), 420, clock_timestamp() - interval '1 minute', $1)`,
      [this.admin],
    );
    const category = await this.one(
      `INSERT INTO app.categories (slug, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
      [`s7-c-${this.t}`],
    );
    this.product = await this.one(
      `INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, updated_at) VALUES ($1, $2, 'ar', 'en', '', '', now()) RETURNING id`,
      [category, `s7-p-${this.t}`],
    );
    const scanner: ImageScanner = {
      scan: () => Promise.resolve(this.verdict.value),
    };
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RATE_LIMIT_STORE)
      .useValue(new MemoryRateLimitStore())
      .overrideProvider(RATE_LIMIT_POLICIES)
      .useValue(this.strictLimits ? RATE_LIMITS : RELAXED_LIMITS)
      .overrideProvider(PAYPAL_CLIENT)
      .useValue(this.paypal)
      .overrideProvider(EVIDENCE_STORE)
      .useValue(this.store)
      .overrideProvider(IMAGE_SCANNER)
      .useValue(scanner)
      .compile();
    const nest = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureApp(nest);
    await nest.init();
    this.app = nest as unknown as INestApplication<App>;
    this.sessions = moduleRef.get(SessionService);
    this.phones = moduleRef.get(PhoneIndex);
    this.sweeper = moduleRef.get(HoldReleaseService);
    this.otp = moduleRef.get(FakeOtpSender);
    for (const [name, family] of [
      ['owner', 'STORE_OWNER'],
      ['finance', 'FINANCE'],
      ['finance2', 'FINANCE'],
      ['sales', 'SALES'],
      ['keeper', 'WAREHOUSE_OPERATIONS'],
    ] as const) {
      await this.staffUser(name, family);
    }
  }

  async stop(): Promise<void> {
    process.env.ALLOWED_ORIGINS = this.previousOrigins;
    await this.db.query(
      'DELETE FROM app.user_sessions WHERE user_id = ANY($1)',
      [this.staffIds],
    );
    await this.db.query(
      'DELETE FROM app.staff_credentials WHERE user_id = ANY($1)',
      [this.staffIds],
    );
    await this.db.query('DELETE FROM app.user_roles WHERE user_id = ANY($1)', [
      this.staffIds,
    ]);
    await this.db.query('DELETE FROM app.roles WHERE code LIKE $1', [
      `s7_%_${this.t}`,
    ]);
    await this.app.close();
    await this.db.end();
  }

  private async staffUser(name: string, family: string): Promise<void> {
    const id = await this.one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
    );
    const role = await this.one(
      `INSERT INTO app.roles (code, family) VALUES ($1, $2::app.role_family) RETURNING id`,
      [`s7_${name}_${this.t}`, family],
    );
    this.staffIds.push(id);
    this.ids[name] = id;
    await this.db.query(
      'INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ($1, $2, $3)',
      [id, role, this.admin],
    );
    await this.db.query(
      `INSERT INTO app.staff_credentials (user_id, password_hash, totp_ciphertext, totp_key_version) VALUES ($1, '$argon2id$v=19$fixture', $2, 1)`,
      [id, randomBytes(40)],
    );
    const issued = await this.sessions.create({
      userId: id,
      audience: 'STAFF',
      strength: 'PASSWORD_AND_TOTP',
      network: '127.0.0.1',
    });
    this.staff[name] = `${STAFF}=${issued.token}`;
  }

  async stale(name: string): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    await this.db.query(
      `INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, created_at, expires_at, mfa_at, last_seen_at)
       VALUES ($1, 'STAFF', $2, 'PASSWORD_AND_TOTP', now() - interval '1 day', now() + interval '1 hour', now() - interval '1 day', now())`,
      [this.ids[name], createHash('sha256').update(token).digest()],
    );
    return `${STAFF}=${token}`;
  }

  async customer(): Promise<Who> {
    const id = await this.one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('CUSTOMER', 'ar', now()) RETURNING id`,
    );
    const phone = `+96279${randomInt(0, 10_000_000).toString().padStart(7, '0')}`;
    const index = this.phones.index(phone);
    await this.db.query(
      `INSERT INTO app.user_phones (user_id, phone_ciphertext, encryption_key_version, phone_blind_index, blind_index_key_version, verified_at) VALUES ($1, $2, 1, $3, $4, now())`,
      [id, randomBytes(40), index.index, index.keyVersion],
    );
    const token = randomBytes(32).toString('base64url');
    await this.db.query(
      `INSERT INTO app.user_sessions (user_id, audience, token_hash, auth_strength, expires_at) VALUES ($1, 'CUSTOMER', $2, 'PHONE_OTP', now() + interval '1 hour')`,
      [id, createHash('sha256').update(token).digest()],
    );
    return { id, phone, cookie: `${CUSTOMER}=${token}` };
  }

  async variant(
    mode: 'DROPSHIPPING' | 'WAREHOUSE',
    price = 600,
    onHand = 50,
  ): Promise<{ id: string; inventory: string | null }> {
    this.counter += 1;
    const n = this.counter;
    const id = await this.one(
      `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, attributes, updated_at) VALUES ($1, $2, $3::app.fulfillment_mode, '{}', now()) RETURNING id`,
      [this.product, `S7-${this.t}-${n}`.toUpperCase(), mode],
    );
    await this.db.query(
      `INSERT INTO app.variant_prices (variant_id, amount_fils, currency, valid_from, created_by) VALUES ($1, $2, 'JOD', now() - interval '1 day', $3)`,
      [id, price, this.admin],
    );
    if (mode === 'WAREHOUSE') {
      const warehouse = await this.one(
        `INSERT INTO app.warehouses (code, name_ar, name_en, address_text, contact_phone, contact_email, status, updated_at) VALUES ($1, 'ar', 'en', 'synthetic', '+10000000', 'w@example.invalid', 'ACTIVE', now()) RETURNING id`,
        [`S7W${this.t}${n}`.toUpperCase()],
      );
      const location = await this.one(
        `INSERT INTO app.inventory_locations (warehouse_id, code) VALUES ($1, 'A1') RETURNING id`,
        [warehouse],
      );
      const inventory = await this.one(
        'INSERT INTO app.inventory (variant_id, location_id) VALUES ($1, $2) RETURNING id',
        [id, location],
      );
      await this.db.query(
        `INSERT INTO app.stock_movements (inventory_id, operation_key, reason, delta_on_hand, delta_reserved, actor_id) VALUES ($1, $2, 'INITIAL', $3, 0, $4)`,
        [inventory, `s7-${this.t}-${n}`, onHand, this.admin],
      );
      return { id, inventory };
    }
    const supplier = await this.one(
      `INSERT INTO app.suppliers (code, name_ar, name_en, status, updated_at) VALUES ($1, 'ar', 'en', 'ACTIVE', now()) RETURNING id`,
      [`S7S${this.t}${n}`.toUpperCase()],
    );
    const offer = await this.one(
      `INSERT INTO app.supplier_offers (supplier_id, variant_id, external_sku, lead_time_days, active, updated_at) VALUES ($1, $2, $3, 3, true, now()) RETURNING id`,
      [supplier, id, `X7-${this.t}-${n}`],
    );
    await this.db.query(
      `INSERT INTO app.supplier_availability_observations (offer_id, status, quantity, observed_at, valid_until, operation_key, created_by) VALUES ($1, 'AVAILABLE', NULL, now() - interval '1 minute', now() + interval '1 day', $2, $3)`,
      [offer, `obs-${offer}`, this.admin],
    );
    await this.db.query(
      `INSERT INTO app.supplier_offer_costs (offer_id, cost_fils, currency, valid_from, valid_until, created_by) VALUES ($1, 100, 'JOD', now() - interval '1 minute', now() + interval '1 day', $2)`,
      [offer, this.admin],
    );
    return { id, inventory: null };
  }

  get = (path: string, cookie?: string) => {
    const req = request(this.app.getHttpServer()).get(path);
    return cookie === undefined ? req : req.set('Cookie', cookie);
  };
  post = (path: string, body: unknown, cookie?: string, origin = ORIGIN) => {
    const req = request(this.app.getHttpServer())
      .post(path)
      .set('Origin', origin)
      .set('Content-Type', 'application/json');
    if (cookie !== undefined) {
      req.set('Cookie', cookie);
    }
    return req.send(JSON.stringify(body));
  };

  del = (path: string, cookie?: string, origin = ORIGIN) => {
    const req = request(this.app.getHttpServer())
      .delete(path)
      .set('Origin', origin)
      .set('Content-Type', 'application/json');
    return cookie === undefined ? req : req.set('Cookie', cookie);
  };

  async order(
    quantity = 2,
    options: {
      mode?: 'DROPSHIPPING' | 'WAREHOUSE';
      price?: number;
      onHand?: number;
      variant?: { id: string; inventory: string | null };
      delivery?: boolean;
      usd?: number;
    } = {},
  ): Promise<
    Placed & {
      inventory: string | null;
      variant: { id: string; inventory: string | null };
    }
  > {
    const v =
      options.variant ??
      (await this.variant(
        options.mode ?? 'DROPSHIPPING',
        options.price ?? 600,
        options.onHand ?? 50,
      ));
    if (options.usd !== undefined) {
      await this.db.query(
        `INSERT INTO app.variant_prices (variant_id, amount_fils, currency, valid_from, created_by) VALUES ($1, $2, 'USD', now() - interval '1 day', $3)`,
        [v.id, options.usd, this.admin],
      );
    }
    const who = await this.customer();
    const cart = await this.one(
      `INSERT INTO app.carts (user_id, updated_at) VALUES ($1, now()) RETURNING id`,
      [who.id],
    );
    await this.db.query(
      'INSERT INTO app.cart_items (cart_id, variant_id, quantity, updated_at) VALUES ($1, $2, $3, now())',
      [cart, v.id, quantity],
    );
    const res = await this.post(
      '/checkout',
      {
        checkoutKey: randomBytes(12).toString('hex'),
        consent: true,
        ...(options.usd === undefined ? {} : { currency: 'USD' }),
        ...(options.delivery === true
          ? {
              deliveryMethod: 'DELIVERY',
              feeNoticeVersion: FEE_NOTICE_VERSION,
              address: {
                country: 'DE',
                city: 'Synthetic city',
                street: 'Synthetic street 99',
                building: '12',
              },
            }
          : { deliveryMethod: 'PICKUP' }),
      },
      who.cookie,
    ).expect(201);
    const reference = (res.body as { order: { reference: string } }).order
      .reference;
    const row = await this.db.query<{ id: string; at: Date }>(
      'SELECT id, created_at AS at FROM app.orders WHERE reference = $1',
      [reference],
    );
    return {
      reference,
      who,
      id: row.rows[0].id,
      createdAt: row.rows[0].at,
      inventory: v.inventory,
      variant: v,
    };
  }

  orderId = (reference: string) =>
    this.one('SELECT id FROM app.orders WHERE reference = $1', [reference]);

  async confirmMessage(placed: Placed, as = 'finance'): Promise<void> {
    await this.post(
      `/staff/finance/orders/${placed.reference}/message-receipt`,
      { senderPhone: placed.who.phone },
      this.staff[as],
    ).expect(201);
  }

  async wallet(name: string, active = true): Promise<string> {
    const code = `${name}-${this.t}`;
    await this.post(
      '/staff/config/wallet-methods',
      { code, nameAr: 'محفظة', nameEn: `Wallet ${name}`, active, payee: PAYEE },
      this.staff.owner,
    ).expect(201);
    return code;
  }

  credit(
    p: Placed,
    wallet: string,
    amountFils: number,
    extra: object = {},
    as = 'finance',
  ) {
    return this.post(
      `/staff/finance/orders/${p.reference}/verifications`,
      {
        walletCode: wallet,
        transactionReference: `TX-${randomBytes(5).toString('hex')}`,
        amountFils,
        creditedAt: new Date(p.createdAt.getTime() + 1).toISOString(),
        evidence: { data: pngBytes(32, 32).toString('base64') },
        ...extra,
      },
      this.staff[as],
    );
  }

  reserved = (inventory: string) =>
    this.count('SELECT reserved AS n FROM app.inventory WHERE id = $1', [
      inventory,
    ]);
  paymentStatus = async (reference: string) =>
    (
      await this.db.query<{ s: string }>(
        'SELECT payment_status::text AS s FROM app.orders WHERE reference = $1',
        [reference],
      )
    ).rows[0].s;
}
