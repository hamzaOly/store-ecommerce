import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const TOKEN = process.env.E2E_STAFF_TOKEN ?? '';
const STAFF = `${process.env.E2E_STAFF_URL ?? 'http://localhost:5174'}/staff.html`;
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function signIn(page: Page) {
  await page.goto(STAFF);
  await page.evaluate((value) => {
    document.cookie = `__Host-store_staff=${value}; Path=/; Secure; SameSite=Strict`;
  }, TOKEN);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Products' })).toBeVisible();
}

test('the reports screen shows the profit table and the export link', async ({
  browser,
}) => {
  test.skip(TOKEN === '', 'needs a synthetic staff session (db:seed-e2e)');
  const page = await (await browser.newContext()).newPage();
  await signIn(page);
  await page.getByRole('button', { name: 'Reports' }).click();
  await expect(page.getByRole('heading', { name: 'Reports' })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Revenue and profit' }),
  ).toBeVisible();
  await expect(
    page.getByRole('columnheader', { name: 'Profit' }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Download postings (CSV)' }),
  ).toHaveAttribute('href', /\/api\/staff\/reports\/postings\.csv\?from=/);
  const csv = await page.request.get(
    (await page
      .getByRole('link', { name: 'Download postings (CSV)' })
      .getAttribute('href')) ?? '',
  );
  expect(csv.status()).toBe(200);
  expect(csv.headers()['content-type']).toContain('text/csv');
  const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(result.violations.map((v) => v.id)).toEqual([]);
});

test('the refunds screen lists refunds and the request form works', async ({
  browser,
}) => {
  test.skip(TOKEN === '', 'needs a synthetic staff session (db:seed-e2e)');
  const page = await (await browser.newContext()).newPage();
  await signIn(page);
  await page.getByRole('button', { name: 'Refunds' }).click();
  await expect(page.getByRole('heading', { name: 'Refunds' })).toBeVisible();
  await expect(
    page.getByRole('form', { name: 'Request a refund' }),
  ).toBeVisible();
  await page.getByLabel('Reason').selectOption('SUPPLIER_SHORTAGE');
  await expect(page.getByLabel('Amount (KWD)')).toHaveCount(0);
  await page.getByLabel('Reason').selectOption('PAYMENT_ERROR');
  await page.getByLabel('Order reference').fill('KW-ZZZZ-ZZZZ');
  await page.getByLabel('Amount (KWD)').fill('0.100');
  await page.getByRole('button', { name: 'Request refund' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(result.violations.map((v) => v.id)).toEqual([]);
});
