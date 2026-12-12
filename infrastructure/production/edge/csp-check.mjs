import { chromium } from '@playwright/test';

const STORE = process.env.STORE_URL ?? 'https://shop.test';
const STAFF = process.env.STAFF_URL ?? 'https://staff.test';
const VIEWPORTS = [
  { name: 'mobile', viewport: { width: 360, height: 740 }, isMobile: true },
  { name: 'desktop', viewport: { width: 1280, height: 800 }, isMobile: false },
];

let bad = 0;
const report = (ok, text) => {
  if (!ok) bad = 1;
  console.log(`${ok ? 'ok' : 'FAIL'}: ${text}`);
};

const list = await (await fetch(`${STORE}/api/catalog/products`)).json();
const items = Array.isArray(list) ? list : (list.items ?? list.products ?? []);
const slug = items[0]?.slug;
report(Boolean(slug), 'a product slug came from the API');

const pages = [
  [STORE, '/'],
  [STORE, '/cart'],
  [STORE, '/checkout'],
  [STORE, '/sign-in'],
  [STORE, '/verify-phone'],
  [STORE, '/nowhere'],
  [STAFF, '/'],
];
if (slug) pages.push([STORE, `/p/${slug}`]);

const browser = await chromium.launch({ args: ['--no-sandbox'] });
for (const vp of VIEWPORTS) {
  const context = await browser.newContext({
    viewport: vp.viewport,
    isMobile: vp.isMobile,
    ignoreHTTPSErrors: true,
  });
  await context.addInitScript(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  for (const [base, path] of pages) {
    const label = `${vp.name} ${base.replace('https://', '')}${path}`;
    const page = await context.newPage();
    const consoleCsp = [];
    const failed = [];
    const errors = [];
    page.on('console', (m) => {
      if (/content security policy/i.test(m.text())) consoleCsp.push(m.text().slice(0, 140));
    });
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 140)));
    page.on('requestfailed', (r) => failed.push(`${r.url()} ${r.failure()?.errorText}`));
    page.on('response', (r) => {
      const u = new URL(r.url());
      if (r.status() >= 400 && !u.pathname.startsWith('/api/')) failed.push(`${r.status()} ${u.pathname}`);
    });
    await page.goto(base + path, { waitUntil: 'networkidle', timeout: 30000 }).catch((e) => errors.push(String(e).slice(0, 140)));
    await page.waitForTimeout(500);
    const state = await page.evaluate(() => ({
      csp: window.__csp,
      rendered: (document.getElementById('root')?.children.length ?? document.body.children.length) > 0,
      fonts: [...document.fonts].filter((f) => f.status === 'loaded').length,
    }));
    report(state.csp.length === 0 && consoleCsp.length === 0, `${label}: no CSP violation${state.csp.length ? ` (${state.csp.slice(0, 3).join('; ')})` : ''}${consoleCsp.length ? ` (${consoleCsp[0]})` : ''}`);
    report(state.rendered && errors.length === 0, `${label}: renders without script errors${errors.length ? ` (${errors[0]})` : ''}`);
    report(failed.length === 0, `${label}: no failed or error resource${failed.length ? ` (${failed.slice(0, 3).join('; ')})` : ''}`);
    if (path === '/') report(state.fonts > 0, `${label}: a font file loaded under the policy`);
    await page.close();
  }
  await context.close();
}
await browser.close();
process.exit(bad);
