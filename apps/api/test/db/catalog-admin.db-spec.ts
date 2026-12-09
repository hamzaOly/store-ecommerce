import { randomBytes } from 'node:crypto';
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
import { RATE_LIMIT_STORE } from '../../src/ratelimit/rate-limits.js';
import { MemoryRateLimitStore } from '../support/memory-rate-limit.js';

const ORIGIN = 'https://admin.store.test';
const STAFF = '__Host-store_staff';
const BASE = '/staff/catalog';
const UUID = '00000000-0000-4000-8000-000000000000';

type Row = Record<string, unknown> & { id: string; updatedAt: string };

describe('staff catalog management (db)', () => {
  let app: INestApplication<App>;
  let db: pg.Client;
  let sessions: SessionService;
  const t = randomBytes(3).toString('hex');
  const cookie: Record<string, string> = {};
  const staff: string[] = [];
  const roles: string[] = [];
  const previousOrigins = process.env.ALLOWED_ORIGINS;
  let admin = '';
  let owner = '';

  const one = async (sql: string, params: unknown[] = []) =>
    (await db.query<{ id: string }>(sql, params)).rows[0].id;
  const user = async () => {
    const id = await one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
    );
    staff.push(id);
    return id;
  };
  const withRole = async (family: string) => {
    const id = await user();
    const role = await one(
      `INSERT INTO app.roles (code, family) VALUES ($1, $2::app.role_family) RETURNING id`,
      [`${family.slice(0, 3).toLowerCase()}_${t}`, family],
    );
    roles.push(role);
    await db.query(
      'INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ($1, $2, $3)',
      [id, role, admin],
    );
    return id;
  };
  const signIn = async (id: string) => {
    await db.query(
      `INSERT INTO app.staff_credentials (user_id, password_hash, totp_ciphertext, totp_key_version) VALUES ($1, '$argon2id$v=19$fixture', $2, 1)`,
      [id, randomBytes(40)],
    );
    const issued = await sessions.create({
      userId: id,
      audience: 'STAFF',
      strength: 'PASSWORD_AND_TOTP',
      network: '127.0.0.1',
    });
    return `${STAFF}=${issued.token}`;
  };
  const call = (
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    who: string | undefined,
    body?: unknown,
  ) => {
    const req = request(app.getHttpServer())[method](`${BASE}${path}`);
    if (who !== undefined) {
      req.set('Cookie', cookie[who] ?? who);
    }
    if (method !== 'get') {
      req.set('Origin', ORIGIN);
      if (body !== undefined) {
        req.send(body as object);
      } else {
        req.set('Content-Type', 'application/json').send({});
      }
    }
    return req;
  };
  const slug = (label: string) => `adm-${t}-${label}`;
  const sku = (label: string) => `ADM-${t}-${label}`.toUpperCase();
  const category = async (label: string, parentId?: string) =>
    (
      await call('post', '/categories', 'owner', {
        slug: slug(label),
        nameAr: 'ar',
        nameEn: label,
        ...(parentId === undefined ? {} : { parentId }),
      }).expect(201)
    ).body as Row;
  const product = async (categoryId: string, label: string) =>
    (
      await call('post', '/products', 'owner', {
        categoryId,
        slug: slug(label),
        nameAr: 'ar',
        nameEn: label,
      }).expect(201)
    ).body as Row;
  const variant = async (productId: string, label: string, mode = 'HYBRID') =>
    (
      await call('post', `/products/${productId}/variants`, 'owner', {
        sku: sku(label),
        fulfillmentMode: mode,
        attributes: { size: label },
      }).expect(201)
    ).body as Row;
  const audit = async (entity: string) =>
    (
      await db.query<{ action: string; actor_id: string }>(
        'SELECT action, actor_id FROM app.audit_logs WHERE entity_id = $1 ORDER BY occurred_at',
        [entity],
      )
    ).rows;

  beforeAll(async () => {
    process.env.ALLOWED_ORIGINS = ORIGIN;
    db = new pg.Client({
      host: 'postgres',
      port: 5432,
      database: 'store_dev',
      user: 'store_migrator',
      password: readFileSync(
        '/run/secrets/pg_migrator_password',
        'utf8',
      ).trim(),
    });
    await db.connect();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RATE_LIMIT_STORE)
      .useValue(new MemoryRateLimitStore())
      .compile();
    const nest = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureApp(nest);
    await nest.init();
    app = nest as unknown as INestApplication<App>;
    sessions = moduleRef.get(SessionService);
    admin = await user();
    owner = await withRole('STORE_OWNER');
    const finance = await withRole('FINANCE');
    const sales = await withRole('SALES');
    const keeper = await withRole('WAREHOUSE_OPERATIONS');
    const pm = await withRole('PRODUCT_MANAGEMENT');
    const nobody = await user();
    cookie.owner = await signIn(owner);
    cookie.finance = await signIn(finance);
    cookie.sales = await signIn(sales);
    cookie.keeper = await signIn(keeper);
    cookie.pm = await signIn(pm);
    cookie.nobody = await signIn(nobody);
  });

  afterAll(async () => {
    process.env.ALLOWED_ORIGINS = previousOrigins;
    const like = `adm-${t}-%`;
    const carts = await db.query<{ cart_id: string }>(
      `SELECT DISTINCT cart_id FROM app.cart_items WHERE variant_id IN (SELECT id FROM app.product_variants WHERE sku LIKE $1)`,
      [`ADM-${t.toUpperCase()}-%`],
    );
    await db.query(
      `DELETE FROM app.cart_items WHERE variant_id IN (SELECT id FROM app.product_variants WHERE sku LIKE $1)`,
      [`ADM-${t.toUpperCase()}-%`],
    );
    await db.query('DELETE FROM app.carts WHERE id = ANY($1)', [
      carts.rows.map((r) => r.cart_id),
    ]);
    await db.query(
      `DELETE FROM app.supplier_availability_observations WHERE offer_id IN (SELECT id FROM app.supplier_offers WHERE external_sku LIKE 'X-${t}%')`,
    );
    await db.query(
      `DELETE FROM app.supplier_offer_costs WHERE offer_id IN (SELECT id FROM app.supplier_offers WHERE external_sku LIKE 'X-${t}%')`,
    );
    await db.query(
      `DELETE FROM app.supplier_offers WHERE external_sku LIKE 'X-${t}%'`,
    );
    await db.query(
      `DELETE FROM app.variant_prices WHERE variant_id IN (SELECT id FROM app.product_variants WHERE sku LIKE $1)`,
      [`ADM-${t.toUpperCase()}-%`],
    );
    await db.query('DELETE FROM app.suppliers WHERE code = $1', [`SUP-${t}`]);
    await db.query('DELETE FROM app.product_variants WHERE sku LIKE $1', [
      `ADM-${t.toUpperCase()}-%`,
    ]);
    await db.query('DELETE FROM app.products WHERE slug LIKE $1', [like]);
    await db.query(
      'DELETE FROM app.categories WHERE parent_id IS NOT NULL AND slug LIKE $1',
      [like],
    );
    await db.query('DELETE FROM app.categories WHERE slug LIKE $1', [like]);
    await db.query(
      'DELETE FROM app.security_events WHERE subject_user_id = ANY($1)',
      [staff],
    );
    await db.query('DELETE FROM app.audit_logs WHERE actor_id = ANY($1)', [
      staff,
    ]);
    await db.query('DELETE FROM app.user_sessions WHERE user_id = ANY($1)', [
      staff,
    ]);
    await db.query(
      'DELETE FROM app.staff_credentials WHERE user_id = ANY($1)',
      [staff],
    );
    await db.query('DELETE FROM app.user_roles WHERE user_id = ANY($1)', [
      staff,
    ]);
    await db.query('DELETE FROM app.roles WHERE id = ANY($1)', [roles]);
    await db.query('DELETE FROM app.users WHERE id = ANY($1)', [staff]);
    await db.end();
    await app.close();
  });

  const ROUTES: ['get' | 'post' | 'patch' | 'delete', string][] = [
    ['delete', `/products/${UUID}`],
    ['delete', `/variants/${UUID}`],
    ['get', '/categories'],
    ['post', '/categories'],
    ['patch', `/categories/${UUID}`],
    ['post', `/categories/${UUID}/archive`],
    ['post', `/categories/${UUID}/restore`],
    ['get', '/products'],
    ['get', `/products/${UUID}`],
    ['post', '/products'],
    ['patch', `/products/${UUID}`],
    ['post', `/products/${UUID}/archive`],
    ['post', `/products/${UUID}/restore`],
    ['post', `/products/${UUID}/variants`],
    ['patch', `/variants/${UUID}`],
    ['post', `/variants/${UUID}/archive`],
    ['post', `/variants/${UUID}/restore`],
  ];

  it('refuses a missing session with 401 and a wrong role with 403', async () => {
    for (const [method, path] of ROUTES) {
      await call(method, path, undefined).expect(401);
      for (const who of ['finance', 'sales', 'keeper', 'pm', 'nobody']) {
        const res = await call(method, path, who);
        expect({ method, path, who, status: res.status }).toEqual({
          method,
          path,
          who,
          status: 403,
        });
      }
    }
    await call('get', '/categories', 'owner').expect(200);
  });

  it('answers a malformed id with 404 for the owner', async () => {
    await call('get', '/products/not-a-uuid', 'owner').expect(404);
    await call('post', '/products/not-a-uuid/archive', 'owner').expect(404);
    await call('get', `/products/${UUID}`, 'owner').expect(404);
    await call('post', `/variants/${UUID}/archive`, 'owner').expect(404);
  });

  it('refuses unsafe requests without the origin or JSON', async () => {
    await request(app.getHttpServer())
      .post(`${BASE}/categories`)
      .set('Cookie', cookie.owner)
      .send({ slug: slug('o'), nameAr: 'a', nameEn: 'b' })
      .expect(403);
    await request(app.getHttpServer())
      .post(`${BASE}/categories`)
      .set('Cookie', cookie.owner)
      .set('Origin', ORIGIN)
      .set('Content-Type', 'text/plain')
      .send('x')
      .expect(415);
  });

  it('creates, lists, updates and audits categories', async () => {
    const root = await category('root');
    const child = await category('child', root.id);
    expect(child.parentId).toBe(root.id);
    expect(root.status).toBe('ACTIVE');
    const listed = (await call('get', '/categories', 'owner').expect(200))
      .body as { items: Row[] };
    expect(listed.items.map((c) => c.id)).toEqual(
      expect.arrayContaining([root.id, child.id]),
    );
    const patched = (
      await call('patch', `/categories/${child.id}`, 'owner', {
        expectedUpdatedAt: child.updatedAt,
        nameEn: 'Renamed',
      }).expect(200)
    ).body as Row;
    expect(patched.nameEn).toBe('Renamed');
    expect(patched.updatedAt).not.toBe(child.updatedAt);
    await call('patch', `/categories/${child.id}`, 'owner', {
      expectedUpdatedAt: child.updatedAt,
      nameEn: 'Again',
    }).expect(409);
    expect((await audit(child.id)).map((a) => a.action)).toEqual([
      'create',
      'update',
    ]);
    expect((await audit(child.id)).every((a) => a.actor_id === owner)).toBe(
      true,
    );
  });

  it('refuses bad category input', async () => {
    const bad: unknown[] = [
      {},
      { slug: 'Bad Slug', nameAr: 'a', nameEn: 'b' },
      { slug: slug('x'), nameAr: '', nameEn: 'b' },
      { slug: slug('x'), nameAr: '   ', nameEn: 'b' },
      { slug: slug('x'), nameAr: 'a', nameEn: 'b', extra: 1 },
      { slug: slug('x'), nameAr: 'a', nameEn: 'b', parentId: 'nope' },
      { slug: slug('x'), nameAr: 'a'.repeat(201), nameEn: 'b' },
      { slug: 5, nameAr: 'a', nameEn: 'b' },
      [],
    ];
    for (const body of bad) {
      const res = await call('post', '/categories', 'owner', body);
      expect({ body, status: res.status }).toEqual({ body, status: 400 });
      expect(res.body).toEqual({ error: 'invalid_request' });
    }
    await call('post', '/categories', 'owner', {
      slug: slug('ghost'),
      nameAr: 'a',
      nameEn: 'b',
      parentId: UUID,
    }).expect(409);
  });

  it('refuses duplicates, empty and stale category updates', async () => {
    const first = await category('dup');
    const res = await call('post', '/categories', 'owner', {
      slug: slug('dup'),
      nameAr: 'a',
      nameEn: 'b',
    }).expect(409);
    expect(res.body).toEqual({ error: 'conflict', reason: 'slug_taken' });
    await call('patch', `/categories/${first.id}`, 'owner', {
      expectedUpdatedAt: first.updatedAt,
    }).expect(400);
    await call('patch', `/categories/${first.id}`, 'owner', {
      nameEn: 'x',
    }).expect(400);
    await call('patch', `/categories/${first.id}`, 'owner', {
      expectedUpdatedAt: '2020-01-01',
      nameEn: 'x',
    }).expect(400);
    await call('patch', `/categories/${first.id}`, 'owner', {
      expectedUpdatedAt: first.updatedAt,
      slug: 'new-slug',
    }).expect(400);
    await call('patch', `/categories/${UUID}`, 'owner', {
      expectedUpdatedAt: first.updatedAt,
      nameEn: 'x',
    }).expect(404);
  });

  it('refuses a category cycle and an archived parent', async () => {
    const top = await category('cyc-top');
    const mid = await category('cyc-mid', top.id);
    const res = await call('patch', `/categories/${top.id}`, 'owner', {
      expectedUpdatedAt: top.updatedAt,
      parentId: mid.id,
    }).expect(409);
    expect(res.body).toEqual({ error: 'conflict', reason: 'category_cycle' });
    await call('post', `/categories/${mid.id}/archive`, 'owner').expect(200);
    const archived = await call('post', '/categories', 'owner', {
      slug: slug('cyc-under'),
      nameAr: 'a',
      nameEn: 'b',
      parentId: mid.id,
    }).expect(409);
    expect(archived.body).toEqual({
      error: 'conflict',
      reason: 'reference_archived',
    });
  });

  it('archives and restores categories with their rules', async () => {
    const parent = await category('arc-parent');
    const kid = await category('arc-kid', parent.id);
    const busy = await call(
      'post',
      `/categories/${parent.id}/archive`,
      'owner',
    ).expect(409);
    expect(busy.body).toEqual({
      error: 'conflict',
      reason: 'has_active_children',
    });
    const item = await product(kid.id, 'arc-prod');
    await call('post', `/categories/${kid.id}/archive`, 'owner').expect(409);
    await call('post', `/products/${item.id}/archive`, 'owner').expect(200);
    await call('post', `/categories/${kid.id}/archive`, 'owner').expect(200);
    const again = await call(
      'post',
      `/categories/${kid.id}/archive`,
      'owner',
    ).expect(200);
    expect(again.body.status).toBe('ARCHIVED');
    expect(
      (await audit(kid.id)).filter((a) => a.action === 'archive'),
    ).toHaveLength(1);
    await call('post', `/categories/${parent.id}/archive`, 'owner').expect(200);
    const refused = await call(
      'post',
      `/categories/${kid.id}/restore`,
      'owner',
    ).expect(409);
    expect(refused.body.reason).toBe('reference_archived');
    await call('post', `/categories/${parent.id}/restore`, 'owner').expect(200);
    await call('post', `/categories/${kid.id}/restore`, 'owner').expect(200);
  });

  it('manages products, lists with filters and audits', async () => {
    const cat = await category('prod-cat');
    const a = await product(cat.id, 'alpha');
    const b = await product(cat.id, 'beta');
    expect(a.descriptionAr).toBe('');
    const detail = (await call('get', `/products/${a.id}`, 'owner').expect(200))
      .body as Row & { variants: unknown[] };
    expect(detail.variants).toEqual([]);
    const patched = (
      await call('patch', `/products/${a.id}`, 'owner', {
        expectedUpdatedAt: a.updatedAt,
        nameEn: 'Alpha 2',
        descriptionEn: 'Text',
      }).expect(200)
    ).body as Row;
    expect(patched.nameEn).toBe('Alpha 2');
    const dup = await call('post', '/products', 'owner', {
      categoryId: cat.id,
      slug: slug('alpha'),
      nameAr: 'a',
      nameEn: 'b',
    }).expect(409);
    expect(dup.body.reason).toBe('slug_taken');
    await call('post', `/products/${b.id}/archive`, 'owner').expect(200);
    const filtered = (
      await call(
        'get',
        `/products?categoryId=${cat.id}&status=DRAFT`,
        'owner',
      ).expect(200)
    ).body as { items: Row[]; total: number };
    expect(filtered.items.map((p) => p.id)).toEqual([a.id]);
    expect(filtered.total).toBe(1);
    const searched = (
      await call('get', `/products?q=${slug('bet')}`, 'owner').expect(200)
    ).body as { items: Row[] };
    expect(searched.items.map((p) => p.id)).toEqual([b.id]);
    for (const wild of ['%', '_']) {
      const none = (
        await call(
          'get',
          `/products?q=${encodeURIComponent(wild)}`,
          'owner',
        ).expect(200)
      ).body as { items: Row[] };
      expect(none.items).toHaveLength(0);
    }
    const paged = (
      await call(
        'get',
        `/products?categoryId=${cat.id}&limit=1&offset=1`,
        'owner',
      ).expect(200)
    ).body as { items: Row[]; total: number };
    expect(paged.items).toHaveLength(1);
    expect(paged.total).toBe(2);
    for (const query of [
      'limit=0',
      'limit=101',
      'offset=-1',
      'status=NOPE',
      'categoryId=x',
      'q=',
      'extra=1',
    ]) {
      await call('get', `/products?${query}`, 'owner').expect(400);
    }
    expect((await audit(a.id)).map((x) => x.action)).toEqual([
      'create',
      'update',
    ]);
    await call('post', '/products', 'owner', {
      categoryId: UUID,
      slug: slug('orphan'),
      nameAr: 'a',
      nameEn: 'b',
    }).expect(409);
  });

  it('keeps a product out of an archived category', async () => {
    const cat = await category('gone-cat');
    await call('post', `/categories/${cat.id}/archive`, 'owner').expect(200);
    const res = await call('post', '/products', 'owner', {
      categoryId: cat.id,
      slug: slug('gone-prod'),
      nameAr: 'a',
      nameEn: 'b',
    }).expect(409);
    expect(res.body.reason).toBe('reference_archived');
  });

  it('creates variants and refuses bad SKUs, modes and attributes', async () => {
    const cat = await category('var-cat');
    const item = await product(cat.id, 'var-prod');
    const made = await variant(item.id, 'one', 'WAREHOUSE');
    expect(made.attributes).toEqual({ size: 'one' });
    const dup = await call('post', `/products/${item.id}/variants`, 'owner', {
      sku: sku('one'),
      fulfillmentMode: 'HYBRID',
    }).expect(409);
    expect(dup.body.reason).toBe('sku_taken');
    const bad: unknown[] = [
      { sku: 'lower', fulfillmentMode: 'HYBRID' },
      { sku: sku('two'), fulfillmentMode: 'ANY' },
      { sku: sku('two') },
      { sku: sku('two'), fulfillmentMode: 'HYBRID', attributes: [] },
      { sku: sku('two'), fulfillmentMode: 'HYBRID', attributes: { Bad: 'x' } },
      {
        sku: sku('two'),
        fulfillmentMode: 'HYBRID',
        attributes: { a: { b: 1 } },
      },
      { sku: sku('two'), fulfillmentMode: 'HYBRID', attributes: { a: '' } },
      {
        sku: sku('two'),
        fulfillmentMode: 'HYBRID',
        attributes: Object.fromEntries(
          Array.from({ length: 21 }, (_, i) => [`k${i}`, 'v']),
        ),
      },
      { sku: sku('two'), fulfillmentMode: 'HYBRID', status: 'ACTIVE' },
    ];
    for (const body of bad) {
      const res = await call(
        'post',
        `/products/${item.id}/variants`,
        'owner',
        body,
      );
      expect({ body, status: res.status }).toEqual({ body, status: 400 });
    }
    await call('post', `/products/${UUID}/variants`, 'owner', {
      sku: sku('three'),
      fulfillmentMode: 'HYBRID',
    }).expect(404);
    const patched = (
      await call('patch', `/variants/${made.id}`, 'owner', {
        expectedUpdatedAt: made.updatedAt,
        attributes: { size: 'two', weight: 5 },
      }).expect(200)
    ).body as Row;
    expect(patched.attributes).toEqual({ size: 'two', weight: 5 });
    await call('patch', `/variants/${made.id}`, 'owner', {
      expectedUpdatedAt: made.updatedAt,
      attributes: {},
    }).expect(409);
    await call('patch', `/variants/${made.id}`, 'owner', {
      expectedUpdatedAt: patched.updatedAt,
      sku: sku('new'),
    }).expect(400);
    expect((await audit(made.id)).map((x) => x.action)).toEqual([
      'create',
      'update',
    ]);
  });

  it('refuses a mode change the database forbids', async () => {
    const cat = await category('mode-cat');
    const item = await product(cat.id, 'mode-prod');
    const made = await variant(item.id, 'mode', 'HYBRID');
    const supplier = await one(
      `INSERT INTO app.suppliers (code, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
      [`SUP-${t}`],
    );
    await db.query(
      `INSERT INTO app.supplier_offers (supplier_id, variant_id, external_sku, lead_time_days, min_quantity, active, updated_at) VALUES ($1, $2, $3, 1, 1, true, now())`,
      [supplier, made.id, `X-${t}-1`],
    );
    const res = await call('patch', `/variants/${made.id}`, 'owner', {
      expectedUpdatedAt: made.updatedAt,
      fulfillmentMode: 'WAREHOUSE',
    }).expect(409);
    expect(res.body).toEqual({ error: 'conflict', reason: 'mode_conflict' });
    await db.query(
      'UPDATE app.supplier_offers SET active = false WHERE variant_id = $1',
      [made.id],
    );
    const ok = await call('patch', `/variants/${made.id}`, 'owner', {
      expectedUpdatedAt: made.updatedAt,
      fulfillmentMode: 'WAREHOUSE',
    }).expect(200);
    expect(ok.body.fulfillmentMode).toBe('WAREHOUSE');
  });

  it('archives a product with its variants and restores them one by one', async () => {
    const cat = await category('cas-cat');
    const item = await product(cat.id, 'cas-prod');
    const v1 = await variant(item.id, 'c1');
    const v2 = await variant(item.id, 'c2');
    await call('post', `/variants/${v2.id}/archive`, 'owner').expect(200);
    const archived = await call(
      'post',
      `/products/${item.id}/archive`,
      'owner',
    ).expect(200);
    expect(archived.body.status).toBe('ARCHIVED');
    const detail = (
      await call('get', `/products/${item.id}`, 'owner').expect(200)
    ).body as { variants: { status: string }[] };
    expect(detail.variants.map((v) => v.status)).toEqual([
      'ARCHIVED',
      'ARCHIVED',
    ]);
    const refused = await call(
      'post',
      `/variants/${v1.id}/restore`,
      'owner',
    ).expect(409);
    expect(refused.body.reason).toBe('reference_archived');
    await call('post', `/variants/new/${v1.id}`, 'owner').expect(404);
    await call('post', `/products/${item.id}/restore`, 'owner').expect(200);
    const afterRestore = (
      await call('get', `/products/${item.id}`, 'owner').expect(200)
    ).body as { variants: { status: string }[] };
    expect(afterRestore.variants.map((v) => v.status)).toEqual([
      'ARCHIVED',
      'ARCHIVED',
    ]);
    await call('post', `/variants/${v1.id}/restore`, 'owner').expect(200);
    expect((await audit(item.id)).map((x) => x.action)).toEqual([
      'create',
      'archive',
      'restore',
    ]);
    await call('post', `/products/${item.id}/variants`, 'owner', {
      sku: sku('c3'),
      fulfillmentMode: 'HYBRID',
    }).expect(201);
    await call('post', `/products/${item.id}/archive`, 'owner').expect(200);
    const blocked = await call(
      'post',
      `/products/${item.id}/variants`,
      'owner',
      {
        sku: sku('c4'),
        fulfillmentMode: 'HYBRID',
      },
    ).expect(409);
    expect(blocked.body.reason).toBe('reference_archived');
  });

  it('hides archived items from the public catalog and the cart', async () => {
    const cat = await category('pub-cat');
    const item = await product(cat.id, 'pub-prod');
    const made = await variant(item.id, 'pub', 'DROPSHIPPING');
    const supplier = await one(
      `INSERT INTO app.suppliers (code, name_ar, name_en, status, updated_at) VALUES ($1, 'ar', 'en', 'ACTIVE', now()) ON CONFLICT (code) DO UPDATE SET status = 'ACTIVE' RETURNING id`,
      [`SUP-${t}`],
    );
    const offer = await one(
      `INSERT INTO app.supplier_offers (supplier_id, variant_id, external_sku, lead_time_days, min_quantity, active, updated_at) VALUES ($1, $2, $3, 1, 1, true, now()) RETURNING id`,
      [supplier, made.id, `X-${t}-2`],
    );
    await db.query(
      `INSERT INTO app.supplier_availability_observations (offer_id, status, quantity, observed_at, valid_until, operation_key, created_by) VALUES ($1, 'AVAILABLE', NULL, now() - interval '1 minute', now() + interval '1 day', $2, $3)`,
      [offer, `obs-${offer}`, admin],
    );
    await db.query(
      `INSERT INTO app.supplier_offer_costs (offer_id, cost_fils, currency, valid_from, valid_until, created_by) VALUES ($1, 100, 'KWD', now() - interval '1 minute', now() + interval '1 day', $2)`,
      [offer, admin],
    );
    await db.query(
      `INSERT INTO app.variant_prices (variant_id, amount_fils, currency, valid_from, created_by) VALUES ($1, 2500, 'KWD', now() - interval '1 day', $2)`,
      [made.id, admin],
    );
    const draftView = await request(app.getHttpServer()).get(
      `/catalog/products/${slug('pub-prod')}`,
    );
    expect(draftView.status).toBe(404);
    await call('post', `/products/${item.id}/publish`, 'owner').expect(200);
    const shown = await request(app.getHttpServer()).get(
      `/catalog/products/${slug('pub-prod')}`,
    );
    expect(shown.status).toBe(200);
    const added = await request(app.getHttpServer())
      .put(`/cart/items/${made.id}`)
      .set('Origin', ORIGIN)
      .send({ quantity: 1 });
    expect(added.status).toBe(200);
    await call('post', `/variants/${made.id}/archive`, 'owner').expect(200);
    const refused = await request(app.getHttpServer())
      .put(`/cart/items/${made.id}`)
      .set('Origin', ORIGIN)
      .send({ quantity: 1 });
    expect(refused.status).toBe(409);
    await call('post', `/products/${item.id}/archive`, 'owner').expect(200);
    const hidden = await request(app.getHttpServer()).get(
      `/catalog/products/${slug('pub-prod')}`,
    );
    expect(hidden.status).toBe(404);
    const search = await request(app.getHttpServer()).get(
      `/catalog/products?q=${slug('pub-prod')}`,
    );
    expect((search.body as { items: unknown[] }).items).toHaveLength(0);
  });

  it('lets only one of two concurrent updates win', async () => {
    const cat = await category('race-cat');
    const item = await product(cat.id, 'race-prod');
    const results = await Promise.all(
      ['A', 'B'].map((name) =>
        call('patch', `/products/${item.id}`, 'owner', {
          expectedUpdatedAt: item.updatedAt,
          nameEn: name,
        }),
      ),
    );
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      200, 409,
    ]);
    const final = (
      await call('get', `/products/${item.id}`, 'owner').expect(200)
    ).body as Row;
    const winner = results.find((r) => r.status === 200)?.body as Row;
    expect(final.nameEn).toBe(winner.nameEn);
  });

  it('erases an unused product and archives a used one', async () => {
    const cat = await category('erase-cat');
    const fresh = await product(cat.id, 'erase-fresh');
    const freshVariant = await variant(fresh.id, 'erase-fresh');
    const gone = await call('delete', `/products/${fresh.id}`, 'owner').expect(
      200,
    );
    expect(gone.body).toEqual({ outcome: 'DELETED' });
    const left = await db.query(
      'SELECT 1 FROM app.products WHERE id = $1 UNION ALL SELECT 1 FROM app.product_variants WHERE id = $2',
      [fresh.id, freshVariant.id],
    );
    expect(left.rowCount).toBe(0);
    expect((await audit(fresh.id)).map((r) => r.action)).toEqual([
      'create',
      'erase',
    ]);
    await call('delete', `/products/${fresh.id}`, 'owner').expect(404);

    const used = await product(cat.id, 'erase-used');
    const usedVariant = await variant(used.id, 'erase-used');
    await db.query(
      `INSERT INTO app.variant_prices (variant_id, amount_fils, currency, valid_from, created_by) VALUES ($1, 900, 'KWD', now() - interval '1 day', $2)`,
      [usedVariant.id, admin],
    );
    const kept = await call('delete', `/products/${used.id}`, 'owner').expect(
      200,
    );
    expect(kept.body).toEqual({ outcome: 'ARCHIVED' });
    const rows = await db.query<{ p: string; v: string }>(
      `SELECT p.status AS p, v.status AS v FROM app.products p JOIN app.product_variants v ON v.product_id = p.id WHERE p.id = $1`,
      [used.id],
    );
    expect(rows.rows).toEqual([{ p: 'ARCHIVED', v: 'ARCHIVED' }]);
    expect((await audit(used.id)).map((r) => r.action)).toEqual([
      'create',
      'archive',
    ]);
    const again = await call('delete', `/products/${used.id}`, 'owner').expect(
      200,
    );
    expect(again.body).toEqual({ outcome: 'ARCHIVED' });
  });

  it('erases an unused variant and archives one in a cart', async () => {
    const cat = await category('erasev-cat');
    const item = await product(cat.id, 'erasev-prod');
    const loose = await variant(item.id, 'erasev-loose');
    const carted = await variant(item.id, 'erasev-cart');
    const cart = await one(
      "INSERT INTO app.carts (capability_hash, expires_at, updated_at) VALUES ($1, now() + interval '1 day', now()) RETURNING id",
      [randomBytes(32)],
    );
    await db.query(
      'INSERT INTO app.cart_items (cart_id, variant_id, quantity, updated_at) VALUES ($1, $2, 1, now())',
      [cart, carted.id],
    );
    expect(
      (await call('delete', `/variants/${loose.id}`, 'owner').expect(200)).body,
    ).toEqual({ outcome: 'DELETED' });
    expect(
      (await call('delete', `/variants/${carted.id}`, 'owner').expect(200))
        .body,
    ).toEqual({ outcome: 'ARCHIVED' });
    const states = await db.query<{ status: string }>(
      'SELECT status FROM app.product_variants WHERE product_id = $1',
      [item.id],
    );
    expect(states.rows).toEqual([{ status: 'ARCHIVED' }]);
    await call('delete', `/variants/${UUID}`, 'owner').expect(404);
    await call('delete', '/variants/not-a-uuid', 'owner').expect(404);
  });
});
