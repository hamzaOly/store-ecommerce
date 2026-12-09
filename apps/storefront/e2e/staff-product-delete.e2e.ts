import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  test,
  type Browser,
  type Page,
  type APIRequestContext,
} from '@playwright/test';

const STAFF = `${process.env.E2E_STAFF_URL ?? 'http://localhost:5174'}/staff.html`;
const OWNER = process.env.E2E_STAFF_TOKEN ?? '';
const FINANCE = process.env.E2E_FINANCE_TOKEN ?? '';
const SALES = process.env.E2E_SALES_TOKEN ?? '';
const CUSTOMER = process.env.E2E_CUSTOMER_TOKEN ?? '';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const ORIGIN = 'http://localhost:5173';
const ANY_ID = '00000000-0000-4000-8000-000000000000';

async function noViolations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(result.violations.map((v) => v.id)).toEqual([]);
}

async function staff(browser: Browser, token: string): Promise<Page> {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    window.localStorage.setItem('store.staff.locale', 'en');
  });
  const page = await context.newPage();
  await page.goto(STAFF);
  await page.evaluate((value) => {
    document.cookie = `__Host-store_staff=${value}; Path=/; Secure; SameSite=Strict`;
  }, token);
  await page.reload();
  await expect(
    page.getByRole('navigation', { name: 'Sections' }),
  ).toBeVisible();
  return page;
}

async function noSideScroll(page: Page) {
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(wide).toBe(false);
}

async function find(page: Page, text: string) {
  await page.getByRole('textbox', { name: 'Search' }).fill(text);
  await page.getByRole('button', { name: 'Search' }).click();
}

async function placeOrder(request: APIRequestContext, slug: string) {
  const headers = {
    Cookie: `__Host-store_session=${CUSTOMER}`,
    Origin: ORIGIN,
  };
  const product = await request.get(`/api/catalog/products/${slug}`);
  expect(product.status()).toBe(200);
  const body = (await product.json()) as {
    nameEn: string;
    variants: { id: string }[];
  };
  const variant = body.variants[0];
  expect(variant).toBeDefined();
  const put = await request.put(`/api/cart/items/${variant?.id}`, {
    headers,
    data: { quantity: 1 },
  });
  expect(put.status()).toBe(200);
  const checkout = await request.post('/api/checkout', {
    headers,
    data: {
      checkoutKey: Math.random().toString(16).slice(2).padEnd(24, '0'),
      consent: true,
      deliveryMethod: 'PICKUP',
    },
  });
  expect(checkout.status()).toBe(201);
  return body.nameEn;
}

test('the owner deletes a product from the list and restores it from the Deleted filter', async ({
  browser,
  request,
}, info) => {
  test.skip(OWNER === '', 'needs a synthetic staff session (db:seed-e2e)');
  const page = await staff(browser, OWNER);
  const id = Math.random().toString(36).slice(2, 8);
  const name = `Delete me ${id}`;
  const slug = `delete-me-${id}`;

  await page.getByRole('button', { name: 'New product' }).click();
  await page.getByLabel('Category').selectOption({ index: 1 });
  await page.getByLabel('Name (English)').fill(name);
  await page.getByLabel('Name (Arabic)').fill(name);
  await page.getByLabel('Quantity in stock').fill('0');
  await page.getByLabel('Price (KWD)').fill('1.250');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(page.getByText(/^[A-Z0-9]{2,3}-\d{4}$/)).toBeVisible();
  await expect(page.getByText(/Price: .*1\.250/)).toBeVisible();
  expect((await request.get(`/api/catalog/products/${slug}`)).status()).toBe(
    404,
  );
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText(/^Published\./)).toBeVisible();
  expect((await request.get(`/api/catalog/products/${slug}`)).status()).toBe(
    200,
  );

  await page.getByRole('button', { name: 'Back to products' }).click();
  await find(page, slug);
  const row = page.getByRole('row').filter({ hasText: slug });
  await expect(row.getByText('Active')).toBeVisible();
  await page.getByRole('button', { name: `Delete ${name}` }).click();
  await expect(
    page.getByText(`Are you sure? Delete "${name}" from the store`),
  ).toBeVisible();
  await noViolations(page);
  await noSideScroll(page);
  if (process.env.E2E_SHOTS !== undefined) {
    await page.screenshot({
      path: `${process.env.E2E_SHOTS}/product-delete-${info.project.name}.png`,
    });
  }

  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByText(/Are you sure/)).toHaveCount(0);
  expect((await request.get(`/api/catalog/products/${slug}`)).status()).toBe(
    200,
  );

  await page.getByRole('button', { name: `Delete ${name}` }).click();
  await page.getByRole('button', { name: 'Yes, continue' }).click();
  await expect(page.getByRole('status')).toContainText(
    `"${name}" was deleted. Choose Deleted in the status filter to restore it.`,
  );
  await expect(
    page.getByRole('button', { name: `Delete ${name}` }),
  ).toHaveCount(0);
  expect((await request.get(`/api/catalog/products/${slug}`)).status()).toBe(
    404,
  );
  const shop = await (await browser.newContext()).newPage();
  await shop.goto(`/p/${slug}`);
  await expect(shop.getByText(name)).toHaveCount(0);

  await page.getByLabel('Status').selectOption({ label: 'Deleted' });
  await page.getByRole('button', { name: 'Search' }).click();
  const gone = page.getByRole('row').filter({ hasText: slug });
  await expect(gone.getByText('Deleted')).toBeVisible();
  await expect(gone.getByRole('button', { name: /^Delete / })).toHaveCount(0);
  await noViolations(page);
  await noSideScroll(page);

  await gone.getByRole('button', { name: `Open ${name}` }).click();
  await page
    .locator('.row', { has: page.getByText(/^Status: /) })
    .getByRole('button', { name: 'Restore' })
    .click();
  await expect(page.getByText('Status: Active')).toBeVisible();
});

test('a product with an open order cannot be deleted and stays in the store', async ({
  browser,
  request,
}) => {
  test.skip(
    OWNER === '' || CUSTOMER === '',
    'needs synthetic staff and customer sessions (db:seed-e2e)',
  );
  const slug = 'demo-arabic-coffee';
  const name = await placeOrder(request, slug);
  const page = await staff(browser, OWNER);
  await find(page, slug);
  await page.getByRole('button', { name: `Delete ${name}` }).click();
  await page.getByRole('button', { name: 'Yes, continue' }).click();
  await expect(page.getByRole('alert')).toContainText(
    /open order|stock reservation/,
  );
  await expect(page.getByRole('alert')).toContainText('cannot be deleted');
  await noViolations(page);
  await expect(
    page.getByRole('button', { name: `Delete ${name}` }),
  ).toBeVisible();
  expect((await request.get(`/api/catalog/products/${slug}`)).status()).toBe(
    200,
  );
});

for (const [who, token] of [
  ['Finance', FINANCE],
  ['Sales', SALES],
] as const) {
  test(`${who} has no Delete button and the server refuses the call`, async ({
    browser,
  }) => {
    test.skip(token === '', `needs a synthetic ${who} session (db:seed-e2e)`);
    const page = await staff(browser, token);
    const nav = page.getByRole('navigation', { name: 'Sections' });
    await expect(nav.getByRole('button', { name: 'Catalog' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Delete / })).toHaveCount(0);
    const status = await page.evaluate(async (target) => {
      const res = await fetch(`/api/staff/catalog/products/${target}/archive`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      return res.status;
    }, ANY_ID);
    expect(status).toBe(403);
  });
}

test('a request without a staff session is refused with 401', async ({
  request,
}) => {
  const res = await request.post(
    `/api/staff/catalog/products/${ANY_ID}/archive`,
    { headers: { Origin: ORIGIN }, data: {} },
  );
  expect(res.status()).toBe(401);
});
