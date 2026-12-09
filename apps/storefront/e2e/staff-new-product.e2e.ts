import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { deflateSync, crc32 } from 'node:zlib';

const STAFF = `${process.env.E2E_STAFF_URL ?? 'http://localhost:5174'}/staff.html`;
const OWNER = process.env.E2E_STAFF_TOKEN ?? '';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc32(body));
  return Buffer.concat([size, body, sum]);
}

function png(): Buffer {
  const side = 32;
  const head = Buffer.alloc(13);
  head.writeUInt32BE(side, 0);
  head.writeUInt32BE(side, 4);
  head[8] = 8;
  head[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(side * 3, 120)]);
  const raw = Buffer.concat(Array.from({ length: side }, () => row));
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function noViolations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(result.violations.map((v) => v.id)).toEqual([]);
}

test('one save creates the product with its first item, price and photo', async ({
  browser,
  request,
}) => {
  test.skip(OWNER === '', 'needs a synthetic staff session (db:seed-e2e)');
  const context = await browser.newContext();
  await context.addInitScript(() => {
    window.localStorage.setItem('store.staff.locale', 'en');
  });
  const page = await context.newPage();
  await page.goto(STAFF);
  await page.evaluate((value) => {
    document.cookie = `__Host-store_staff=${value}; Path=/; Secure; SameSite=Strict`;
  }, OWNER);
  await page.reload();
  const id = Math.random().toString(36).slice(2, 8);
  const slug = `whole-${id}`;

  await page.getByRole('button', { name: 'New product' }).click();
  await page.getByLabel('Category').selectOption({ index: 1 });
  await page.getByLabel('Name (English)').fill(`Whole ${id}`);
  await page.getByLabel('Name (Arabic)').fill(`Whole ${id}`);
  await page.getByLabel('Quantity in stock').fill('0');
  await page.getByLabel('Price (KWD)').fill('4.500');
  await page.getByLabel(/Photo \(PNG/).setInputFiles({
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: png(),
  });
  const preview = page.getByRole('img', { name: 'Photo preview' });
  await expect(preview).toBeVisible();
  const box = await preview.locator('xpath=..').boundingBox();
  expect(Math.abs((box?.width ?? 0) - (box?.height ?? 1))).toBeLessThan(2);
  await noViolations(page);
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(wide).toBe(false);

  expect((await request.get(`/api/catalog/products/${slug}`)).status()).toBe(
    404,
  );
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: `Whole ${id}` }),
  ).toBeVisible();
  await expect(page.getByText(/Photo 1:/)).toBeVisible();
  await expect(page.getByText('Status: Draft')).toBeVisible();
  expect((await request.get(`/api/catalog/products/${slug}`)).status()).toBe(
    404,
  );
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(
    page.getByText('Published. The product is now in the store.'),
  ).toBeVisible();
  const shop = await request.get(`/api/catalog/products/${slug}`);
  expect(shop.status()).toBe(200);
  expect(
    ((await shop.json()) as { variants: { priceFils: number }[] }).variants[0]
      ?.priceFils,
  ).toBe(4500);
  await noViolations(page);
  await page.evaluate(async (target) => {
    const list = (await (
      await fetch(`/api/staff/catalog/products?q=${target}`)
    ).json()) as { items: { id: string }[] };
    await fetch(`/api/staff/catalog/products/${list.items[0]?.id}/archive`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
  }, `Whole ${id}`);
  expect((await request.get(`/api/catalog/products/${slug}`)).status()).toBe(
    404,
  );
});
