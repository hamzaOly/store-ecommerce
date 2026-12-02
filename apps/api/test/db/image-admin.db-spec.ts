import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { SessionService } from '../../src/auth/session.service.js';
import { configureApp } from '../../src/configure-app.js';
import {
  jpegBytes,
  jpegSegment,
  pngBytes,
  pngChunk,
} from '../../src/images/image-fixtures.js';
import {
  FilesystemImageStore,
  IMAGE_SCANNER,
  IMAGE_STORE,
  ImagesUnavailableError,
  type ImageScanner,
  type ImageStore,
  type ScanVerdict,
} from '../../src/images/image-store.js';
import { MAX_IMAGE_BYTES } from '../../src/images/image-validator.js';
import { RATE_LIMIT_STORE } from '../../src/ratelimit/rate-limits.js';
import { MemoryRateLimitStore } from '../support/memory-rate-limit.js';

const ORIGIN = 'https://admin.store.test';
const STAFF = '__Host-store_staff';
const UUID = '00000000-0000-4000-8000-000000000000';

type Json = {
  id: string;
  position: number;
  scanStatus: string;
  items: { id: string; position: number; scanStatus: string }[];
  error: string;
  reason: string;
};

class SwitchStore implements ImageStore {
  fail = false;
  constructor(private readonly inner: FilesystemImageStore) {}
  put(key: string, bytes: Buffer): Promise<void> {
    return this.fail
      ? Promise.reject(new ImagesUnavailableError())
      : this.inner.put(key, bytes);
  }
  get(key: string): Promise<Buffer | null> {
    return this.inner.get(key);
  }
}

class SwitchScanner implements ImageScanner {
  verdict: ScanVerdict = 'CLEAN';
  scan(): Promise<ScanVerdict> {
    return Promise.resolve(this.verdict);
  }
}

describe('staff product images (db)', () => {
  let app: INestApplication<App>;
  let db: pg.Client;
  let sessions: SessionService;
  let dir = '';
  const store = { current: undefined as unknown as SwitchStore };
  const scanner = new SwitchScanner();
  const t = randomBytes(3).toString('hex');
  const cookie: Record<string, string> = {};
  const staff: string[] = [];
  const roles: string[] = [];
  const previousOrigins = process.env.ALLOWED_ORIGINS;
  let admin = '';
  let category = '';
  const products: string[] = [];
  const variants: string[] = [];

  const one = async (sql: string, params: unknown[] = []) =>
    (await db.query<{ id: string }>(sql, params)).rows[0].id;
  const user = async () => {
    const made = await one(
      `INSERT INTO app.users (kind, locale, updated_at) VALUES ('STAFF', 'en', now()) RETURNING id`,
    );
    staff.push(made);
    return made;
  };
  const withRole = async (family: string) => {
    const made = await user();
    const role = await one(
      `INSERT INTO app.roles (code, family) VALUES ($1, $2::app.role_family) RETURNING id`,
      [
        `${family.slice(0, 3).toLowerCase()}_${t}_${randomBytes(2).toString('hex')}`,
        family,
      ],
    );
    roles.push(role);
    await db.query(
      'INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ($1, $2, $3)',
      [made, role, admin],
    );
    await db.query(
      `INSERT INTO app.staff_credentials (user_id, password_hash, totp_ciphertext, totp_key_version) VALUES ($1, '$argon2id$v=19$fixture', $2, 1)`,
      [made, randomBytes(40)],
    );
    const issued = await sessions.create({
      userId: made,
      audience: 'STAFF',
      strength: 'PASSWORD_AND_TOTP',
      network: '127.0.0.1',
    });
    return `${STAFF}=${issued.token}`;
  };
  const product = async (label: string, categoryId = category) => {
    const made = await one(
      `INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, updated_at) VALUES ($1, $2, 'ar', 'en', '', '', now()) RETURNING id`,
      [categoryId, `img-${t}-${label}`],
    );
    products.push(made);
    return { id: made, slug: `img-${t}-${label}` };
  };
  const upload = (
    productId: string,
    bytes: Buffer | string,
    who = 'owner',
    extra: object = {},
  ) =>
    request(app.getHttpServer())
      .post(`/staff/catalog/products/${productId}/images`)
      .set('Cookie', cookie[who])
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json')
      .send({
        data: typeof bytes === 'string' ? bytes : bytes.toString('base64'),
        ...extra,
      });
  const staffGet = (path: string, who = 'owner') =>
    request(app.getHttpServer())
      .get(`/staff/catalog${path}`)
      .set('Cookie', cookie[who]);
  const keyOf = async (imageId: string) =>
    (
      await db.query<{ object_key: string }>(
        'SELECT object_key FROM app.product_images WHERE id = $1',
        [imageId],
      )
    ).rows[0].object_key;
  const audit = async (entity: string) =>
    (
      await db.query<{ action: string }>(
        'SELECT action FROM app.audit_logs WHERE entity_id = $1 ORDER BY occurred_at',
        [entity],
      )
    ).rows.map((r) => r.action);

  beforeAll(async () => {
    process.env.ALLOWED_ORIGINS = ORIGIN;
    dir = await mkdtemp(join(tmpdir(), 'store-images-'));
    store.current = new SwitchStore(new FilesystemImageStore(dir));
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
      .overrideProvider(IMAGE_STORE)
      .useValue(store.current)
      .overrideProvider(IMAGE_SCANNER)
      .useValue(scanner)
      .compile();
    const nest = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureApp(nest);
    await nest.init();
    app = nest as unknown as INestApplication<App>;
    sessions = moduleRef.get(SessionService);
    admin = await user();
    cookie.owner = await withRole('STORE_OWNER');
    cookie.finance = await withRole('FINANCE');
    cookie.keeper = await withRole('WAREHOUSE_OPERATIONS');
    category = await one(
      `INSERT INTO app.categories (slug, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
      [`img-${t}`],
    );
  });

  afterAll(async () => {
    process.env.ALLOWED_ORIGINS = previousOrigins;
    await db.query(
      'DELETE FROM app.product_images WHERE product_id = ANY($1)',
      [products],
    );
    await db.query('DELETE FROM app.product_variants WHERE id = ANY($1)', [
      variants,
    ]);
    await db.query('DELETE FROM app.products WHERE id = ANY($1)', [products]);
    await db.query('DELETE FROM app.categories WHERE slug LIKE $1', [
      `img-${t}%`,
    ]);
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
    await rm(dir, { recursive: true, force: true });
  });

  it('refuses sessions and roles without catalog authority', async () => {
    const routes: ['get' | 'post' | 'patch', string][] = [
      ['get', `/products/${UUID}/images`],
      ['post', `/products/${UUID}/images`],
      ['patch', `/images/${UUID}`],
      ['post', `/images/${UUID}/reject`],
    ];
    for (const [method, path] of routes) {
      const bare = request(app.getHttpServer())[method](
        `/staff/catalog${path}`,
      );
      if (method !== 'get') {
        bare
          .set('Origin', ORIGIN)
          .set('Content-Type', 'application/json')
          .send({});
      }
      expect((await bare).status).toBe(401);
      for (const who of ['finance', 'keeper']) {
        const req = request(app.getHttpServer())
          [method](`/staff/catalog${path}`)
          .set('Cookie', cookie[who]);
        if (method !== 'get') {
          req
            .set('Origin', ORIGIN)
            .set('Content-Type', 'application/json')
            .send({});
        }
        expect((await req).status).toBe(403);
      }
    }
    expect((await upload(UUID, pngBytes(32, 32))).status).toBe(404);
    await staffGet(`/products/${UUID}/images`).expect(404);
    await staffGet('/products/not-a-uuid/images').expect(404);
  });

  it('stores a cleaned PNG and serves it publicly once it is clean', async () => {
    const p = await product('png');
    const noisy = pngBytes(32, 24, [
      pngChunk('tEXt', Buffer.from('GPS\0secret-place')),
      pngChunk('eXIf', Buffer.from('exif-secret')),
    ]);
    const made = (await upload(p.id, noisy).expect(201)).body as Json;
    expect(made).toMatchObject({ position: 0, scanStatus: 'CLEAN' });
    expect(Object.keys(made)).not.toContain('objectKey');
    const key = await keyOf(made.id);
    expect(key).toMatch(new RegExp(`^products/${p.id}/[0-9a-f-]{36}\\.png$`));
    const onDisk = await readFile(join(dir, key));
    expect(onDisk.includes(Buffer.from('secret-place'))).toBe(false);
    expect(onDisk.includes(Buffer.from('exif-secret'))).toBe(false);
    const served = await request(app.getHttpServer())
      .get(`/catalog/products/${p.slug}/images/${made.id}`)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      });
    expect(served.status).toBe(200);
    expect(served.headers['content-type']).toBe('image/png');
    expect(served.headers['x-content-type-options']).toBe('nosniff');
    expect(served.headers['cache-control']).toBe('public, max-age=86400');
    expect(Buffer.from(served.body as Buffer).equals(onDisk)).toBe(true);
    expect(await audit(made.id)).toEqual(['create']);
  });

  it('stores a cleaned JPEG', async () => {
    const p = await product('jpg');
    const made = (
      await upload(
        p.id,
        jpegBytes(40, 40, [jpegSegment(0xe1, Buffer.from('Exif\0\0lat=29.3'))]),
      ).expect(201)
    ).body as Json;
    const key = await keyOf(made.id);
    expect(key.endsWith('.jpg')).toBe(true);
    expect(
      (await readFile(join(dir, key))).includes(Buffer.from('lat=29.3')),
    ).toBe(false);
    const served = await request(app.getHttpServer()).get(
      `/catalog/products/${p.slug}/images/${made.id}`,
    );
    expect(served.status).toBe(200);
    expect(served.headers['content-type']).toBe('image/jpeg');
  });

  it('refuses unsafe and malformed uploads', async () => {
    const p = await product('bad');
    const good = pngBytes(32, 32);
    const cases: [string, Buffer | string, number, string?][] = [
      ['gif', Buffer.from('GIF89a' + 'x'.repeat(40)), 400, 'type'],
      [
        'svg',
        Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
        ),
        400,
        'type',
      ],
      ['php', Buffer.from('<?php system($_GET[1]); ?>'), 400, 'type'],
      ['pdf', Buffer.from('%PDF-1.7 ' + 'x'.repeat(40)), 400, 'type'],
      ['exe', Buffer.from('MZ' + 'x'.repeat(60)), 400, 'type'],
      ['truncated', good.subarray(0, good.length - 7), 400, 'truncated'],
      [
        'polyglot',
        Buffer.concat([good, Buffer.from('<script>alert(1)</script>')]),
        400,
        'trailing_data',
      ],
      ['tiny', pngBytes(8, 8), 400, 'dimensions'],
      ['wide', jpegBytes(5000, 40), 400, 'dimensions'],
    ];
    for (const [name, bytes, status, reason] of cases) {
      const res = await upload(p.id, bytes);
      expect({
        name,
        status: res.status,
        reason: (res.body as Json).reason,
      }).toEqual({ name, status, reason });
      expect((res.body as Json).error).toBe('invalid_image');
    }
    const text: [string, string][] = [
      ['empty', ''],
      ['spaces', 'AAAA AAAA'],
      ['bad characters', 'AA*A'],
      ['bad padding', 'AAA'],
      ['newline', `${good.toString('base64')}\n`],
    ];
    for (const [name, data] of text) {
      const res = await upload(p.id, data);
      expect({
        name,
        status: res.status,
        error: (res.body as Json).error,
      }).toEqual({ name, status: 400, error: 'invalid_request' });
    }
    expect(
      (await upload(p.id, Buffer.alloc(MAX_IMAGE_BYTES + 1, 7))).status,
    ).toBe(400);
    const capped = await upload(p.id, Buffer.alloc(5_300_000, 7));
    expect({
      status: capped.status,
      error: (capped.body as Json).error,
    }).toEqual({ status: 400, error: 'invalid_request' });
    const huge = await upload(p.id, Buffer.alloc(8 * 1024 * 1024, 1));
    expect(huge.status).toBe(413);
    const wrongField = await request(app.getHttpServer())
      .post(`/staff/catalog/products/${p.id}/images`)
      .set('Cookie', cookie.owner)
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json')
      .send({ data: good.toString('base64'), objectKey: 'products/x/y.png' });
    expect(wrongField.status).toBe(400);
    const raw = await request(app.getHttpServer())
      .post(`/staff/catalog/products/${p.id}/images`)
      .set('Cookie', cookie.owner)
      .set('Origin', ORIGIN)
      .set('Content-Type', 'image/png')
      .send(good);
    expect(raw.status).toBe(415);
    expect(
      (
        await db.query(
          'SELECT 1 FROM app.product_images WHERE product_id = $1',
          [p.id],
        )
      ).rows,
    ).toHaveLength(0);
  });

  it('keeps the big body limit to the upload route only', async () => {
    const p = await product('limit');
    const res = await request(app.getHttpServer())
      .patch(`/staff/catalog/products/${p.id}`)
      .set('Cookie', cookie.owner)
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json')
      .send({
        expectedUpdatedAt: new Date().toISOString(),
        nameEn: 'x'.repeat(20_000),
      });
    expect(res.status).toBe(413);
  });

  it('keeps the big body limit off other POST routes', async () => {
    const res = await request(app.getHttpServer())
      .post('/staff/catalog/categories')
      .set('Cookie', cookie.owner)
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json')
      .send({ slug: `img-${t}-big`, nameAr: 'a', nameEn: 'x'.repeat(20_000) });
    expect(res.status).toBe(413);
  });

  it('answers 404 for a stored row whose key is not a server key', async () => {
    const p = await product('badkey');
    await db.query(
      `INSERT INTO app.product_images (product_id, object_key, position, scan_status) VALUES ($1, '../../etc/passwd', 0, 'CLEAN')`,
      [p.id],
    );
    const { rows } = await db.query<{ id: string }>(
      'SELECT id FROM app.product_images WHERE product_id = $1',
      [p.id],
    );
    await request(app.getHttpServer())
      .get(`/catalog/products/${p.slug}/images/${rows[0].id}`)
      .expect(404);
  });

  it('assigns positions, links a variant and refuses another product variant', async () => {
    const p = await product('pos');
    const q = await product('other');
    const v = await one(
      `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, updated_at) VALUES ($1, $2, 'HYBRID', now()) RETURNING id`,
      [p.id, `IMG-${t.toUpperCase()}-A`],
    );
    variants.push(v);
    const foreign = await one(
      `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, updated_at) VALUES ($1, $2, 'HYBRID', now()) RETURNING id`,
      [q.id, `IMG-${t.toUpperCase()}-B`],
    );
    variants.push(foreign);
    const a = (await upload(p.id, pngBytes(32, 32)).expect(201)).body as Json;
    const b = (
      await upload(p.id, jpegBytes(32, 32), 'owner', { variantId: v }).expect(
        201,
      )
    ).body as Json;
    expect([a.position, b.position]).toEqual([0, 1]);
    expect(
      (
        await upload(p.id, pngBytes(32, 32), 'owner', {
          variantId: foreign,
        }).expect(409)
      ).body.reason,
    ).toBe('variant_mismatch');
    expect(
      (
        await upload(p.id, pngBytes(32, 32), 'owner', {
          variantId: UUID,
        }).expect(409)
      ).body.reason,
    ).toBe('variant_mismatch');
    expect(
      (await upload(p.id, pngBytes(32, 32), 'owner', { variantId: 'x' }))
        .status,
    ).toBe(400);
    const moved = (
      await request(app.getHttpServer())
        .patch(`/staff/catalog/images/${b.id}`)
        .set('Cookie', cookie.owner)
        .set('Origin', ORIGIN)
        .set('Content-Type', 'application/json')
        .send({ position: 5 })
        .expect(200)
    ).body as Json;
    expect(moved.position).toBe(5);
    for (const body of [
      {},
      { position: -1 },
      { position: 100 },
      { position: 1.5 },
      { position: '1' },
      { position: 1, x: 1 },
    ]) {
      expect(
        (
          await request(app.getHttpServer())
            .patch(`/staff/catalog/images/${b.id}`)
            .set('Cookie', cookie.owner)
            .set('Origin', ORIGIN)
            .set('Content-Type', 'application/json')
            .send(body)
        ).status,
      ).toBe(400);
    }
    await request(app.getHttpServer())
      .patch(`/staff/catalog/images/${UUID}`)
      .set('Cookie', cookie.owner)
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json')
      .send({ position: 1 })
      .expect(404);
    const listed = (await staffGet(`/products/${p.id}/images`).expect(200))
      .body as Json;
    expect(listed.items.map((i) => [i.id, i.position])).toEqual([
      [a.id, 0],
      [b.id, 5],
    ]);
    expect(await audit(b.id)).toEqual(['create', 'move']);
  });

  it('keeps a rejected or unscanned image away from the public', async () => {
    const p = await product('rej');
    const ok = (await upload(p.id, pngBytes(32, 32)).expect(201)).body as Json;
    const publicUrl = (image: string) =>
      `/catalog/products/${p.slug}/images/${image}`;
    await request(app.getHttpServer()).get(publicUrl(ok.id)).expect(200);
    const rejected = (
      await request(app.getHttpServer())
        .post(`/staff/catalog/images/${ok.id}/reject`)
        .set('Cookie', cookie.owner)
        .set('Origin', ORIGIN)
        .set('Content-Type', 'application/json')
        .send({})
        .expect(200)
    ).body as Json;
    expect(rejected.scanStatus).toBe('REJECTED');
    await request(app.getHttpServer()).get(publicUrl(ok.id)).expect(404);
    scanner.verdict = 'REJECTED';
    const flagged = (await upload(p.id, pngBytes(32, 32)).expect(201))
      .body as Json;
    scanner.verdict = 'CLEAN';
    expect(flagged.scanStatus).toBe('REJECTED');
    await request(app.getHttpServer()).get(publicUrl(flagged.id)).expect(404);
    await db.query(
      "UPDATE app.product_images SET scan_status = 'PENDING' WHERE id = $1",
      [flagged.id],
    );
    await request(app.getHttpServer()).get(publicUrl(flagged.id)).expect(404);
    await request(app.getHttpServer())
      .post(`/staff/catalog/images/${UUID}/reject`)
      .set('Cookie', cookie.owner)
      .set('Origin', ORIGIN)
      .set('Content-Type', 'application/json')
      .send({})
      .expect(404);
  });

  it('serves only images that belong to a live product', async () => {
    const p = await product('live');
    const other = await product('live2');
    const made = (await upload(p.id, pngBytes(32, 32)).expect(201))
      .body as Json;
    const url = `/catalog/products/${p.slug}/images/${made.id}`;
    await request(app.getHttpServer()).get(url).expect(200);
    await request(app.getHttpServer())
      .get(`/catalog/products/${other.slug}/images/${made.id}`)
      .expect(404);
    for (const bad of [
      `/catalog/products/${p.slug}/images/not-a-uuid`,
      `/catalog/products/Bad_Slug/images/${made.id}`,
      `/catalog/products/${p.slug}/images/${UUID}`,
      `/catalog/products/nope-${t}/images/${made.id}`,
    ]) {
      await request(app.getHttpServer()).get(bad).expect(404);
    }
    await db.query(
      "UPDATE app.products SET status = 'ARCHIVED' WHERE id = $1",
      [p.id],
    );
    await request(app.getHttpServer()).get(url).expect(404);
    await db.query("UPDATE app.products SET status = 'ACTIVE' WHERE id = $1", [
      p.id,
    ]);
    await request(app.getHttpServer()).get(url).expect(200);
    await db.query(
      "UPDATE app.categories SET status = 'ARCHIVED' WHERE id = $1",
      [category],
    );
    await request(app.getHttpServer()).get(url).expect(404);
    await db.query(
      "UPDATE app.categories SET status = 'ACTIVE' WHERE id = $1",
      [category],
    );
    const key = await keyOf(made.id);
    await rm(join(dir, key));
    await request(app.getHttpServer()).get(url).expect(404);
  });

  it('answers 503 and stores no row when the store fails', async () => {
    const p = await product('down');
    store.current.fail = true;
    try {
      const res = await upload(p.id, pngBytes(32, 32));
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ error: 'images_unavailable' });
    } finally {
      store.current.fail = false;
    }
    expect(
      (
        await db.query(
          'SELECT 1 FROM app.product_images WHERE product_id = $1',
          [p.id],
        )
      ).rows,
    ).toHaveLength(0);
    await upload(p.id, pngBytes(32, 32)).expect(201);
  });

  it('allows ten images per product even under concurrent uploads', async () => {
    const p = await product('many');
    const results = await Promise.all(
      Array.from({ length: 13 }, () => upload(p.id, pngBytes(32, 32))),
    );
    expect(results.every((r) => r.status === 201 || r.status === 409)).toBe(
      true,
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(10);
    expect(
      results
        .filter((r) => r.status === 409)
        .every((r) => (r.body as Json).reason === 'image_limit'),
    ).toBe(true);
    const positions = (
      await db.query<{ position: number }>(
        'SELECT position FROM app.product_images WHERE product_id = $1 ORDER BY position',
        [p.id],
      )
    ).rows.map((r) => r.position);
    expect(positions).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
});
