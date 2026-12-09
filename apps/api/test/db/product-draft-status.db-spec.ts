import { World } from './stage7-world.js';

const CHECK = '23514';

describe('product draft status (db)', () => {
  const w = new World();
  let category = '';

  beforeAll(async () => {
    await w.start();
    category = await w.one(
      `INSERT INTO app.categories (slug, name_ar, name_en, updated_at) VALUES ($1, 'ar', 'en', now()) RETURNING id`,
      [`dr-c-${w.t}`],
    );
  });
  afterAll(async () => {
    await w.stop();
  });

  let counter = 0;
  const product = (status?: string) => {
    counter += 1;
    return w.one(
      `INSERT INTO app.products (category_id, slug, name_ar, name_en, description_ar, description_en, status, updated_at)
       VALUES ($1, $2, 'ar', 'en', '', '', COALESCE($3, 'ACTIVE')::app.catalog_status, now()) RETURNING id`,
      [category, `dr-p-${w.t}-${String(counter)}`, status ?? null],
    );
  };
  const move = (id: string, status: string) =>
    w.db.query(
      `UPDATE app.products SET status = $2::app.catalog_status WHERE id = $1`,
      [id, status],
    );
  const refused = async (work: () => Promise<unknown>) => {
    await w.db.query('SAVEPOINT s');
    try {
      await work();
    } catch (error) {
      await w.db.query('ROLLBACK TO SAVEPOINT s');
      return (error as { code?: string }).code;
    }
    await w.db.query('RELEASE SAVEPOINT s');
    return 'accepted';
  };
  const undone = async (work: () => Promise<void>) => {
    await w.db.query('SAVEPOINT u');
    try {
      await work();
    } finally {
      await w.db.query('ROLLBACK TO SAVEPOINT u');
    }
  };
  const inTx = async (work: () => Promise<void>) => {
    await w.db.query('BEGIN');
    try {
      await work();
    } finally {
      await w.db.query('ROLLBACK');
    }
  };

  it('stores a draft product and keeps ACTIVE as the column default', () =>
    inTx(async () => {
      const draft = await product('DRAFT');
      const plain = await product();
      const rows = await w.db.query<{ id: string; status: string }>(
        'SELECT id, status FROM app.products WHERE id = ANY($1)',
        [[draft, plain]],
      );
      const by = new Map(rows.rows.map((r) => [r.id, r.status]));
      expect(by.get(draft)).toBe('DRAFT');
      expect(by.get(plain)).toBe('ACTIVE');
    }));

  it('allows publishing, archiving a draft and restoring an archived product', () =>
    inTx(async () => {
      const publish = await product('DRAFT');
      await move(publish, 'ACTIVE');
      const drop = await product('DRAFT');
      await move(drop, 'ARCHIVED');
      await move(drop, 'ACTIVE');
      await w.db.query(`UPDATE app.products SET name_en = 'x' WHERE id = $1`, [
        await product('DRAFT'),
      ]);
      const rows = await w.db.query<{ id: string; status: string }>(
        'SELECT id, status FROM app.products WHERE id = ANY($1)',
        [[publish, drop]],
      );
      expect(rows.rows.every((r) => r.status === 'ACTIVE')).toBe(true);
    }));

  it('refuses to return a published or archived product to draft', () =>
    inTx(async () => {
      const active = await product();
      const archived = await product('ARCHIVED');
      expect(await refused(() => move(active, 'DRAFT'))).toBe(CHECK);
      expect(await refused(() => move(archived, 'DRAFT'))).toBe(CHECK);
      const rows = await w.db.query<{ id: string; status: string }>(
        'SELECT id, status FROM app.products WHERE id = ANY($1)',
        [[active, archived]],
      );
      const by = new Map(rows.rows.map((r) => [r.id, r.status]));
      expect(by.get(active)).toBe('ACTIVE');
      expect(by.get(archived)).toBe('ARCHIVED');
    }));

  it('refuses a draft category and a draft item', () =>
    inTx(async () => {
      expect(
        await refused(() =>
          w.db.query(
            `INSERT INTO app.categories (slug, name_ar, name_en, status, updated_at) VALUES ($1, 'ar', 'en', 'DRAFT', now())`,
            [`dr-bad-${w.t}`],
          ),
        ),
      ).toBe(CHECK);
      const parent = await product('DRAFT');
      expect(
        await refused(() =>
          w.db.query(
            `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, status, updated_at)
           VALUES ($1, $2, 'WAREHOUSE', 'DRAFT', now())`,
            [parent, `DR-${w.t.toUpperCase()}`],
          ),
        ),
      ).toBe(CHECK);
      expect(
        await refused(() =>
          w.db.query(
            `UPDATE app.categories SET status = 'DRAFT' WHERE id = $1`,
            [category],
          ),
        ),
      ).toBe(CHECK);
    }));

  it('negative controls: the rules are the trigger and the two checks', () =>
    inTx(async () => {
      const active = await product();
      await undone(async () => {
        await w.db.query(
          'ALTER TABLE app.products DISABLE TRIGGER products_no_return_to_draft',
        );
        expect(await refused(() => move(active, 'DRAFT'))).toBe('accepted');
      });
      await undone(async () => {
        await w.db.query(
          'ALTER TABLE app.categories DROP CONSTRAINT categories_no_draft_check',
        );
        expect(
          await refused(() =>
            w.db.query(
              `UPDATE app.categories SET status = 'DRAFT' WHERE id = $1`,
              [category],
            ),
          ),
        ).toBe('accepted');
      });
      await undone(async () => {
        await w.db.query(
          'ALTER TABLE app.product_variants DROP CONSTRAINT product_variants_no_draft_check',
        );
        const parent = await product('DRAFT');
        expect(
          await refused(() =>
            w.db.query(
              `INSERT INTO app.product_variants (product_id, sku, fulfillment_mode, status, updated_at)
             VALUES ($1, $2, 'WAREHOUSE', 'DRAFT', now())`,
              [parent, `DN-${w.t.toUpperCase()}`],
            ),
          ),
        ).toBe('accepted');
      });
      expect(
        (
          await w.db.query<{ status: string }>(
            'SELECT status FROM app.products WHERE id = $1',
            [active],
          )
        ).rows[0]?.status,
      ).toBe('ACTIVE');
    }));
});
