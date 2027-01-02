import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { formatMoney } from '../i18n/money';
import { mockApi } from '../test/render';
import { parseAttributes, showAttributes } from './attributes';
import { parseMoney, suggestDollars } from './money';
import { StaffLocaleProvider } from './i18n/locale';
import { StaffApp } from './StaffApp';

const CATEGORY = {
  id: 'c1',
  slug: 'drinks',
  nameAr: 'a',
  nameEn: 'Drinks',
  status: 'ACTIVE',
};
const PRODUCT = {
  id: 'p1',
  categoryId: 'c1',
  slug: 'tea',
  nameAr: 'a',
  nameEn: 'Tea',
  descriptionAr: '',
  descriptionEn: '',
  status: 'ACTIVE',
  updatedAt: '2026-12-03T10:00:00.000Z',
};
const VARIANT = {
  id: 'v1',
  productId: 'p1',
  sku: 'TEA-1',
  fulfillmentMode: 'HYBRID',
  attributes: { size: 'L' },
  status: 'ACTIVE',
  updatedAt: '2026-12-03T10:00:00.000Z',
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function jod(fils: number): string {
  return formatMoney(fils, 'JOD', 'en').replace(/\s/g, ' ');
}

describe('money and attribute helpers', () => {
  it('parses JOD text into whole fils and rejects bad text', () => {
    expect(parseMoney('1.250', 'JOD')).toBe(1250);
    expect(parseMoney('2', 'JOD')).toBe(2000);
    expect(parseMoney('0.5', 'JOD')).toBe(500);
    expect(parseMoney('0', 'JOD')).toBeNull();
    expect(parseMoney('1.2345', 'JOD')).toBeNull();
    expect(parseMoney('-1', 'JOD')).toBeNull();
    expect(parseMoney('1e3', 'JOD')).toBeNull();
    expect(parseMoney('', 'JOD')).toBeNull();
  });

  it('parses dollars into whole cents and suggests them from dinars', () => {
    expect(parseMoney('14.5', 'USD')).toBe(1450);
    expect(parseMoney('3', 'USD')).toBe(300);
    expect(parseMoney('0.005', 'USD')).toBeNull();
    expect(suggestDollars('0.709')).toBe('1.00');
    expect(suggestDollars('10')).toBe('14.10');
    expect(suggestDollars('0.001')).toBe('0.01');
    expect(suggestDollars('x')).toBe('');
  });

  it('reads key=value lines and refuses bad lines', () => {
    expect(parseAttributes('size=L\nslots=4\n')).toEqual({
      size: 'L',
      slots: 4,
    });
    expect(parseAttributes('')).toEqual({});
    expect(parseAttributes('Size=L')).toBeNull();
    expect(parseAttributes('size')).toBeNull();
    expect(parseAttributes('size=L\nsize=M')).toBeNull();
    expect(showAttributes({ size: 'L', slots: 4 })).toBe('size=L\nslots=4');
  });
});

describe('staff sign in', () => {
  it('shows the sign in form without a session and signs in', async () => {
    let signedIn = false;
    const calls = mockApi((url, method) => {
      if (url.pathname === '/api/staff/auth/session') {
        return signedIn
          ? { body: { mfaFresh: true } }
          : { status: 401, body: { error: 'unauthorized' } };
      }
      if (url.pathname === '/api/staff/auth/sign-in' && method === 'POST') {
        signedIn = true;
        return { body: { signedIn: true } };
      }
      if (url.pathname === '/api/staff/catalog/categories') {
        return { body: { items: [CATEGORY] } };
      }
      if (url.pathname === '/api/staff/catalog/products') {
        return { body: { items: [PRODUCT], total: 1 } };
      }
      return undefined;
    });
    render(<StaffApp />);
    fireEvent.change(await screen.findByLabelText('Login'), {
      target: { value: 'owner' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'secret' },
    });
    fireEvent.change(screen.getByLabelText('Authenticator code'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Tea')).toBeInTheDocument();
    const post = calls.requests.find((r) => r.method === 'POST');
    expect(post?.body).toEqual({
      login: 'owner',
      password: 'secret',
      code: '123456',
    });
    expect(post?.init.credentials).toBe('same-origin');
  });

  it('shows a generic message when sign in fails', async () => {
    mockApi((url, method) => {
      if (url.pathname === '/api/staff/auth/session') {
        return { status: 401, body: { error: 'unauthorized' } };
      }
      if (method === 'POST') {
        return { status: 401, body: { error: 'sign_in_failed' } };
      }
      return undefined;
    });
    render(<StaffApp />);
    fireEvent.change(await screen.findByLabelText('Login'), {
      target: { value: 'x' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'y' },
    });
    fireEvent.change(screen.getByLabelText('Authenticator code'), {
      target: { value: '000000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Sign in failed',
    );
  });
});

describe('staff catalog', () => {
  function routes(state: { erase: 'DELETED' | 'ARCHIVED'; stepUp: boolean }) {
    return (url: URL, method: string) => {
      const path = url.pathname.replace('/api/staff', '');
      if (path === '/auth/session') {
        return { body: { mfaFresh: false } };
      }
      if (path === '/catalog/categories') {
        return { body: { items: [CATEGORY] } };
      }
      if (path === '/catalog/products' && method === 'GET') {
        return { body: { items: [PRODUCT], total: 1 } };
      }
      if (path === '/catalog/products/p1' && method === 'GET') {
        return { body: { ...PRODUCT, variants: [VARIANT] } };
      }
      if (path === '/catalog/products/p1' && method === 'DELETE') {
        return { body: { outcome: state.erase } };
      }
      if (path === '/variants/v1/prices' && method === 'GET') {
        return {
          body: {
            items: [
              {
                id: 'x',
                amountFils: 1250,
                currency: 'JOD',
                validFrom: 'z',
                current: true,
              },
            ],
          },
        };
      }
      if (path === '/variants/v1/prices' && method === 'POST') {
        if (state.stepUp) {
          return { status: 403, body: { error: 'step_up_required' } };
        }
        return { body: { amountFils: 2000 } };
      }
      if (path === '/auth/step-up') {
        state.stepUp = false;
        return { body: { mfaFresh: true } };
      }
      return undefined;
    };
  }

  async function open() {
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Tea' }));
    await screen.findByText('TEA-1');
  }

  it('shows the current price and attributes of an item', async () => {
    mockApi(routes({ erase: 'DELETED', stepUp: false }));
    await open();
    expect(await screen.findByText(new RegExp(jod(1250)))).toBeInTheDocument();
    expect(
      screen.getByRole('form', { name: 'Attributes for TEA-1' }),
    ).toBeInTheDocument();
  });

  it('asks for a fresh code, then repeats the price change', async () => {
    const calls = mockApi(routes({ erase: 'DELETED', stepUp: true }));
    await open();
    fireEvent.change(screen.getByLabelText('New price'), {
      target: { value: '2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save price' }));
    fireEvent.change(await screen.findByLabelText('Authenticator code'), {
      target: { value: '654321' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() =>
      expect(
        calls.requests.filter(
          (r) => r.method === 'POST' && r.path.endsWith('/prices'),
        ),
      ).toHaveLength(2),
    );
    const sent = calls.requests.filter(
      (r) => r.method === 'POST' && r.path.endsWith('/prices'),
    );
    expect(sent.at(-1)?.body).toEqual({
      amountFils: 2000,
      currency: 'JOD',
    });
  });

  it('refuses a bad price without calling the server', async () => {
    const calls = mockApi(routes({ erase: 'DELETED', stepUp: false }));
    await open();
    fireEvent.change(screen.getByLabelText('New price'), {
      target: { value: '1.2345' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save price' }));
    expect(await screen.findByRole('status')).toHaveTextContent('JOD');
    expect(
      calls.requests.some(
        (r) => r.method === 'POST' && r.path.includes('prices'),
      ),
    ).toBe(false);
  });

  it('needs a second click to delete and reports an archive instead', async () => {
    const calls = mockApi(routes({ erase: 'ARCHIVED', stepUp: false }));
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Delete product' }));
    expect(calls.requests.some((r) => r.method === 'DELETE')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'archived instead',
    );
  });

  it('shows why the editor cannot delete a product with open work', async () => {
    const base = routes({ erase: 'DELETED', stepUp: false });
    mockApi((url, method) =>
      url.pathname === '/api/staff/catalog/products/p1' && method === 'DELETE'
        ? {
            status: 409,
            body: { error: 'conflict', reason: 'has_open_order' },
          }
        : base(url, method),
    );
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Delete product' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'This product is in an open order, so it cannot be deleted.',
    );
  });

  it('sends every unsafe request as JSON, also a delete without fields', async () => {
    const calls = mockApi(routes({ erase: 'DELETED', stepUp: false }));
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Delete product' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete' }));
    await waitFor(() =>
      expect(calls.requests.some((r) => r.method === 'DELETE')).toBe(true),
    );
    const sent = calls.requests.find((r) => r.method === 'DELETE');
    expect(sent?.init.headers).toMatchObject({
      'Content-Type': 'application/json',
    });
    expect(sent?.body).toEqual({});
    const reads = calls.requests.filter((r) => r.method === 'GET');
    expect(
      reads.every(
        (r) =>
          (r.init.headers as Record<string, string>)['Content-Type'] ===
          undefined,
      ),
    ).toBe(true);
  });

  it('returns to the list after a real delete', async () => {
    mockApi(routes({ erase: 'DELETED', stepUp: false }));
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Delete product' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(
      await screen.findByRole('heading', { name: 'Products' }),
    ).toBeInTheDocument();
  });
});

describe('staff order screens', () => {
  const ROW = {
    reference: 'ST-AAAA-BBBB',
    status: 'OPEN',
    paymentStatus: 'AWAITING_WALLET_INSTRUCTIONS',
    productsTotalFils: 3500,
    currency: 'JOD',
    deliveryMethod: 'PICKUP',
    createdAt: '2026-12-03T10:00:00.000Z',
  };
  const ORDER = {
    ...ROW,
    communicationStatus: 'ORDER_CREATED',
    fulfillmentStatus: 'WAITING_FINANCE',
    holds: 'ACTIVE',
    holdsUntil: null,
    items: [
      {
        sku: 'TEA-1',
        nameEn: 'Tea',
        quantity: 2,
        unitPriceFils: 1750,
        lineTotalFils: 3500,
      },
    ],
  };

  function routes(url: URL) {
    const path = url.pathname.replace('/api/staff', '');
    if (path === '/auth/session') {
      return { body: { mfaFresh: true } };
    }
    if (path === '/catalog/categories') {
      return { body: { items: [] } };
    }
    if (path === '/catalog/products') {
      return { body: { items: [], total: 0 } };
    }
    if (path === '/finance/orders') {
      return { body: { items: [ROW], total: 1 } };
    }
    if (path === '/finance/orders/ST-AAAA-BBBB') {
      return { body: { id: 'x', order: ORDER } };
    }
    if (path === '/sales/orders') {
      return { status: 403, body: { error: 'forbidden' } };
    }
    return undefined;
  }

  it('lists the Finance inbox and opens an order', async () => {
    const calls = mockApi(routes);
    render(<StaffApp />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Finance inbox' }),
    );
    expect(await screen.findByText('ST-AAAA-BBBB')).toBeInTheDocument();
    expect(screen.getByText(jod(3500))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open ST-AAAA-BBBB' }));
    expect(await screen.findByText('TEA-1')).toBeInTheDocument();
    expect(screen.getByText('ACTIVE')).toBeInTheDocument();
    expect(calls.requests.every((r) => r.method === 'GET')).toBe(true);
  });

  it('shows the customer address of an order abroad only when asked', async () => {
    const calls = mockApi((url) =>
      url.pathname === '/api/staff/orders/ST-AAAA-BBBB/contact'
        ? {
            body: {
              phone: '+5511900000000',
              address: JSON.stringify({ country: 'BR', city: 'Recife' }),
            },
          }
        : routes(url),
    );
    render(<StaffApp />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Finance inbox' }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Open ST-AAAA-BBBB' }),
    );
    const show = await screen.findByRole('button', {
      name: 'Show customer contact and address',
    });
    expect(calls.some((c) => c.endsWith('/contact'))).toBe(false);
    fireEvent.click(show);
    expect(await screen.findByText('Brazil')).toBeInTheDocument();
    expect(screen.getByText('Recife')).toBeInTheDocument();
    expect(screen.getByText('+5511900000000')).toBeInTheDocument();
  });

  it('says plainly when a role may not see the Sales queue', async () => {
    mockApi(routes);
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sales queue' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'do not have permission',
    );
  });
});

type Seen = { path: string; body: unknown };

const REFUND = {
  id: 'r1',
  orderReference: 'ST-AAAA-BBBB',
  requestKey: 'k1',
  amountFils: 300,
  currency: 'JOD',
  reason: 'PAYMENT_ERROR',
  status: 'REQUESTED',
  ownerApprovalRequired: false,
  requestedAt: '2026-12-05T10:00:00.000Z',
  approvals: [],
  executions: [],
};

describe('staff refunds', () => {
  function routes(state: {
    status: string;
    stepUp: boolean;
    seen: { path: string; body: unknown }[];
  }) {
    return (url: URL, method: string, body: unknown) => {
      const path = url.pathname.replace('/api/staff', '');
      if (path === '/auth/session') {
        return { body: { mfaFresh: false } };
      }
      if (path === '/refunds' && method === 'GET') {
        return {
          body: { items: [{ ...REFUND, status: state.status }], total: 1 },
        };
      }
      if (path === '/auth/step-up') {
        state.stepUp = false;
        return { body: { mfaFresh: true } };
      }
      if (method === 'POST') {
        if (state.stepUp && path.includes('/refunds/r1/')) {
          return { status: 403, body: { error: 'step_up_required' } };
        }
        state.seen.push({ path, body });
        return { body: { refund: REFUND, ...REFUND } };
      }
      if (path === '/catalog/categories') {
        return { body: { items: [] } };
      }
      if (path === '/catalog/products') {
        return { body: { items: [], total: 0 } };
      }
      return undefined;
    };
  }

  async function open(state: Parameters<typeof routes>[0]) {
    mockApi(routes(state));
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Refunds' }));
    await screen.findByText('ST-AAAA-BBBB');
  }

  it('lists refunds with the amount in JOD', async () => {
    await open({ status: 'REQUESTED', stepUp: false, seen: [] as Seen[] });
    expect(screen.getByText(jod(300))).toBeInTheDocument();
    expect(
      screen.getByRole('cell', { name: 'Payment error' }),
    ).toBeInTheDocument();
  });

  it('sends the amount in fils with a generated key', async () => {
    const state = { status: 'REQUESTED', stepUp: false, seen: [] as Seen[] };
    await open(state);
    fireEvent.change(screen.getByLabelText('Order reference'), {
      target: { value: 'st-aaaa-bbbb' },
    });
    fireEvent.change(screen.getByLabelText('Amount'), {
      target: { value: '0.300' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Request refund' }));
    await waitFor(() => expect(state.seen).toHaveLength(1));
    expect(state.seen[0]?.path).toBe('/orders/ST-AAAA-BBBB/refunds');
    expect(state.seen[0]?.body).toEqual({
      requestKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
      reason: 'PAYMENT_ERROR',
      currency: 'JOD',
      amountFils: 300,
    });
  });

  it('reads a dollar amount in cents and sends the currency', async () => {
    const state = { status: 'REQUESTED', stepUp: false, seen: [] as Seen[] };
    await open(state);
    fireEvent.change(screen.getByLabelText('Order reference'), {
      target: { value: 'ST-AAAA-BBBB' },
    });
    fireEvent.change(screen.getByLabelText('Order currency'), {
      target: { value: 'USD' },
    });
    fireEvent.change(screen.getByLabelText('Amount'), {
      target: { value: '3.50' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Request refund' }));
    await waitFor(() => expect(state.seen).toHaveLength(1));
    expect(state.seen[0]?.body).toMatchObject({
      currency: 'USD',
      amountFils: 350,
    });
  });

  it('asks for no amount when the reason is a supplier shortage', async () => {
    const state = { status: 'REQUESTED', stepUp: false, seen: [] as Seen[] };
    await open(state);
    fireEvent.change(screen.getByLabelText('Reason'), {
      target: { value: 'SUPPLIER_SHORTAGE' },
    });
    expect(screen.queryByLabelText('Amount')).toBeNull();
    fireEvent.change(screen.getByLabelText('Order reference'), {
      target: { value: 'ST-AAAA-BBBB' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Request refund' }));
    await waitFor(() => expect(state.seen).toHaveLength(1));
    expect(state.seen[0]?.body).not.toHaveProperty('amountFils');
  });

  it('refuses a bad amount before sending anything', async () => {
    const state = { status: 'REQUESTED', stepUp: false, seen: [] as Seen[] };
    await open(state);
    fireEvent.change(screen.getByLabelText('Order reference'), {
      target: { value: 'ST-AAAA-BBBB' },
    });
    fireEvent.change(screen.getByLabelText('Amount'), {
      target: { value: '1.2345' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Request refund' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'up to 3 decimals',
    );
    expect(state.seen).toHaveLength(0);
  });

  it('approves as Finance and asks for a new code first', async () => {
    const state = { status: 'REQUESTED', stepUp: true, seen: [] as Seen[] };
    await open(state);
    fireEvent.click(screen.getByRole('button', { name: 'Approve as Finance' }));
    fireEvent.change(await screen.findByLabelText('Authenticator code'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(state.seen).toHaveLength(1));
    expect(state.seen[0]?.path).toBe('/refunds/r1/finance-approval');
  });

  it('offers the Owner approval only in its state', async () => {
    await open({
      status: 'OWNER_APPROVAL_REQUIRED',
      stepUp: false,
      seen: [] as Seen[],
    });
    expect(
      screen.getByRole('button', { name: 'Approve as Owner' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Approve as Finance' }),
    ).toBeNull();
  });

  it('records a transfer and then the verified result with a proof', async () => {
    const state = {
      status: 'APPROVED_FINANCE',
      stepUp: false,
      seen: [] as Seen[],
    };
    await open(state);
    fireEvent.click(screen.getByRole('button', { name: 'Record transfer' }));
    fireEvent.change(screen.getByLabelText('Wallet code'), {
      target: { value: 'w1' },
    });
    fireEvent.change(screen.getByLabelText('Transfer reference'), {
      target: { value: 'OUT-1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save result' }));
    await waitFor(() => expect(state.seen).toHaveLength(1));
    expect(state.seen[0]).toEqual({
      path: '/refunds/r1/executions',
      body: {
        outcome: 'TRANSFER_SENT',
        walletCode: 'w1',
        outboundReference: 'OUT-1',
      },
    });
  });

  it('sends the proof image as base64', async () => {
    const state = {
      status: 'TRANSFER_SENT',
      stepUp: false,
      seen: [] as Seen[],
    };
    await open(state);
    fireEvent.click(screen.getByRole('button', { name: 'Record transfer' }));
    fireEvent.change(screen.getByLabelText('Proof image'), {
      target: { files: [new File(['abc'], 'p.png', { type: 'image/png' })] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save result' }));
    await waitFor(() => expect(state.seen).toHaveLength(1));
    expect(state.seen[0]?.body).toEqual({
      outcome: 'VERIFIED_COMPLETE',
      proof: { data: 'YWJj' },
    });
  });
});

describe('staff reports', () => {
  it('shows the profit table, notes, open refunds and the csv link', async () => {
    mockApi((url) => {
      const path = url.pathname.replace('/api/staff', '');
      if (path === '/auth/session') {
        return { body: { mfaFresh: true } };
      }
      if (path === '/reports/revenue') {
        return {
          body: {
            rows: [
              {
                period: '2026-12-01',
                receiptsFils: 1200,
                refundsFils: -300,
                expensesFils: 0,
                supplierCostFils: 240,
                profitFils: 660,
              },
            ],
            totals: {
              receiptsFils: 1200,
              refundsFils: -300,
              expensesFils: 0,
              supplierCostFils: 240,
              profitFils: 660,
            },
            notes: ['Warehouse stock cost is not included.'],
          },
        };
      }
      if (path === '/reports/open-refunds') {
        return {
          body: {
            items: [
              {
                id: 'r1',
                orderReference: 'ST-AAAA-BBBB',
                amountFils: 300,
                currency: 'JOD',
                reason: 'PAYMENT_ERROR',
                status: 'REQUESTED',
                ageHours: 5,
              },
            ],
            byStatus: { REQUESTED: 1 },
          },
        };
      }
      if (path === '/reports/suppliers') {
        return {
          body: {
            items: [
              {
                supplierId: 's1',
                supplierName: 'Gulf Supply',
                purchaseOrders: 1,
                orderedQuantity: 2,
                confirmedQuantity: 2,
                confirmedCostFils: 240,
                receivedQuantity: 1,
                unreceivedQuantity: 1,
                failedQuantity: 0,
              },
            ],
          },
        };
      }
      if (path === '/catalog/categories') {
        return { body: { items: [] } };
      }
      if (path === '/catalog/products') {
        return { body: { items: [], total: 0 } };
      }
      return undefined;
    });
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Reports' }));
    expect(await screen.findByText('2026-12-01')).toBeInTheDocument();
    expect(screen.getAllByText(jod(660)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(jod(-300)).length).toBeGreaterThan(0);
    expect(
      screen.getByText('Warehouse stock cost is not included.'),
    ).toBeInTheDocument();
    expect(await screen.findByText('ST-AAAA-BBBB')).toBeInTheDocument();
    expect(await screen.findByText('Gulf Supply')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Download postings (CSV)' }),
    ).toHaveAttribute(
      'href',
      expect.stringMatching(
        /^\/api\/staff\/reports\/postings\.csv\?from=\d{4}-\d{2}-01&to=\d{4}-\d{2}-\d{2}$/,
      ),
    );
  });

  it('says so when the user may not read the reports', async () => {
    mockApi((url) => {
      const path = url.pathname.replace('/api/staff', '');
      if (path === '/auth/session') {
        return { body: { mfaFresh: true } };
      }
      if (path.startsWith('/reports/')) {
        return { status: 403, body: { error: 'forbidden' } };
      }
      if (path === '/catalog/categories') {
        return { body: { items: [] } };
      }
      if (path === '/catalog/products') {
        return { body: { items: [], total: 0 } };
      }
      return undefined;
    });
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Reports' }));
    expect((await screen.findAllByRole('alert'))[0]).toHaveTextContent(
      'permission',
    );
  });

  it('says so when the user may not read the refunds', async () => {
    mockApi((url) => {
      const path = url.pathname.replace('/api/staff', '');
      if (path === '/auth/session') {
        return { body: { mfaFresh: true } };
      }
      if (path === '/refunds') {
        return { status: 403, body: { error: 'forbidden' } };
      }
      if (path === '/catalog/categories') {
        return { body: { items: [] } };
      }
      if (path === '/catalog/products') {
        return { body: { items: [], total: 0 } };
      }
      return undefined;
    });
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Refunds' }));
    expect(
      await screen.findByText('You do not have permission to see refunds.'),
    ).toBeInTheDocument();
  });
});

const AUDIT_ROW = {
  id: 'a1',
  occurredAt: '2026-12-05T10:15:30.123Z',
  actorKind: 'USER',
  actorId: 'u-finance',
  entityType: 'order',
  entityId: 'o1',
  action: 'payment.verified',
  result: 'SUCCEEDED',
  correlationId: 'c1',
  details: { amountFils: 1200 },
};
const EVENT_ROW = {
  id: 'e1',
  occurredAt: '2026-12-05T09:00:00.000Z',
  eventType: 'authz.denied',
  severity: 'WARNING',
  subjectUserId: 'u-sales',
  networkRecorded: true,
  correlationId: 'c2',
  details: { reason: 'permission' },
};

function auditRoutes(held: string[], more = false) {
  return (url: URL): { status?: number; body: unknown } | undefined => {
    const path = url.pathname.replace('/api/staff', '');
    if (path === '/auth/session') {
      return { body: { mfaFresh: true } };
    }
    if (path === '/me/permissions') {
      return { body: { permissions: held } };
    }
    if (path === '/audit-logs') {
      return {
        body: {
          items: [AUDIT_ROW],
          limit: 25,
          offset: Number(url.searchParams.get('offset')),
          hasMore: more,
        },
      };
    }
    if (path === '/security-events') {
      return {
        body: { items: [EVENT_ROW], limit: 25, offset: 0, hasMore: false },
      };
    }
    if (path === '/catalog/categories') {
      return { body: { items: [] } };
    }
    if (path === '/catalog/products') {
      return { body: { items: [], total: 0 } };
    }
    return undefined;
  };
}

describe('the audit screen', () => {
  it('shows the Store Owner the log, the security events and the export link', async () => {
    mockApi(auditRoutes(['audit:read_all']));
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Audit' }));
    expect(await screen.findByText('payment.verified')).toBeInTheDocument();
    expect(screen.getByText('2026-12-05 10:15:30')).toBeInTheDocument();
    expect(screen.getByText('{"amountFils":1200}')).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { name: 'Security events' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('authz.denied')).toBeInTheDocument();
    expect(screen.getByText('recorded')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Download audit/ })).toBeNull();
    fireEvent.change(screen.getByLabelText('From'), {
      target: { value: '2026-12-01' },
    });
    fireEvent.change(screen.getByLabelText('To'), {
      target: { value: '2026-12-05' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
    expect(
      await screen.findByRole('link', { name: 'Download audit (CSV)' }),
    ).toHaveAttribute(
      'href',
      '/api/staff/audit-logs.csv?from=2026-12-01&to=2026-12-05',
    );
  });

  it('shows Finance the log only, with no events and no export', async () => {
    mockApi(auditRoutes(['audit:read_finance']));
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Audit' }));
    expect(await screen.findByText('payment.verified')).toBeInTheDocument();
    expect(
      screen.getByText('You see payment and refund events only.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Security events' }),
    ).toBeNull();
    expect(screen.queryByText(/Download audit/)).toBeNull();
    expect(screen.queryByText(/as CSV/)).toBeNull();
  });

  it('says plainly when the role holds no audit permission', async () => {
    const calls = mockApi(auditRoutes(['orders:read_paid']));
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Audit' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'do not have permission',
    );
    expect(calls.requests.some((r) => r.path.includes('/audit-logs'))).toBe(
      false,
    );
  });

  it('sends the filters and starts again from the first page', async () => {
    const calls = mockApi(auditRoutes(['audit:read_all'], true));
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Audit' }));
    await screen.findByText('payment.verified');
    fireEvent.click(screen.getByRole('button', { name: 'Next audit page' }));
    await waitFor(() =>
      expect(
        calls.requests.some((r) =>
          r.path.includes('/audit-logs?limit=25&offset=25'),
        ),
      ).toBe(true),
    );
    fireEvent.change(screen.getByLabelText('Action'), {
      target: { value: 'payment.verified' },
    });
    fireEvent.change(screen.getByLabelText('Result'), {
      target: { value: 'DENIED' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
    await waitFor(() =>
      expect(
        calls.requests.some(
          (r) =>
            r.path.includes('/audit-logs?') &&
            r.path.includes('offset=0') &&
            r.path.includes('action=payment.verified') &&
            r.path.includes('result=DENIED'),
        ),
      ).toBe(true),
    );
    expect(
      screen.getByRole('button', { name: 'Previous audit page' }),
    ).toBeDisabled();
  });

  it('pages back and forth and stops at the last page', async () => {
    mockApi(auditRoutes(['audit:read_all'], false));
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Audit' }));
    await screen.findByText('payment.verified');
    expect(
      screen.getByRole('button', { name: 'Next audit page' }),
    ).toBeDisabled();
    expect(screen.getAllByText('Showing 1 to 1').length).toBeGreaterThan(0);
  });

  it('says so when the log is refused or the filters are wrong', async () => {
    const base = auditRoutes(['audit:read_all']);
    mockApi((url) =>
      url.pathname.endsWith('/audit-logs')
        ? { status: 400, body: { error: 'invalid_request' } }
        : base(url),
    );
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Audit' }));
    expect(
      await screen.findByText(/Check the filters and try again/),
    ).toBeInTheDocument();
  });
});

describe('staff language and role tabs', () => {
  function session(permissions?: string[]) {
    return (url: URL) => {
      const path = url.pathname.replace('/api/staff', '');
      if (path === '/auth/session') {
        return {
          body: {
            mfaFresh: true,
            ...(permissions === undefined ? {} : { permissions }),
          },
        };
      }
      if (path === '/catalog/categories') {
        return { body: { items: [] } };
      }
      if (path === '/catalog/products') {
        return { body: { items: [], total: 0 } };
      }
      if (path === '/sales/orders') {
        return { body: { items: [], total: 0 } };
      }
      return undefined;
    };
  }

  it('starts in Arabic with right to left and a language toggle', async () => {
    mockApi(session());
    render(
      <StaffLocaleProvider start="ar">
        <StaffApp />
      </StaffLocaleProvider>,
    );
    expect(await screen.findByText('لوحة الموظفين')).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.lang).toBe('ar');
    expect(document.title).toBe('لوحة الموظفين');
    expect(screen.getByRole('button', { name: 'الكتالوج' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(await screen.findByText('Store staff')).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('ltr');
    expect(window.localStorage.getItem('store.staff.locale')).toBe('en');
    window.localStorage.removeItem('store.staff.locale');
  });

  it('shows only the sections the session may use', async () => {
    mockApi(session(['catalog:edit', 'audit:read_finance']));
    render(<StaffApp />);
    const nav = await screen.findByRole('navigation', { name: 'Sections' });
    const names = Array.from(nav.querySelectorAll('button')).map(
      (b) => b.textContent,
    );
    expect(names).toEqual(['Catalog', 'Audit']);
  });

  it('opens the first allowed section and explains it', async () => {
    mockApi(session(['orders:read_paid']));
    render(<StaffApp />);
    expect(
      await screen.findByText('Paid orders ready for Sales to follow up.'),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(
        'No orders yet. Orders appear here after Finance confirms the payment.',
      ),
    ).toBeInTheDocument();
  });

  it('says so when the account has no section', async () => {
    mockApi(session([]));
    render(<StaffApp />);
    expect(
      await screen.findByText(
        'Your account has no sections yet. Ask the store owner.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('navigation', { name: 'Sections' }),
    ).toBeEmptyDOMElement();
  });

  it('shows every section when the session lists no permissions', async () => {
    mockApi(session());
    render(<StaffApp />);
    const nav = await screen.findByRole('navigation', { name: 'Sections' });
    expect(nav.querySelectorAll('button')).toHaveLength(6);
  });
});

describe('Finance actions on an order', () => {
  const BASE = {
    reference: 'ST-CCCC-DDDD',
    status: 'OPEN',
    communicationStatus: 'ORDER_CREATED',
    paymentStatus: 'AWAITING_WALLET_INSTRUCTIONS',
    fulfillmentStatus: 'WAITING_FINANCE',
    productsTotalFils: 3500,
    currency: 'JOD',
    deliveryMethod: 'PICKUP',
    holds: 'ACTIVE',
    holdsUntil: null,
    createdAt: '2026-12-03T10:00:00.000Z',
    items: [],
  };
  const FINANCE = ['orders:read_unpaid', 'orders:read_paid', 'payments:verify'];
  const soon = () => new Date(Date.now() + 10 * 60_000).toISOString();
  const past = () => new Date(Date.now() - 60_000).toISOString();

  function routes(state: {
    order: Record<string, unknown>;
    deadline: { kind: string; at: string } | null;
    permissions: string[];
    message?: { status: number; body: unknown };
  }) {
    return (url: URL, method: string) => {
      const path = url.pathname.replace('/api/staff', '');
      if (path === '/auth/session') {
        return { body: { mfaFresh: true } };
      }
      if (path === '/me/permissions') {
        return { body: { permissions: state.permissions } };
      }
      if (path === '/catalog/categories') {
        return { body: { items: [] } };
      }
      if (path === '/catalog/products') {
        return { body: { items: [], total: 0 } };
      }
      if (path === '/finance/orders') {
        return {
          body: {
            items: [{ ...state.order, deadline: state.deadline }],
            total: 1,
          },
        };
      }
      if (path === '/finance/orders/ST-CCCC-DDDD' && method === 'GET') {
        return {
          body: { id: 'x', order: state.order, deadline: state.deadline },
        };
      }
      if (path === '/finance/wallet-methods') {
        return {
          body: {
            items: [
              {
                code: 'wallet-1',
                nameAr: 'محفظة',
                nameEn: 'Wallet one',
                active: true,
              },
            ],
          },
        };
      }
      if (path.endsWith('/message-receipt')) {
        return state.message ?? { status: 201, body: { matched: true } };
      }
      if (path.endsWith('/verifications')) {
        return {
          status: 201,
          body: {
            replayed: false,
            payment: { paymentStatus: 'PAID_VERIFIED' },
          },
        };
      }
      if (path.endsWith('/cancel')) {
        return { body: { status: 'CANCELLED' } };
      }
      if (path.endsWith('/sales-message')) {
        return {
          body: { toE164: '+962790000000', text: 'Order ST-CCCC-DDDD' },
        };
      }
      if (path.endsWith('/sales-link-opened')) {
        return { status: 204, body: null };
      }
      return undefined;
    };
  }

  async function openOrder(state: Parameters<typeof routes>[0]) {
    const calls = mockApi(routes(state));
    render(<StaffApp />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Finance inbox' }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Open ST-CCCC-DDDD' }),
    );
    await screen.findByRole('heading', { name: 'Actions' });
    return calls;
  }

  const posts = (calls: ReturnType<typeof mockApi>) =>
    calls.requests.filter((r) => r.method === 'POST');

  it('shows the time left in the list and on the order', async () => {
    mockApi(
      routes({
        order: BASE,
        deadline: { kind: 'HOLD', at: soon() },
        permissions: FINANCE,
      }),
    );
    render(<StaffApp />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Finance inbox' }),
    );
    expect(await screen.findByRole('timer')).toHaveTextContent(
      /Stock hold: 0:(09|10):\d\d/,
    );
  });

  it('asks before recording the WhatsApp message and sends nothing on cancel', async () => {
    const calls = await openOrder({
      order: BASE,
      deadline: { kind: 'HOLD', at: soon() },
      permissions: FINANCE,
    });
    fireEvent.change(screen.getByLabelText('Sender phone (+962…)'), {
      target: { value: '+962791234567' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'WhatsApp message received' }),
    );
    const ask = await screen.findByRole('group', {
      name: 'Are you sure? WhatsApp message received',
    });
    fireEvent.click(within(ask).getByRole('button', { name: 'Cancel' }));
    expect(posts(calls)).toHaveLength(0);
    fireEvent.click(
      screen.getByRole('button', { name: 'WhatsApp message received' }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Yes, continue' }),
    );
    expect(
      await screen.findByText(
        'Message recorded. The stock hold no longer expires.',
      ),
    ).toBeInTheDocument();
    expect(posts(calls)).toEqual([
      expect.objectContaining({
        path: '/api/staff/finance/orders/ST-CCCC-DDDD/message-receipt',
        body: { senderPhone: '+962791234567' },
      }),
    ]);
  });

  it('explains when another user recorded the message first', async () => {
    await openOrder({
      order: BASE,
      deadline: { kind: 'HOLD', at: soon() },
      permissions: FINANCE,
      message: {
        status: 409,
        body: { error: 'conflict', reason: 'already_confirmed' },
      },
    });
    fireEvent.change(screen.getByLabelText('Sender phone (+962…)'), {
      target: { value: '+962791234567' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'WhatsApp message received' }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Yes, continue' }),
    );
    expect(
      await screen.findByText(
        'Another user already recorded this message. The order was reloaded.',
      ),
    ).toBeInTheDocument();
  });

  it('confirms a payment with the amount, wallet, time and evidence image', async () => {
    const calls = await openOrder({
      order: { ...BASE, communicationStatus: 'MESSAGE_MANUALLY_CONFIRMED' },
      deadline: null,
      permissions: FINANCE,
    });
    expect(
      screen.getByRole('button', { name: 'WhatsApp message received' }),
    ).toBeDisabled();
    const form = screen.getByRole('form', { name: 'Confirm payment' });
    await within(form).findByRole('option', { name: 'Wallet one' });
    fireEvent.change(within(form).getByLabelText('Wallet'), {
      target: { value: 'wallet-1' },
    });
    fireEvent.change(within(form).getByLabelText('Amount received (JOD)'), {
      target: { value: '3.500' },
    });
    fireEvent.change(within(form).getByLabelText('Transfer reference'), {
      target: { value: 'TX-1' },
    });
    fireEvent.change(within(form).getByLabelText('Credited at'), {
      target: { value: '2026-12-06T10:00' },
    });
    fireEvent.change(within(form).getByLabelText('Evidence image'), {
      target: {
        files: [
          new File([new Uint8Array([1, 2, 3])], 'e.png', { type: 'image/png' }),
        ],
      },
    });
    fireEvent.submit(form);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Yes, continue' }),
    );
    expect(
      await screen.findByText('Payment recorded. Status: Paid and verified'),
    ).toBeInTheDocument();
    const [sent] = posts(calls);
    expect(sent).toBeDefined();
    expect(sent?.path).toBe(
      '/api/staff/finance/orders/ST-CCCC-DDDD/verifications',
    );
    expect(sent?.body).toEqual({
      walletCode: 'wallet-1',
      transactionReference: 'TX-1',
      amountFils: 3500,
      creditedAt: new Date('2026-12-06T10:00').toISOString(),
      evidence: { data: 'AQID' },
    });
  });

  it('keeps the rejection disabled until the settlement window ends', async () => {
    await openOrder({
      order: { ...BASE, paymentStatus: 'UNDERPAID' },
      deadline: { kind: 'SETTLEMENT', at: soon() },
      permissions: FINANCE,
    });
    expect(
      screen.getByRole('button', { name: 'Reject and release the stock hold' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('form', { name: 'Record settlement payment' }),
    ).toBeInTheDocument();
  });

  it('rejects an underpaid order after the window with a confirmation', async () => {
    const calls = await openOrder({
      order: { ...BASE, paymentStatus: 'UNDERPAID' },
      deadline: { kind: 'SETTLEMENT', at: past() },
      permissions: FINANCE,
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Reject and release the stock hold' }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Yes, continue' }),
    );
    expect(
      await screen.findByText('Order cancelled and stock hold released.'),
    ).toBeInTheDocument();
    expect(posts(calls)).toEqual([
      expect.objectContaining({
        path: '/api/staff/finance/orders/ST-CCCC-DDDD/cancel',
        body: { reason: 'UNDERPAID_WINDOW' },
      }),
    ]);
  });

  it('hands a paid order to Sales through the WhatsApp link', async () => {
    const calls = await openOrder({
      order: { ...BASE, paymentStatus: 'PAID_VERIFIED' },
      deadline: null,
      permissions: FINANCE,
    });
    expect(
      screen.getByRole('button', { name: 'Confirm payment' }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Hand to Sales' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Yes, continue' }),
    );
    const link = await screen.findByRole('link', {
      name: 'Open WhatsApp to Sales',
    });
    expect(link).toHaveAttribute(
      'href',
      'https://wa.me/962790000000?text=Order%20ST-CCCC-DDDD',
    );
    fireEvent.click(link);
    expect(
      await screen.findByText('Hand-off to Sales recorded.'),
    ).toBeInTheDocument();
    expect(posts(calls).map((r) => r.path)).toEqual([
      '/api/staff/finance/orders/ST-CCCC-DDDD/sales-link-opened',
    ]);
  });

  it('shows the owner only the message action', async () => {
    await openOrder({
      order: BASE,
      deadline: { kind: 'HOLD', at: soon() },
      permissions: ['orders:read_unpaid', 'orders:read_paid'],
    });
    expect(
      screen.getByRole('button', { name: 'WhatsApp message received' }),
    ).toBeEnabled();
    expect(
      screen.queryByRole('form', { name: 'Confirm payment' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Hand to Sales' }),
    ).not.toBeInTheDocument();
  });
});

describe('Sales fulfilment actions', () => {
  const ORDER = {
    reference: 'ST-EEEE-FFFF',
    status: 'OPEN',
    communicationStatus: 'MESSAGE_MANUALLY_CONFIRMED',
    paymentStatus: 'PAID_VERIFIED',
    fulfillmentStatus: 'SALES_REVIEW',
    productsTotalFils: 3500,
    currency: 'JOD',
    deliveryMethod: 'DELIVERY',
    holds: 'ACTIVE',
    holdsUntil: null,
    createdAt: '2026-12-03T10:00:00.000Z',
    items: [],
  };

  function open(
    order: Record<string, unknown>,
    permissions: string[],
    reply: { status: number; body: unknown } = {
      status: 200,
      body: { fulfillmentStatus: 'READY_FOR_DELIVERY' },
    },
  ) {
    const calls = mockApi((url, method) => {
      const path = url.pathname.replace('/api/staff', '');
      if (path === '/auth/session') {
        return { body: { mfaFresh: true } };
      }
      if (path === '/me/permissions') {
        return { body: { permissions } };
      }
      if (path === '/sales/orders') {
        return {
          body: {
            items: [{ ...order, handedAt: '2026-12-03T11:00:00.000Z' }],
            total: 1,
          },
        };
      }
      if (path === '/sales/orders/ST-EEEE-FFFF' && method === 'GET') {
        return {
          body: {
            id: 'x',
            order,
            handedAt: '2026-12-03T11:00:00.000Z',
            salesLinkOpens: { count: 0, lastOpenedAt: null },
          },
        };
      }
      if (method === 'POST' && path.startsWith('/sales/orders/')) {
        return reply;
      }
      return undefined;
    });
    render(<StaffApp />);
    return calls;
  }

  async function detail() {
    fireEvent.click(await screen.findByRole('button', { name: 'Sales queue' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Open ST-EEEE-FFFF' }),
    );
    await screen.findByRole('heading', { name: 'ST-EEEE-FFFF' });
  }

  const SALES = ['orders:read_paid', 'fulfilment:update'];

  it('enables only the next step and asks before recording it', async () => {
    const calls = open(ORDER, SALES);
    await detail();
    await screen.findByRole('heading', { name: 'Actions' });
    expect(screen.getByRole('button', { name: 'Prepared' })).toBeEnabled();
    expect(
      screen.getByRole('button', { name: 'Out to customer' }),
    ).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Arrived' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Prepared' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(calls.requests.filter((r) => r.method === 'POST')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Prepared' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Yes, continue' }),
    );
    expect(
      await screen.findByText('Recorded. Fulfilment: Ready for delivery'),
    ).toBeInTheDocument();
    expect(
      calls.requests.filter((r) => r.method === 'POST').map((r) => r.path),
    ).toEqual(['/api/staff/sales/orders/ST-EEEE-FFFF/prepared']);
  });

  it('records arrival for a delivery order that was handed to delivery', async () => {
    const calls = open({ ...ORDER, fulfillmentStatus: 'HANDED_OFF' }, SALES, {
      status: 200,
      body: { fulfillmentStatus: 'DELIVERED' },
    });
    await detail();
    await screen.findByRole('heading', { name: 'Actions' });
    expect(screen.getByRole('button', { name: 'Prepared' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Arrived' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Yes, continue' }),
    );
    expect(
      await screen.findByText('Recorded. Fulfilment: Delivered'),
    ).toBeInTheDocument();
    expect(
      calls.requests.filter((r) => r.method === 'POST').map((r) => r.path),
    ).toEqual(['/api/staff/sales/orders/ST-EEEE-FFFF/delivered']);
  });

  it('has no arrival step for a pickup order', async () => {
    open(
      {
        ...ORDER,
        deliveryMethod: 'PICKUP',
        fulfillmentStatus: 'READY_FOR_PICKUP',
      },
      SALES,
    );
    await detail();
    await screen.findByRole('heading', { name: 'Actions' });
    expect(
      screen.getByRole('button', { name: 'Out to customer' }),
    ).toBeEnabled();
    expect(
      screen.queryByRole('button', { name: 'Arrived' }),
    ).not.toBeInTheDocument();
  });

  it('explains a step another user already recorded', async () => {
    open(ORDER, SALES, {
      status: 409,
      body: { error: 'conflict', reason: 'wrong_step' },
    });
    await detail();
    fireEvent.click(await screen.findByRole('button', { name: 'Prepared' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Yes, continue' }),
    );
    expect(
      await screen.findByText(
        'Another user already recorded this step, or the order is at a different step. The order was reloaded.',
      ),
    ).toBeInTheDocument();
  });

  it('shows no fulfilment buttons without the permission', async () => {
    open(ORDER, ['orders:read_paid']);
    await detail();
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Actions' }),
      ).not.toBeInTheDocument(),
    );
    expect(
      screen.queryByRole('button', { name: 'Prepared' }),
    ).not.toBeInTheDocument();
  });
});

describe('Late payments to return', () => {
  const ITEM = {
    verificationId: 'v-1',
    orderReference: 'ST-EEEE-FFFF',
    amountFils: 700,
    currency: 'JOD',
    walletCode: 'wallet-1',
    transactionReference: 'TX-LATE-1',
    creditedAt: '2026-12-06T10:00:00.000Z',
    recordedAt: '2026-12-06T10:05:00.000Z',
    returnRequested: false,
  };
  const CLOSED = {
    reference: 'ST-EEEE-FFFF',
    status: 'CLOSED',
    communicationStatus: 'MESSAGE_MANUALLY_CONFIRMED',
    paymentStatus: 'REFUNDED',
    fulfillmentStatus: 'WAITING_FINANCE',
    productsTotalFils: 1200,
    currency: 'JOD',
    deliveryMethod: 'PICKUP',
    holds: 'NONE',
    holdsUntil: null,
    createdAt: '2026-12-03T10:00:00.000Z',
    items: [],
    deadline: null,
  };
  const FINANCE = [
    'orders:read_unpaid',
    'orders:read_paid',
    'payments:verify',
    'refunds:request',
    'refunds:execute',
  ];

  function routes(state: {
    permissions: string[];
    items: (typeof ITEM)[];
    refund?: { status: number; body: unknown };
  }) {
    return (url: URL, method: string) => {
      const path = url.pathname.replace('/api/staff', '');
      if (path === '/auth/session') {
        return { body: { mfaFresh: true } };
      }
      if (path === '/me/permissions') {
        return { body: { permissions: state.permissions } };
      }
      if (path === '/catalog/categories') {
        return { body: { items: [] } };
      }
      if (path === '/catalog/products') {
        return { body: { items: [], total: 0 } };
      }
      if (path === '/finance/orders') {
        return { body: { items: [CLOSED], total: 1 } };
      }
      if (path === '/finance/orders/ST-EEEE-FFFF' && method === 'GET') {
        return { body: { id: 'x', order: CLOSED, deadline: null } };
      }
      if (path === '/finance/wallet-methods') {
        return {
          body: {
            items: [
              {
                code: 'wallet-1',
                nameAr: 'محفظة',
                nameEn: 'Wallet one',
                active: true,
              },
            ],
          },
        };
      }
      if (path === '/late-payments') {
        return { body: { items: state.items } };
      }
      if (path === '/orders/ST-EEEE-FFFF/refunds' && method === 'POST') {
        return (
          state.refund ?? {
            status: 201,
            body: {
              replayed: false,
              refund: { id: 'r-1', status: 'REQUESTED' },
            },
          }
        );
      }
      return undefined;
    };
  }

  async function finance(state: Parameters<typeof routes>[0]) {
    const calls = mockApi(routes(state));
    render(<StaffApp />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Finance inbox' }),
    );
    return calls;
  }

  it('asks before requesting the return of a late payment', async () => {
    const calls = await finance({ permissions: FINANCE, items: [ITEM] });
    const panel = await screen.findByRole('region', {
      name: 'Late payments to return',
    });
    expect(within(panel).getByText('TX-LATE-1')).toBeInTheDocument();
    fireEvent.click(
      within(panel).getByRole('button', { name: 'Request the return' }),
    );
    const ask = await screen.findByRole('group', {
      name: 'Are you sure? Request the return',
    });
    fireEvent.click(within(ask).getByRole('button', { name: 'Cancel' }));
    expect(calls.requests.filter((r) => r.method === 'POST')).toHaveLength(0);
    fireEvent.click(
      within(panel).getByRole('button', { name: 'Request the return' }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Yes, continue' }),
    );
    expect(
      await screen.findByText(
        'Return request created. Approve and send it from Refunds.',
      ),
    ).toBeInTheDocument();
    expect(calls.requests.filter((r) => r.method === 'POST')).toEqual([
      expect.objectContaining({
        path: '/api/staff/orders/ST-EEEE-FFFF/refunds',
        body: {
          requestKey: 'late-v-1',
          reason: 'LATE_PAYMENT',
          amountFils: 700,
          currency: 'JOD',
        },
      }),
    ]);
  });

  it('disables the request once a return was requested', async () => {
    await finance({
      permissions: FINANCE,
      items: [{ ...ITEM, returnRequested: true }],
    });
    expect(
      await screen.findByRole('button', { name: 'Return requested' }),
    ).toBeDisabled();
  });

  it('hides late payments without the refund permission', async () => {
    const calls = await finance({
      permissions: ['orders:read_unpaid', 'orders:read_paid'],
      items: [ITEM],
    });
    await screen.findByRole('button', { name: 'Open ST-EEEE-FFFF' });
    expect(
      screen.queryByRole('region', { name: 'Late payments to return' }),
    ).toBeNull();
    expect(
      calls.requests.some((r) => r.path === '/api/staff/late-payments'),
    ).toBe(false);
  });

  it('lets Finance record a late payment on a closed order', async () => {
    await finance({ permissions: FINANCE, items: [] });
    fireEvent.click(
      await screen.findByRole('button', { name: 'Open ST-EEEE-FFFF' }),
    );
    const form = await screen.findByRole('form', {
      name: 'Record a late payment to return',
    });
    expect(
      within(form).getByRole('button', {
        name: 'Record a late payment to return',
      }),
    ).toBeEnabled();
    expect(
      screen.getByRole('button', { name: 'WhatsApp message received' }),
    ).toBeDisabled();
  });
});

describe('Delete a product from the list', () => {
  const GONE = {
    ...PRODUCT,
    id: 'p2',
    slug: 'old',
    nameEn: 'Old',
    status: 'ARCHIVED',
  };
  type State = {
    items: (typeof PRODUCT)[];
    archive: { status?: number; body: unknown };
    stepUp: boolean;
  };

  function routes(state: State, permissions?: string[]) {
    return (url: URL, method: string) => {
      const path = url.pathname.replace('/api/staff', '');
      if (path === '/auth/session') {
        return {
          body: {
            mfaFresh: true,
            ...(permissions === undefined ? {} : { permissions }),
          },
        };
      }
      if (path === '/catalog/categories') {
        return { body: { items: [CATEGORY] } };
      }
      if (path === '/catalog/products' && method === 'GET') {
        const wanted = url.searchParams.get('status');
        const items = state.items.filter(
          (i) => wanted === null || i.status === wanted,
        );
        return { body: { items, total: items.length } };
      }
      if (path === '/catalog/products/p1/archive' && method === 'POST') {
        if (state.stepUp) {
          return { status: 403, body: { error: 'step_up_required' } };
        }
        if (state.archive.status === undefined) {
          state.items = state.items.map((i) =>
            i.id === 'p1' ? { ...i, status: 'ARCHIVED' } : i,
          );
        }
        return state.archive;
      }
      if (path === '/auth/step-up') {
        state.stepUp = false;
        return { body: { mfaFresh: true } };
      }
      return undefined;
    };
  }
  const fresh = (): State => ({
    items: [PRODUCT, GONE],
    archive: { body: { ...PRODUCT, status: 'ARCHIVED' } },
    stepUp: false,
  });

  it('puts a Delete button on active rows only and calls the other status Deleted', async () => {
    mockApi(routes(fresh()));
    render(<StaffApp />);
    expect(
      await screen.findByRole('button', { name: 'Delete Tea' }),
    ).toHaveClass('danger');
    expect(
      screen.queryByRole('button', { name: 'Delete Old' }),
    ).not.toBeInTheDocument();
    const old = screen.getByText('Old').closest('tr');
    expect(old).not.toBeNull();
    expect(within(old as HTMLElement).getByText('Deleted')).toBeVisible();
    expect(
      within(screen.getByLabelText('Status')).getByRole('option', {
        name: 'Deleted',
      }),
    ).toHaveValue('ARCHIVED');
  });

  it('asks with the product name and changes nothing on No', async () => {
    const calls = mockApi(routes(fresh()));
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Tea' }));
    expect(
      screen.getByText('Are you sure? Delete "Tea" from the store'),
    ).toBeInTheDocument();
    expect(calls.requests.some((r) => r.method !== 'GET')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText(/Are you sure/)).not.toBeInTheDocument();
    expect(calls.requests.some((r) => r.method !== 'GET')).toBe(false);
  });

  it('archives on Yes, never erases, and reloads the list', async () => {
    const state = fresh();
    const calls = mockApi(routes(state));
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Tea' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, continue' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      '"Tea" was deleted. Choose Deleted in the status filter to restore it.',
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Delete Tea' }),
      ).not.toBeInTheDocument(),
    );
    const writes = calls.requests.filter((r) => r.method !== 'GET');
    expect(writes.map((r) => `${r.method} ${r.path}`)).toEqual([
      'POST /api/staff/catalog/products/p1/archive',
    ]);
    expect(writes[0]?.body).toEqual({});
    expect(calls.requests.some((r) => r.method === 'DELETE')).toBe(false);
  });

  it('explains why a product with an open order or a reservation stays', async () => {
    for (const [reason, text] of [
      ['has_open_order', 'This product is in an open order'],
      ['has_open_reservation', 'This product has a stock reservation'],
    ] as const) {
      const state = fresh();
      state.archive = { status: 409, body: { error: 'conflict', reason } };
      mockApi(routes(state));
      render(<StaffApp />);
      fireEvent.click(
        await screen.findByRole('button', { name: 'Delete Tea' }),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Yes, continue' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(text);
      expect(screen.getByRole('button', { name: 'Delete Tea' })).toBeVisible();
      cleanup();
    }
  });

  it('asks for a fresh code, then repeats the delete', async () => {
    const state = fresh();
    state.stepUp = true;
    const calls = mockApi(routes(state));
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Tea' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, continue' }));
    fireEvent.change(await screen.findByLabelText('Authenticator code'), {
      target: { value: '654321' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() =>
      expect(
        calls.requests.filter(
          (r) => r.method === 'POST' && r.path.endsWith('/archive'),
        ),
      ).toHaveLength(2),
    );
  });

  it('lists the deleted products through the status filter', async () => {
    const calls = mockApi(routes(fresh()));
    render(<StaffApp />);
    await screen.findByRole('button', { name: 'Delete Tea' });
    fireEvent.change(screen.getByLabelText('Status'), {
      target: { value: 'ARCHIVED' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('Old')).toBeInTheDocument();
    expect(screen.queryByText('Tea')).not.toBeInTheDocument();
    expect(calls.requests.some((r) => r.path.includes('status=ARCHIVED'))).toBe(
      true,
    );
    expect(
      screen.queryByRole('button', { name: /^Delete / }),
    ).not.toBeInTheDocument();
  });

  it('shows the button and the texts in Arabic', async () => {
    const state = fresh();
    state.items = [{ ...PRODUCT, nameAr: 'شاي' }];
    mockApi(routes(state));
    render(
      <StaffLocaleProvider start="ar">
        <StaffApp />
      </StaffLocaleProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'حذف شاي' }));
    expect(
      screen.getByText('هل أنت متأكد؟ حذف «شاي» من المتجر'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'نعم، تابع' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'تم حذف «شاي». اختر «محذوف» في فلتر الحالة لاسترجاعه.',
    );
    expect(
      within(screen.getByLabelText('الحالة')).getByRole('option', {
        name: 'محذوف',
      }),
    ).toBeInTheDocument();
    window.localStorage.removeItem('store.staff.locale');
  });

  it('shows no products screen and no Delete button without the catalog permission', async () => {
    mockApi(routes(fresh(), ['orders:read_paid']));
    render(<StaffApp />);
    await screen.findByRole('navigation', { name: 'Sections' });
    expect(
      screen.queryByRole('button', { name: 'Catalog' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^Delete / }),
    ).not.toBeInTheDocument();
    cleanup();
    mockApi(routes(fresh(), ['catalog:edit']));
    render(<StaffApp />);
    expect(
      await screen.findByRole('button', { name: 'Delete Tea' }),
    ).toBeVisible();
  });
});

describe('Create a whole product and manage photos and stock', () => {
  type State = {
    failImage: number;
    failStock: number;
    deny: boolean;
    stepUp: boolean;
    noStore: boolean;
    stock: { items: unknown[] };
  };
  beforeEach(() => {
    URL.createObjectURL = () => 'blob:preview';
    URL.revokeObjectURL = () => undefined;
  });
  const NEW = { ...PRODUCT, id: 'p9', slug: 'new-tea', nameEn: 'New tea' };
  const NEWV = {
    ...VARIANT,
    id: 'v9',
    productId: 'p9',
    sku: 'NEW-1',
    attributes: {},
  };

  function routes(state: State) {
    return (url: URL, method: string) => {
      const path = url.pathname.replace('/api/staff', '');
      if (path === '/auth/session') {
        return { body: { mfaFresh: true } };
      }
      if (path === '/catalog/categories') {
        return { body: { items: [CATEGORY] } };
      }
      if (path === '/catalog/products' && method === 'GET') {
        return { body: { items: [PRODUCT], total: 1 } };
      }
      if (path === '/catalog/quick-products') {
        if (state.stepUp) {
          state.stepUp = false;
          return { status: 403, body: { error: 'step_up_required' } };
        }
        if (state.deny) {
          return {
            status: 409,
            body: { error: 'conflict', reason: 'no_location_grant' },
          };
        }
        return {
          status: 201,
          body: { id: 'p9', variantId: 'v9', slug: 'new-tea', sku: 'TEA-0001' },
        };
      }
      if (path === '/catalog/products/p9/variants') {
        return { status: 201, body: NEWV };
      }
      if (path === '/catalog/products/p9' && method === 'GET') {
        return { body: { ...NEW, variants: [NEWV] } };
      }
      if (path === '/catalog/products/p1' && method === 'GET') {
        return { body: { ...PRODUCT, variants: [VARIANT] } };
      }
      if (path === '/warehouses') {
        return {
          body: {
            items: [
              {
                status: 'ACTIVE',
                locations: [{ id: 'l1', code: 'A1', status: 'ACTIVE' }],
              },
            ],
          },
        };
      }
      if (path === '/inventory/movements') {
        if (state.deny) {
          return { status: 403, body: { error: 'forbidden' } };
        }
        if (state.failStock > 0) {
          state.failStock -= 1;
          return { status: 500, body: { error: 'boom' } };
        }
        return { status: 201, body: {} };
      }
      if (path === '/inventory') {
        return { body: state.stock };
      }
      if (path.endsWith('/images') && method === 'POST') {
        if (state.noStore) {
          return { status: 503, body: { error: 'images_unavailable' } };
        }
        if (state.failImage > 0) {
          state.failImage -= 1;
          return { status: 500, body: { error: 'boom' } };
        }
        return { status: 201, body: {} };
      }
      if (path.endsWith('/images')) {
        return {
          body: {
            items: [
              { id: 'i1', variantId: null, position: 0, scanStatus: 'CLEAN' },
            ],
          },
        };
      }
      if (path.endsWith('/prices') && method === 'GET') {
        return { body: { items: [] } };
      }
      if (path.endsWith('/prices')) {
        if (state.stepUp) {
          return { status: 403, body: { error: 'step_up_required' } };
        }
        return { status: 201, body: {} };
      }
      return undefined;
    };
  }
  const fresh = (): State => ({
    failImage: 0,
    failStock: 0,
    deny: false,
    stepUp: false,
    noStore: false,
    stock: { items: [] },
  });
  const png = () => new File(['abc'], 'a.png', { type: 'image/png' });

  async function fill(image = true) {
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'New product' }));
    await screen.findByRole('form', { name: 'Product' });
    fireEvent.change(screen.getByLabelText('Category'), {
      target: { value: 'c1' },
    });
    for (const [label, value] of [
      ['Name (English)', 'New tea'],
      ['Name (Arabic)', 'شاي'],
      ['Price (JOD)', '2.500'],
      ['Quantity in stock', '7'],
    ] as const) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    if (image) {
      fireEvent.change(screen.getByLabelText(/Photo \(PNG/), {
        target: { files: [png()] },
      });
    }
  }
  const save = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  const posts = (calls: {
    requests: { method: string; path: string; body: unknown }[];
  }) => calls.requests.filter((r) => r.method === 'POST').map((r) => r.path);

  it('saves the whole product with one call and then the photo', async () => {
    const calls = mockApi(routes(fresh()));
    await fill();
    expect(screen.queryByLabelText('SKU')).toBeNull();
    expect(screen.queryByLabelText('Slug')).toBeNull();
    expect(screen.queryByLabelText('Fulfillment')).toBeNull();
    save();
    await screen.findByRole('heading', { name: 'New tea' });
    expect(
      await screen.findByText(
        'Saved as a draft. Press Publish to put the product in the store.',
      ),
    ).toBeInTheDocument();
    expect(posts(calls)).toEqual([
      '/api/staff/catalog/quick-products',
      '/api/staff/catalog/products/p9/images',
    ]);
    const sent = calls.requests.find((r) => r.path.endsWith('/quick-products'));
    expect(sent?.body).toMatchObject({
      categoryId: 'c1',
      nameAr: 'شاي',
      nameEn: 'New tea',
      descriptionAr: '',
      descriptionEn: '',
      amountFils: 2500,
      quantity: 7,
    });
    expect(sent?.body).toMatchObject({
      requestKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
  });

  it('keeps the product and says how to add the photo when the photo fails', async () => {
    const state = fresh();
    state.failImage = 1;
    const calls = mockApi(routes(state));
    await fill();
    save();
    expect(
      await screen.findByText(
        /saved and in the store, but the photo did not upload/,
      ),
    ).toBeInTheDocument();
    await screen.findByRole('heading', { name: 'New tea' });
    expect(
      posts(calls).filter((p) => p.endsWith('/quick-products')),
    ).toHaveLength(1);
  });

  it('says photo storage is not set up when the photo cannot be kept', async () => {
    const state = fresh();
    state.noStore = true;
    mockApi(routes(state));
    await fill();
    save();
    expect(
      await screen.findByText(/Photo storage is not set up/),
    ).toBeInTheDocument();
  });

  it('explains a missing location grant and stays on the form', async () => {
    const state = fresh();
    state.deny = true;
    mockApi(routes(state));
    await fill(false);
    save();
    expect(
      await screen.findByText(/no access to this stock location/),
    ).toBeInTheDocument();
    expect(screen.getByRole('form', { name: 'Product' })).toBeInTheDocument();
  });

  it('asks for the code once and sends the same save again', async () => {
    const state = fresh();
    state.stepUp = true;
    const calls = mockApi((url, method) => {
      const path = url.pathname.replace('/api/staff', '');
      if (path === '/auth/step-up') {
        return { body: { ok: true } };
      }
      return routes(state)(url, method);
    });
    await fill(false);
    save();
    const code = await screen.findByLabelText('Authenticator code');
    fireEvent.change(code, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await screen.findByRole('heading', { name: 'New tea' });
    const sends = calls.requests.filter((r) =>
      r.path.endsWith('/quick-products'),
    );
    expect(sends).toHaveLength(2);
    expect(sends[0]?.body).toEqual(sends[1]?.body);
  });

  it('shows nothing missing for a finished product', async () => {
    const state = fresh();
    const base = routes(state);
    mockApi((url, method) => {
      const path = url.pathname.replace('/api/staff', '');
      if (path === '/variants/v1/prices' && method === 'GET') {
        return {
          body: {
            items: [
              {
                id: 'x',
                amountFils: 1000,
                currency: 'JOD',
                validFrom: 'now',
                current: true,
              },
            ],
          },
        };
      }
      if (path === '/inventory') {
        return {
          body: {
            items: [
              {
                locationId: 'l1',
                locationCode: 'A1',
                onHand: 5,
                reserved: 0,
                available: 5,
              },
            ],
          },
        };
      }
      return base(url, method);
    });
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Tea' }));
    await screen.findByText('Photo 1: Ready');
    await screen.findByText(/On hand 5/);
    expect(screen.queryByRole('region', { name: /Not finished/ })).toBeNull();
  });

  it('lists what a product lacks and explains dropshipping, with a way to change the mode', async () => {
    const state = fresh();
    const base = routes(state);
    const calls = mockApi((url, method) => {
      const path = url.pathname.replace('/api/staff', '');
      if (path === '/catalog/products/p1' && method === 'GET') {
        return {
          body: {
            ...PRODUCT,
            variants: [{ ...VARIANT, fulfillmentMode: 'DROPSHIPPING' }],
          },
        };
      }
      if (path === '/catalog/variants/v1' && method === 'PATCH') {
        return { body: VARIANT };
      }
      if (path === '/catalog/products/p1/images' && method === 'GET') {
        return { body: { items: [] } };
      }
      return base(url, method);
    });
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Tea' }));
    const panel = await screen.findByRole('region', { name: /Not finished/ });
    expect(panel).toHaveTextContent('Item TEA-1 has no price');
    expect(panel).not.toHaveTextContent('no stock');
    expect(panel).toHaveTextContent('The product has no photo');
    expect(
      await screen.findByText(
        /holds no stock and sells only with a supplier offer/,
      ),
    ).toBeInTheDocument();
    const form = screen.getByRole('form', { name: 'Mode for TEA-1' });
    fireEvent.change(within(form).getByLabelText('Fulfillment'), {
      target: { value: 'WAREHOUSE' },
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Save mode' }));
    await screen.findByText('Mode saved.');
    const patch = calls.requests.find(
      (r) => r.method === 'PATCH' && r.path.endsWith('/variants/v1'),
    );
    expect(patch?.body).toMatchObject({ fulfillmentMode: 'WAREHOUSE' });
  });

  it('says all items are archived instead of asking for a new one', async () => {
    const base = routes(fresh());
    mockApi((url, method) => {
      const path = url.pathname.replace('/api/staff', '');
      if (path === '/catalog/products/p1' && method === 'GET') {
        return {
          body: {
            ...PRODUCT,
            variants: [{ ...VARIANT, status: 'ARCHIVED' }],
          },
        };
      }
      return base(url, method);
    });
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Tea' }));
    const panel = await screen.findByRole('region', { name: /Not finished/ });
    expect(panel).toHaveTextContent('All items of this product are archived');
    expect(panel).not.toHaveTextContent('Add an item below');
  });

  it('warns after restoring a product whose items are still archived', async () => {
    const base = routes(fresh());
    const calls = mockApi((url, method) => {
      const path = url.pathname.replace('/api/staff', '');
      if (path === '/catalog/products/p1' && method === 'GET') {
        return {
          body: {
            ...PRODUCT,
            status: 'ARCHIVED',
            variants: [{ ...VARIANT, status: 'ARCHIVED' }],
          },
        };
      }
      if (path === '/catalog/products/p1/restore') {
        return { body: PRODUCT };
      }
      return base(url, method);
    });
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Tea' }));
    await screen.findByRole('heading', { name: 'Tea' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Restore' })[0]!);
    expect(
      await screen.findByText(/items are still archived/),
    ).toBeInTheDocument();
    expect(calls.requests.some((r) => r.path.endsWith('/p1/restore'))).toBe(
      true,
    );
  });

  it('refuses a bad price and a wrong file type without calling the server', async () => {
    const calls = mockApi(routes(fresh()));
    await fill(false);
    fireEvent.change(screen.getByLabelText('Price (JOD)'), {
      target: { value: 'abc' },
    });
    save();
    expect(await screen.findByText(/Enter a price with/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Photo \(PNG/), {
      target: {
        files: [new File(['x'], 'a.gif', { type: 'image/gif' })],
      },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Choose a PNG or JPEG file.',
    );
    expect(posts(calls)).toEqual([]);
  });

  it('uploads a photo for an existing product', async () => {
    const calls = mockApi(routes(fresh()));
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Tea' }));
    const form = await screen.findByRole('form', { name: 'Upload a photo' });
    expect(await screen.findByText('Photo 1: Ready')).toBeInTheDocument();
    fireEvent.change(within(form).getByLabelText(/Photo \(PNG/), {
      target: { files: [png()] },
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Upload photo' }));
    await screen.findByText('Photo uploaded.');
    const sent = calls.requests.find(
      (r) => r.path.endsWith('/p1/images') && r.method === 'POST',
    );
    expect(sent?.body).toMatchObject({ variantId: null });
  });

  it('changes the stock and keeps the same key when the same change is repeated', async () => {
    const state = fresh();
    state.failStock = 1;
    const calls = mockApi(routes(state));
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Tea' }));
    const form = await screen.findByRole('form', { name: 'Stock for TEA-1' });
    fireEvent.change(within(form).getByLabelText('Change by (+ or -)'), {
      target: { value: '-3' },
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Save stock' }));
    await screen.findByRole('alert').catch(() => null);
    await waitFor(() =>
      expect(
        calls.requests.filter((r) => r.path.endsWith('/movements')),
      ).toHaveLength(1),
    );
    fireEvent.click(within(form).getByRole('button', { name: 'Save stock' }));
    await screen.findByText('Stock saved.');
    const moves = calls.requests
      .filter((r) => r.path.endsWith('/movements'))
      .map(
        (r) =>
          r.body as { operationKey: string; delta: number; reason: string },
      );
    expect(moves).toHaveLength(2);
    expect(moves[0]?.operationKey).toBe(moves[1]?.operationKey);
    expect(moves[1]).toMatchObject({ delta: -3, reason: 'ADJUSTMENT' });
    fireEvent.change(within(form).getByLabelText('Change by (+ or -)'), {
      target: { value: '0' },
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Save stock' }));
    expect(
      await screen.findByText(/whole number that is not zero/),
    ).toBeInTheDocument();
  });
});

describe('draft products', () => {
  type Mock = {
    status: string;
    publish: 'ok' | 'no_price';
    price: boolean;
    photo?: boolean;
  };

  function routes(state: Mock) {
    return (url: URL, method: string) => {
      const path = url.pathname.replace('/api/staff', '');
      if (path === '/auth/session') {
        return { body: { mfaFresh: false } };
      }
      if (path === '/catalog/categories') {
        return { body: { items: [CATEGORY] } };
      }
      const product = { ...PRODUCT, status: state.status };
      if (path === '/catalog/products' && method === 'GET') {
        return { body: { items: [product], total: 1 } };
      }
      if (path === '/catalog/products/p1' && method === 'GET') {
        return { body: { ...product, variants: [VARIANT] } };
      }
      if (path === '/catalog/products/p1/publish' && method === 'POST') {
        if (state.publish === 'no_price') {
          return {
            status: 409,
            body: { error: 'conflict', reason: 'no_price' },
          };
        }
        state.status = 'ACTIVE';
        return { body: { ...PRODUCT, status: 'ACTIVE' } };
      }
      if (path === '/catalog/products/p1/images') {
        return {
          body: {
            items: state.photo
              ? [
                  {
                    id: 'i1',
                    variantId: null,
                    position: 0,
                    scanStatus: 'CLEAN',
                  },
                ]
              : [],
          },
        };
      }
      if (path === '/variants/v1/prices' && method === 'GET') {
        return {
          body: {
            items: state.price
              ? [
                  {
                    id: 'x',
                    amountFils: 1000,
                    currency: 'JOD',
                    validFrom: 'now',
                    current: true,
                  },
                ]
              : [],
          },
        };
      }
      if (path === '/inventory') {
        return {
          body: {
            items: [
              {
                locationId: 'l1',
                locationCode: 'A1',
                onHand: 5,
                reserved: 0,
                available: 5,
              },
            ],
          },
        };
      }
      return undefined;
    };
  }

  async function open() {
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Tea' }));
    await screen.findByText('TEA-1');
  }

  it('shows a draft with a Publish button and says what is missing', async () => {
    mockApi(routes({ status: 'DRAFT', publish: 'ok', price: false }));
    await open();
    expect(screen.getByText('Status: Draft')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish' })).toBeInTheDocument();
    const panel = await screen.findByRole('region', { name: /^Draft:/ });
    expect(within(panel).getByText(/TEA-1 has no price/)).toBeInTheDocument();
  });

  it('says the draft is ready when nothing is missing', async () => {
    mockApi(
      routes({ status: 'DRAFT', publish: 'ok', price: true, photo: true }),
    );
    await open();
    const panel = await screen.findByRole('region', { name: /^Draft:/ });
    expect(
      within(panel).getByText(
        'Ready. Press Publish to put the product in the store.',
      ),
    ).toBeInTheDocument();
    expect(within(panel).queryByRole('listitem')).toBeNull();
  });

  it('lists the missing photo as a note, not a blocker', async () => {
    mockApi(routes({ status: 'DRAFT', publish: 'ok', price: true }));
    await open();
    const panel = await screen.findByRole('region', { name: /^Draft:/ });
    expect(within(panel).getByText(/no photo/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled();
  });

  it('publishes with an empty JSON body and shows the result', async () => {
    const calls = mockApi(
      routes({ status: 'DRAFT', publish: 'ok', price: true }),
    );
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Published. The product is now in the store.',
    );
    const sent = calls.requests.find((r) => r.path.endsWith('/publish'));
    expect(sent?.method).toBe('POST');
    expect(sent?.body).toEqual({});
    expect(sent?.init.headers).toMatchObject({
      'Content-Type': 'application/json',
    });
    await screen.findByText('Status: Active');
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
  });

  it('explains a refused publish in plain words with no code', async () => {
    mockApi(routes({ status: 'DRAFT', publish: 'no_price', price: false }));
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    const note = await screen.findByRole('status');
    expect(note).toHaveTextContent(
      'No active item has a price yet. Set a price on an item, then publish.',
    );
    expect(note.textContent).not.toMatch(/no_price/);
    expect(screen.getByText('Status: Draft')).toBeInTheDocument();
  });

  it('has no Publish button for a published product', async () => {
    mockApi(routes({ status: 'ACTIVE', publish: 'ok', price: true }));
    await open();
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
  });

  it('lists drafts, filters by Draft and offers Delete on them', async () => {
    const calls = mockApi(
      routes({ status: 'DRAFT', publish: 'ok', price: true }),
    );
    render(<StaffApp />);
    await screen.findByRole('button', { name: 'Open Tea' });
    expect(
      screen.getByRole('button', { name: 'Delete Tea' }),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('row', { name: /Tea/ })).getByText('Draft'),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Status'), {
      target: { value: 'DRAFT' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() =>
      expect(calls.requests.some((r) => r.path.includes('status=DRAFT'))).toBe(
        true,
      ),
    );
  });
});
