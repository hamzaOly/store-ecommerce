import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const TOKEN = process.env.E2E_CUSTOMER_TOKEN ?? '';

async function clean(page: Page, name: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  if (process.env.E2E_SHOTS !== undefined) {
    await page.screenshot({
      path: `${process.env.E2E_SHOTS}/world-${name}-${test.info().project.name}.png`,
      fullPage: true,
    });
  }
}

test('a customer abroad buys in dollars and reaches PayPal', async ({
  page,
  context,
}) => {
  test.skip(TOKEN === '', 'needs a synthetic customer session (db:seed-e2e)');
  await context.route('**/api/orders/*/paypal', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { enabled: true, status: null } })
      : route.fulfill({
          json: { approveUrl: 'https://www.sandbox.paypal.com/checkoutnow' },
        }),
  );
  await context.route('https://www.sandbox.paypal.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: 'sandbox' }),
  );
  await page.goto('/');
  await page.evaluate((value) => {
    document.cookie = `__Host-store_session=${value}; Path=/; Secure; SameSite=Lax`;
  }, TOKEN);
  await page.goto('/');
  await page.getByRole('combobox', { name: 'العملة' }).selectOption('USD');
  await expect(page.getByTestId('price').first()).toContainText('$');
  await clean(page, 'home');
  await page.goto('/p/demo-arabic-coffee');
  await expect(page.getByTestId('price')).toContainText('$');
  await page.getByRole('button', { name: 'أضف إلى السلة' }).click();
  await expect(page.getByText('أُضيفت إلى السلة.')).toBeVisible();
  await page.goto('/checkout');
  await page.getByText('توصيل', { exact: true }).click();
  await page.getByLabel('البلد').selectOption('BR');
  await page.getByLabel('المدينة').fill('Recife');
  await page.getByLabel('الشارع ورقم المنزل').fill('Rua 1, 20');
  await expect(
    page.getByRole('region', { name: 'الشحن الدولي' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'مراجعة الطلب' }).click();
  await clean(page, 'checkout');
  await page.getByRole('button', { name: 'تأكيد الطلب' }).click();
  const pay = page.getByRole('button', { name: /عبر PayPal/ });
  await expect(pay).toBeVisible();
  await expect(page.getByTestId('message-text')).toContainText('البرازيل');
  await clean(page, 'order');
  await pay.click();
  await expect(page).toHaveURL(/^https:\/\/www\.sandbox\.paypal\.com\//);
});
