import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function noViolations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(result.violations.map((v) => `${v.id} (${v.nodes.length})`)).toEqual(
    [],
  );
}

async function noSideScroll(page: Page) {
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

async function fallbackText(page: Page): Promise<string[]> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
  const { nodeIds } = await cdp.send('DOM.querySelectorAll', {
    nodeId: root.nodeId,
    selector: 'header a, h1, main p, [data-testid=price] span',
  });
  const missing: string[] = [];
  for (const nodeId of nodeIds) {
    const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
    const used = fonts.filter((f) => f.glyphCount > 0);
    if (used.length > 0 && !used.some((f) => f.isCustomFont)) {
      const { outerHTML } = await cdp.send('DOM.getOuterHTML', { nodeId });
      missing.push(outerHTML.slice(0, 60));
    }
  }
  await cdp.detach();
  return missing;
}

async function english(page: Page) {
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
}

test.beforeEach(async ({ context }) => {
  await context.clearCookies();
});

test('catalog in Arabic and English with search and pages', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(
    page.getByRole('heading', { level: 1, name: 'كل المنتجات' }),
  ).toBeVisible();
  await expect(page.getByText('30 منتج')).toBeVisible();
  await expect(page.locator('main [data-testid="products"] > li')).toHaveCount(
    24,
  );
  await noViolations(page);
  await noSideScroll(page);
  await page.getByRole('link', { name: 'التالي' }).click();
  await expect(page.getByText('صفحة 2 من 2')).toBeVisible();
  await expect(page.locator('main [data-testid="products"] > li')).toHaveCount(
    6,
  );
  await page.getByRole('searchbox', { name: 'ابحث عن منتج' }).fill('قهوه');
  await page.getByRole('button', { name: 'بحث', exact: true }).click();
  await expect(page.getByRole('link', { name: /قهوة عربية/ })).toBeVisible();
  await expect(page.getByText('1 منتج')).toBeVisible();
  await english(page);
  await expect(page.getByRole('link', { name: /Arabic coffee/ })).toBeVisible();
  await noViolations(page);
});

test('browse to cart with a secure cart cookie', async ({ page, context }) => {
  await page.goto('/p/demo-arabic-coffee');
  await expect(
    page.getByRole('heading', { level: 1, name: 'قهوة عربية' }),
  ).toBeVisible();
  await noViolations(page);
  await noSideScroll(page);
  await page.getByRole('button', { name: 'زيادة كمية قهوة عربية' }).click();
  await page.getByRole('button', { name: 'أضف إلى السلة' }).click();
  await expect(page.getByText('أُضيفت إلى السلة.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'السلة (2)' })).toBeVisible();
  const cookie = (await context.cookies()).find(
    (c) => c.name === '__Host-store_cart',
  );
  expect(cookie).toMatchObject({
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
  });
  await page.getByRole('radio', { name: '1kg' }).check();
  await expect(page.getByText('غير متوفر')).toBeVisible();
  await expect(page.getByRole('button', { name: 'أضف إلى السلة' })).toHaveCount(
    0,
  );
  await page.getByRole('link', { name: 'السلة (2)' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'سلة التسوق' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'زيادة كمية قهوة عربية' }).click();
  await expect(page.getByText('تم تحديث السلة.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'السلة (3)' })).toBeVisible();
  await noViolations(page);
  await noSideScroll(page);
  await page.reload();
  await expect(page.getByRole('link', { name: 'السلة (3)' })).toBeVisible();
  await page.getByRole('button', { name: 'متابعة' }).click();
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fcheckout$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'تسجيل الدخول' }),
  ).toBeVisible();
  await noViolations(page);
  await noSideScroll(page);
});

test('adds a product to the cart from its catalogue card', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('30 منتج')).toBeVisible();
  const add = page.getByRole('button', { name: 'أضف إلى السلة' }).first();
  await add.click();
  await expect(page.getByText('أُضيفت إلى السلة.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'السلة (1)' })).toBeVisible();
  await noViolations(page);
  await noSideScroll(page);
});

test('keyboard use in both directions', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('30 منتج')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('link', { name: 'انتقل إلى المحتوى' }),
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#main$/);
  const card = page.locator('main a[href^="/p/"]').first();
  await card.focus();
  await page.keyboard.press('Enter');
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toBeFocused();
  await page.getByRole('button', { name: 'أضف إلى السلة' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: 'السلة (1)' })).toBeVisible();
  await english(page);
  await page.goto('/');
  await expect(page.getByText('30 products')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('link', { name: 'Skip to content' }),
  ).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Orcase shop' })).toBeFocused();
});

test('checkout, not found and accessibility of other pages', async ({
  page,
}) => {
  await page.goto('/checkout');
  await expect(
    page.getByText('سجّل الدخول وتحقق من رقم هاتفك للمتابعة.'),
  ).toBeVisible();
  await noViolations(page);
  await page.goto('/nowhere');
  await expect(
    page.getByRole('heading', { level: 1, name: 'الصفحة غير موجودة' }),
  ).toBeVisible();
  await noViolations(page);
  await noSideScroll(page);
});

test.describe('performance', () => {
  test.describe.configure({ retries: 2 });
  test('performance budget on a throttled phone', async ({
    page,
    browserName,
  }, info) => {
    test.skip(info.project.name !== 'mobile' || browserName !== 'chromium');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 150,
      downloadThroughput: (1.6 * 1024 * 1024) / 8,
      uploadThroughput: (750 * 1024) / 8,
    });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.addInitScript(() => {
      const w = window as unknown as {
        __lcp: number;
        __shifts: { t: number; v: number }[];
        __inp: Map<number, number>;
      };
      w.__lcp = 0;
      w.__shifts = [];
      w.__inp = new Map();
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          w.__lcp = Math.max(w.__lcp, e.startTime);
        }
      }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as (PerformanceEntry & {
          value: number;
          hadRecentInput: boolean;
        })[]) {
          if (!e.hadRecentInput) {
            w.__shifts.push({ t: e.startTime, v: e.value });
          }
        }
      }).observe({ type: 'layout-shift', buffered: true });
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as (PerformanceEntry & {
          interactionId: number;
        })[]) {
          if (e.interactionId > 0) {
            w.__inp.set(
              e.interactionId,
              Math.max(w.__inp.get(e.interactionId) ?? 0, e.duration),
            );
          }
        }
      }).observe({
        type: 'event',
        buffered: true,
        durationThreshold: 16,
      } as PerformanceObserverInit);
    });
    await page.goto('/', { waitUntil: 'load' });
    await expect(page.getByText('30 منتج')).toBeVisible();
    await page.waitForTimeout(500);
    await page.getByRole('link', { name: 'التالي' }).click();
    await expect(page.getByText('صفحة 2 من 2')).toBeVisible();
    await page.getByRole('button', { name: 'English' }).click();
    await page.waitForTimeout(500);
    const m = await page.evaluate(() => {
      const w = window as unknown as {
        __lcp: number;
        __shifts: { t: number; v: number }[];
        __inp: Map<number, number>;
      };
      let cls = 0;
      let windowValue = 0;
      let start = -Infinity;
      let last = -Infinity;
      for (const s of w.__shifts) {
        if (s.t - last > 1000 || s.t - start > 5000) {
          windowValue = 0;
          start = s.t;
        }
        windowValue += s.v;
        last = s.t;
        cls = Math.max(cls, windowValue);
      }
      return {
        lcp: w.__lcp,
        cls,
        inp: Math.max(0, ...w.__inp.values()),
        interactions: w.__inp.size,
      };
    });
    console.log(
      `LCP ${m.lcp.toFixed(0)} ms, CLS ${m.cls.toFixed(3)}, INP ${m.inp.toFixed(0)} ms over ${m.interactions} interactions`,
    );
    expect(m.lcp).toBeGreaterThan(0);
    expect(m.interactions).toBeGreaterThanOrEqual(2);
    expect(m.lcp).toBeLessThan(2500);
    expect(m.cls).toBeLessThan(0.1);
    expect(m.inp).toBeLessThan(200);
  });
});

test('brand font renders on first visit and no sideways scroll at 360 px', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'mobile');
  for (const path of [
    '/',
    '/p/demo-arabic-coffee',
    '/cart',
    '/sign-in',
    '/checkout',
    '/nowhere',
  ]) {
    await page.goto(path);
    await page.waitForTimeout(800);
    expect({ path, fallback: await fallbackText(page) }).toEqual({
      path,
      fallback: [],
    });
    await noSideScroll(page);
  }
});

const TOKEN = process.env.E2E_CUSTOMER_TOKEN ?? '';

test('a signed-in customer confirms an order and gets the ready WhatsApp message', async ({
  page,
  context,
}) => {
  test.skip(TOKEN === '', 'needs a synthetic customer session (db:seed-e2e)');
  await page.goto('/');
  await page.evaluate((value) => {
    document.cookie = `__Host-store_session=${value}; Path=/; Secure; SameSite=Lax`;
  }, TOKEN);
  await context.route('https://wa.me/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: 'ok' }),
  );
  await page.goto('/p/demo-arabic-coffee');
  await page.getByRole('button', { name: 'أضف إلى السلة' }).click();
  await expect(page.getByText('أُضيفت إلى السلة.')).toBeVisible();
  await page.goto('/cart');
  await page.getByRole('button', { name: 'متابعة' }).click();
  await expect(page).toHaveURL(/\/checkout$/);
  await noViolations(page);
  await page.getByRole('button', { name: 'مراجعة الطلب' }).click();
  await noViolations(page);
  await noSideScroll(page);
  await page.getByRole('button', { name: 'تأكيد الطلب' }).click();
  await expect(page).toHaveURL(
    /\/orders\/ST-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/,
  );
  await expect(
    page.getByRole('heading', { level: 1, name: 'تم حفظ طلبك' }),
  ).toBeVisible();
  const reference = (await page.getByTestId('reference').textContent()) ?? '';
  expect(reference).toMatch(/^ST-/);
  await expect(page.getByTestId('order-state')).toContainText(
    'المنتجات محجوزة لك حتى',
  );
  await expect(page.getByTestId('cart-count')).toHaveCount(0);
  const send = page.getByRole('link', { name: 'فتح واتساب وإرسال الرسالة' });
  const href = (await send.getAttribute('href')) ?? '';
  expect(href.startsWith('https://wa.me/962790000001?text=')).toBe(true);
  const text = decodeURIComponent(href.split('?text=')[1] ?? '');
  expect(text).toContain(`رقم الطلب: ${reference}`);
  expect(text).toContain('مرحباً، أود إتمام طلبي.');
  expect(await page.getByTestId('message-text').textContent()).toBe(text);
  await noViolations(page);
  await noSideScroll(page);
  const opened = page.waitForRequest((r) =>
    r.url().endsWith('/chat-link-opened'),
  );
  const popup = context.waitForEvent('page');
  await send.click();
  await opened;
  await (await popup).close();
  await expect(
    page.getByRole('button', { name: 'لم يفتح واتساب؟ افتحه مرة أخرى' }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('reference')).toHaveText(reference);
  await page.goto('/cart');
  await expect(
    page.getByRole('heading', { level: 1, name: 'سلة التسوق' }),
  ).toBeVisible();
  await expect(page.getByText('سلتك فارغة.')).toBeVisible();
});

test('a failed cart load shows a message and recovers on retry', async ({
  page,
}) => {
  let failed = false;
  await page.route('**/api/cart', async (route) => {
    if (!failed && route.request().method() === 'GET') {
      failed = true;
      await route.fulfill({
        status: 429,
        contentType: 'application/json',
        body: '{"error":"rate_limited"}',
      });
      return;
    }
    await route.fallback();
  });
  await page.goto('/cart');
  await expect(page.getByRole('alert')).toContainText(
    'تعذّر تحميل سلتك أو حسابك.',
  );
  await expect(page.getByRole('button', { name: 'متابعة' })).toHaveCount(0);
  await noViolations(page);
  await page.getByRole('button', { name: 'أعد المحاولة' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'سلة التسوق' }),
  ).toBeVisible();
  await expect(page.getByText('سلتك فارغة.')).toBeVisible();
});
