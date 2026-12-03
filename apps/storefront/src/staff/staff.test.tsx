import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { mockApi } from '../test/render';
import { parseAttributes, showAttributes } from './attributes';
import { parseKwd, showKwd } from './money';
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

describe('money and attribute helpers', () => {
  it('parses KWD text into whole fils and rejects bad text', () => {
    expect(parseKwd('1.250')).toBe(1250);
    expect(parseKwd('2')).toBe(2000);
    expect(parseKwd('0.5')).toBe(500);
    expect(parseKwd('0')).toBeNull();
    expect(parseKwd('1.2345')).toBeNull();
    expect(parseKwd('-1')).toBeNull();
    expect(parseKwd('1e3')).toBeNull();
    expect(parseKwd('')).toBeNull();
  });

  it('shows fils as KWD with three decimals', () => {
    expect(showKwd(1250)).toBe('1.250 KWD');
    expect(showKwd(5)).toBe('0.005 KWD');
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
              { id: 'x', amountFils: 1250, validFrom: 'z', current: true },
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
    expect(await screen.findByText(/1\.250 KWD/)).toBeInTheDocument();
    expect(
      screen.getByRole('form', { name: 'Attributes for TEA-1' }),
    ).toBeInTheDocument();
  });

  it('asks for a fresh code, then repeats the price change', async () => {
    const calls = mockApi(routes({ erase: 'DELETED', stepUp: true }));
    await open();
    fireEvent.change(screen.getByLabelText('New price (KWD)'), {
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
    expect(sent.at(-1)?.body).toEqual({ amountFils: 2000 });
  });

  it('refuses a bad price without calling the server', async () => {
    const calls = mockApi(routes({ erase: 'DELETED', stepUp: false }));
    await open();
    fireEvent.change(screen.getByLabelText('New price (KWD)'), {
      target: { value: '1.2345' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save price' }));
    expect(await screen.findByRole('status')).toHaveTextContent('KWD');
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
    reference: 'KW-AAAA-BBBB',
    status: 'OPEN',
    paymentStatus: 'AWAITING_WALLET_INSTRUCTIONS',
    productsTotalFils: 3500,
    currency: 'KWD',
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
    if (path === '/finance/orders/KW-AAAA-BBBB') {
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
    expect(await screen.findByText('KW-AAAA-BBBB')).toBeInTheDocument();
    expect(screen.getByText('3.500 KWD')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open KW-AAAA-BBBB' }));
    expect(await screen.findByText('TEA-1')).toBeInTheDocument();
    expect(screen.getByText('ACTIVE')).toBeInTheDocument();
    expect(calls.requests.every((r) => r.method === 'GET')).toBe(true);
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
