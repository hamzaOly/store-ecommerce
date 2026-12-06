import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = __ENV.BASE_URL || 'http://app:3000';
const ORIGIN = __ENV.ORIGIN || 'http://localhost:5173';
const TOKEN = __ENV.CUSTOMER_TOKEN || '';

export const options = {
  scenarios: {
    browse: {
      executor: 'ramping-vus',
      exec: 'browse',
      startVUs: 1,
      stages: [
        { duration: '10s', target: 2 },
        { duration: '40s', target: 2 },
        { duration: '5s', target: 0 },
      ],
    },
    checkout: {
      executor: 'constant-arrival-rate',
      exec: 'checkout',
      rate: 6,
      timeUnit: '1m',
      duration: '55s',
      preAllocatedVUs: 1,
    },
  },
  thresholds: { 'http_req_failed{scenario:browse}': ['rate<0.01'] },
};

export function setup() {
  const list = http.get(`${BASE}/catalog/products`).json();
  const slug = list.items.find((i) => i.available).slug;
  const product = http.get(`${BASE}/catalog/products/${slug}`).json();
  return { slug, variant: product.variants[0].id };
}

export function browse(data) {
  const a = http.get(`${BASE}/catalog/products`, { tags: { name: 'list' } });
  const b = http.get(`${BASE}/catalog/categories`, { tags: { name: 'categories' } });
  const c = http.get(`${BASE}/catalog/products/${data.slug}`, { tags: { name: 'detail' } });
  check(a, { 'list 200': (r) => r.status === 200 });
  check(b, { 'categories 200': (r) => r.status === 200 });
  check(c, { 'detail 200': (r) => r.status === 200 });
  sleep(Number(__ENV.THINK || 1.5));
}

export function checkout(data) {
  const headers = {
    'Content-Type': 'application/json',
    Origin: ORIGIN,
    Cookie: `__Host-store_session=${TOKEN}`,
  };
  http.put(`${BASE}/cart/items/${data.variant}`, JSON.stringify({ quantity: 1 }), { headers });
  const key = `k6-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  const r = http.post(`${BASE}/checkout`, JSON.stringify({ checkoutKey: key, deliveryMethod: 'PICKUP', consent: true }), {
    headers,
    tags: { name: 'checkout' },
  });
  const ok = check(r, {
    'checkout 201 or 200': (x) => x.status === 201 || x.status === 200,
  });
  if (!ok) {
    console.log(`checkout ${r.status} ${r.body}`);
  }
}
