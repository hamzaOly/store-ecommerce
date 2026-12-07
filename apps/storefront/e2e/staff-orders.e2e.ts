import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from '@playwright/test';

const STAFF = `${process.env.E2E_STAFF_URL ?? 'http://localhost:5174'}/staff.html`;
const CUSTOMER = process.env.E2E_CUSTOMER_TOKEN ?? '';
const OWNER = process.env.E2E_STAFF_TOKEN ?? '';
const FINANCE = process.env.E2E_FINANCE_TOKEN ?? '';
const SALES = process.env.E2E_SALES_TOKEN ?? '';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function noViolations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(result.violations.map((v) => v.id)).toEqual([]);
}

async function staff(
  browser: Browser,
  token: string,
): Promise<{ page: Page; context: BrowserContext }> {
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
  return { page, context };
}

async function call(page: Page, method: string, path: string, body?: object) {
  return page.evaluate(
    async ([m, p, b]) => {
      const res = await fetch(`/api/staff${p}`, {
        method: m,
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: b === null ? undefined : JSON.stringify(b),
      });
      return res.status;
    },
    [method, path, body ?? null] as const,
  );
}

async function confirm(page: Page, action: string) {
  await page.getByRole('button', { name: action, exact: true }).click();
  const ask = page.getByRole('group', { name: `Are you sure? ${action}` });
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Yes, continue' }).click();
}

test('Finance confirms a payment and Sales takes the order to the customer', async ({
  browser,
}) => {
  test.skip(
    [CUSTOMER, OWNER, FINANCE, SALES].includes(''),
    'needs synthetic customer, owner, Finance and Sales sessions (db:seed-e2e)',
  );
  test.setTimeout(180_000);

  const owner = await staff(browser, OWNER);
  const wallet = `e2e-${Date.now().toString(36)}`;
  expect(
    await call(owner.page, 'POST', '/config/wallet-methods', {
      code: wallet,
      nameAr: 'محفظة تجريبية',
      nameEn: `Synthetic wallet ${wallet}`,
      active: true,
      payee: 'Synthetic payee',
    }),
  ).toBe(201);

  const shopper = await (await browser.newContext()).newPage();
  await shopper.goto('/');
  await shopper.evaluate((value) => {
    document.cookie = `__Host-store_session=${value}; Path=/; Secure; SameSite=Lax`;
  }, CUSTOMER);
  await shopper.goto('/p/demo-arabic-coffee');
  await shopper.getByRole('button', { name: 'أضف إلى السلة' }).click();
  await expect(shopper.getByText('أُضيفت إلى السلة.')).toBeVisible();
  await shopper.goto('/cart');
  await shopper.getByRole('button', { name: 'متابعة' }).click();
  await shopper.getByRole('button', { name: 'مراجعة الطلب' }).click();
  await shopper.getByRole('button', { name: 'تأكيد الطلب' }).click();
  await expect(shopper).toHaveURL(/\/orders\/KW-/);
  const reference =
    (await shopper.getByTestId('reference').textContent())?.trim() ?? '';
  expect(reference).toMatch(/^KW-/);

  const finance = await staff(browser, FINANCE);
  const fp = finance.page;
  await fp.getByRole('button', { name: 'Finance inbox' }).click();
  await fp.getByRole('button', { name: `Open ${reference}` }).click();
  await expect(fp.getByRole('heading', { name: reference })).toBeVisible();
  await expect(fp.getByRole('button', { name: 'Prepared' })).toHaveCount(0);
  await noViolations(fp);

  await fp.waitForTimeout(60_500 - (Date.now() % 60_000));
  const total = await fp.evaluate(() => {
    const at = new Date();
    const local = new Date(at.getTime() - at.getTimezoneOffset() * 60_000);
    return local.toISOString().slice(0, 16);
  });
  const form = fp.getByRole('form', { name: 'Confirm payment' });
  await form.getByLabel('Wallet').selectOption({
    label: `Synthetic wallet ${wallet}`,
  });
  await form.getByLabel('Amount received (KWD)').fill('1.250');
  await form.getByLabel('Transfer reference').fill(`TX-${wallet}`);
  await form.getByLabel('Credited at').fill(total);
  await form.getByLabel('Evidence image').setInputFiles({
    name: 'evidence.png',
    mimeType: 'image/png',
    buffer: await fp.screenshot({
      clip: { x: 0, y: 0, width: 64, height: 64 },
    }),
  });
  await form.getByRole('button', { name: 'Confirm payment' }).click();
  const verified = fp.waitForResponse((r) =>
    r.url().endsWith(`/finance/orders/${reference}/verifications`),
  );
  await fp
    .getByRole('group', { name: 'Are you sure? Confirm payment' })
    .getByRole('button', { name: 'Yes, continue' })
    .click();
  const answer = await verified;
  expect(answer.status(), await answer.text()).toBe(201);
  await expect(
    fp.getByText('Payment recorded. Status: Paid and verified'),
  ).toBeVisible();

  await finance.context.route('https://wa.me/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: 'ok' }),
  );
  await confirm(fp, 'Hand to Sales');
  const popup = finance.context.waitForEvent('page');
  await fp.getByRole('link', { name: 'Open WhatsApp to Sales' }).click();
  await (await popup).close();
  await expect(fp.getByText('Hand-off to Sales recorded.')).toBeVisible();
  expect(
    await call(fp, 'POST', `/sales/orders/${reference}/prepared`, {}),
  ).toBe(403);

  const sales = await staff(browser, SALES);
  const sp = sales.page;
  await expect(sp.getByRole('button', { name: 'Finance inbox' })).toHaveCount(
    0,
  );
  expect(await call(sp, 'GET', `/finance/orders/${reference}`)).toBe(403);
  await sp.getByRole('button', { name: 'Sales queue' }).click();
  await sp.getByRole('button', { name: `Open ${reference}` }).click();
  await expect(sp.getByRole('heading', { name: reference })).toBeVisible();
  await expect(sp.getByRole('form', { name: 'Confirm payment' })).toHaveCount(
    0,
  );
  await expect(
    sp.getByRole('button', { name: 'Out to customer' }),
  ).toBeDisabled();
  await expect(sp.getByRole('button', { name: 'Arrived' })).toHaveCount(0);
  await noViolations(sp);

  await confirm(sp, 'Prepared');
  await expect(
    sp.getByText('Recorded. Fulfilment: Ready for pickup'),
  ).toBeVisible();
  await expect(sp.getByRole('button', { name: 'Prepared' })).toBeDisabled();
  await confirm(sp, 'Out to customer');
  await expect(sp.getByText('Recorded. Fulfilment: Delivered')).toBeVisible();
  await expect(
    sp.getByRole('button', { name: 'Out to customer' }),
  ).toBeDisabled();
  expect(await call(sp, 'POST', `/sales/orders/${reference}/out`, {})).toBe(
    409,
  );
  await noViolations(sp);

  for (const c of [owner.context, finance.context, sales.context]) {
    await c.close();
  }
});
