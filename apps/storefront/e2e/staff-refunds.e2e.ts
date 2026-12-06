import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const TOKEN = process.env.E2E_STAFF_TOKEN ?? '';
const STAFF = `${process.env.E2E_STAFF_URL ?? 'http://localhost:5174'}/staff.html`;
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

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

test('the audit screen shows the log, the events and a working export', async ({
  browser,
}) => {
  test.skip(TOKEN === '', 'needs a synthetic staff session (db:seed-e2e)');
  const page = await (await browser.newContext()).newPage();
  await signIn(page);
  await page.getByRole('button', { name: 'Audit' }).click();
  await expect(
    page.getByRole('heading', { name: 'Audit', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Security events' }),
  ).toBeVisible();
  await expect(
    page.getByRole('columnheader', { name: 'Action' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Next audit page' }),
  ).toBeVisible();
  const day = new Date().toISOString().slice(0, 10);
  const later = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel('From', { exact: true }).fill(day);
  await page.getByLabel('To', { exact: true }).fill(later);
  await page.getByLabel('To', { exact: true }).press('Enter');
  const link = page.getByRole('link', { name: 'Download audit (CSV)' });
  await expect(link).toHaveAttribute(
    'href',
    /\/api\/staff\/audit-logs\.csv\?from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}/,
  );
  const csv = await page.request.get((await link.getAttribute('href')) ?? '');
  expect(csv.status()).toBe(200);
  expect(csv.headers()['content-type']).toContain('text/csv');
  expect((await csv.text()).split('\n')[0]).toBe(
    'id,occurred_at,actor_kind,actor_id,entity_type,entity_id,action,result,correlation_id,details',
  );
  const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(result.violations.map((v) => v.id)).toEqual([]);
});

for (const [locale, heading, dir] of [
  ['ar', 'المنتجات', 'rtl'],
  ['en', 'Products', 'ltr'],
] as const) {
  test(`the staff app works in ${locale} with the right direction and no axe violation`, async ({
    browser,
  }, info) => {
    test.skip(TOKEN === '', 'needs a synthetic staff session (db:seed-e2e)');
    const page = await (await browser.newContext()).newPage();
    await signIn(page, locale);
    await expect(page.locator('html')).toHaveAttribute('dir', dir);
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await expect(page.getByRole('heading', { name: heading })).toBeVisible();
    const shots = process.env.E2E_SHOTS ?? '';
    const tabs = locale === 'ar' ? 'الأقسام' : 'Sections';
    const nav = page.getByRole('navigation', { name: tabs });
    const count = await nav.getByRole('button').count();
    for (let i = 0; i < count; i += 1) {
      await nav.getByRole('button').nth(i).click();
      await page.waitForLoadState('networkidle');
      const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      expect(result.violations.map((v) => v.id)).toEqual([]);
      if (shots !== '') {
        await page.screenshot({
          path: `${shots}/${locale}-${info.project.name}-${String(i + 1)}.png`,
          fullPage: true,
        });
      }
    }
  });
}
