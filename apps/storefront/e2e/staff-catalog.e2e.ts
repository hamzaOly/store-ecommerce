import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const TOKEN = process.env.E2E_STAFF_TOKEN ?? '';
const STAFF = `${process.env.E2E_STAFF_URL ?? 'http://localhost:5174'}/staff.html`;

async function signIn(page: Page, locale = 'en') {
  await page.addInitScript((value) => {
    window.localStorage.setItem('store.staff.locale', value);
  }, locale);
  await page.goto(STAFF);
  await page.evaluate((value) => {
    document.cookie = `__Host-store_staff=${value}; Path=/; Secure; SameSite=Strict`;
  }, TOKEN);
  await page.reload();
  await expect(
    page.getByRole('heading', {
      name: locale === 'ar' ? 'المنتجات' : 'Products',
    }),
  ).toBeVisible();
}

test('a staff save shows on the storefront with no refresh or build', async ({
  browser,
  request,
}) => {
  test.skip(TOKEN === '', 'needs a synthetic staff session (db:seed-e2e)');
  const staff = await (await browser.newContext()).newPage();
  const shop = await (await browser.newContext()).newPage();
  await signIn(staff);
  await staff.evaluate(() => {
    (window as unknown as { marker: string }).marker = 'same-page';
  });

  const id = Math.random().toString(36).slice(2, 8);
  const first = `Live ${id} one`;
  const slug = `live-${id}-one`;
  const second = `Live ${id} two`;

  await staff.getByRole('button', { name: 'New product' }).click();
  await staff.getByLabel('Category').selectOption({ index: 1 });
  await staff.getByLabel('Name (English)').fill(first);
  await staff.getByLabel('Name (Arabic)').fill(first);
  await staff.getByLabel('Quantity in stock').fill('0');
  await staff.getByLabel('Price (KWD)').fill('1.250');
  await staff.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(staff.getByRole('heading', { name: first })).toBeVisible();
  await expect(staff.getByText(/^[A-Z0-9]{2,3}-\d{4}$/)).toBeVisible();
  await expect(staff.getByText(/Price: .*1\.250/)).toBeVisible();
  await staff.getByRole('button', { name: 'Publish' }).click();
  await expect(staff.getByText(/^Published\./)).toBeVisible();

  await shop.goto(`/p/${slug}`);
  await expect(shop.getByText(first).first()).toBeVisible();
  const api = await request.get(`/api/catalog/products/${slug}`);
  expect(
    ((await api.json()) as { variants: { priceFils: number }[] }).variants[0]
      ?.priceFils,
  ).toBe(1250);

  await staff.getByLabel('Name (Arabic)').fill(second);
  await staff.getByLabel('Name (English)').fill(second);
  await staff.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(staff.getByRole('heading', { name: second })).toBeVisible();
  await staff.getByLabel('New price (KWD)').fill('2.500');
  await staff.getByRole('button', { name: 'Save price' }).click();
  await expect(staff.getByText(/Price: KWD\s2\.500/)).toBeVisible();

  await shop.goto(`/p/${slug}`);
  await expect(shop.getByText(second).first()).toBeVisible();
  await expect(shop.getByText(first)).toHaveCount(0);
  const changed = await request.get(`/api/catalog/products/${slug}`);
  expect(
    ((await changed.json()) as { variants: { priceFils: number }[] })
      .variants[0]?.priceFils,
  ).toBe(2500);

  await staff.getByRole('button', { name: 'Delete product' }).click();
  await staff.getByRole('button', { name: 'Confirm delete' }).click();
  await expect(staff.getByText(/archived instead/)).toBeVisible();
  const gone = await request.get(`/api/catalog/products/${slug}`);
  expect(gone.status()).toBe(404);
  expect(
    await staff.evaluate(
      () => (window as unknown as { marker: string }).marker,
    ),
  ).toBe('same-page');
});

test('an unused product is removed for good', async ({ browser, request }) => {
  test.skip(TOKEN === '', 'needs a synthetic staff session (db:seed-e2e)');
  const staff = await (await browser.newContext()).newPage();
  await signIn(staff);
  const slug = `e2e-gone-${Math.random().toString(36).slice(2, 8)}`;
  await staff.evaluate(async (target) => {
    const headers = { 'Content-Type': 'application/json' };
    const categories = (await (
      await fetch('/api/staff/catalog/categories')
    ).json()) as { items: { id: string }[] };
    await fetch('/api/staff/catalog/products', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        categoryId: categories.items[0]?.id,
        slug: target,
        nameAr: 'Gone soon',
        nameEn: 'Gone soon',
      }),
    });
  }, slug);
  await staff.getByRole('textbox', { name: 'Search' }).fill(slug);
  await staff.getByRole('button', { name: 'Search' }).click();
  await staff.getByRole('button', { name: 'Open Gone soon' }).click();
  await expect(staff.getByRole('heading', { name: 'Gone soon' })).toBeVisible();
  await staff.getByRole('button', { name: 'Delete product' }).click();
  await staff.getByRole('button', { name: 'Confirm delete' }).click();
  await expect(staff.getByRole('heading', { name: 'Products' })).toBeVisible();
  await staff.getByRole('textbox', { name: 'Search' }).fill(slug);
  await staff.getByRole('button', { name: 'Search' }).click();
  await expect(staff.getByText('No products.')).toBeVisible();
  expect((await request.get(`/api/catalog/products/${slug}`)).status()).toBe(
    404,
  );
});

test('a visitor without a staff session sees only the sign in form', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('store.staff.locale', 'en');
  });
  await page.goto(STAFF);
  await expect(
    page.getByRole('heading', { name: 'Staff sign in' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'New product' })).toHaveCount(
    0,
  );
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(result.violations.map((v) => v.id)).toEqual([]);
});
