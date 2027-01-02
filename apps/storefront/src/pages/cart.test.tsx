import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import {
  authApi,
  type Cart,
  type CartLine,
  type ProductDetail,
  type Session,
} from '../api';
import { formatMoney } from '../i18n/money';
import { parseRoute, safeNext } from '../router';
import { mockApi, renderAt } from '../test/render';

const DETAIL: ProductDetail = {
  currency: 'JOD',
  slug: 'arabic-coffee',
  nameAr: 'قهوة عربية',
  nameEn: 'Arabic coffee',
  descriptionAr: 'بن',
  descriptionEn: 'Beans',
  category: { slug: 'coffee', nameAr: 'قهوة', nameEn: 'Coffee' },
  images: [],
  variants: [
    {
      id: 'v1',
      attributes: { size: '250g' },
      priceFils: 1250,
      available: true,
    },
    {
      id: 'v2',
      attributes: { size: '1kg' },
      priceFils: 4500,
      available: false,
    },
  ],
};

const PRICES: Record<string, number> = { v1: 1250, v3: 700 };

type World = {
  session: Session | null;
  lines: Map<string, number>;
  dead: Set<string>;
  refuse?: { status: number; error: string };
  codeOk: boolean;
  hold?: Promise<void>;
};

function cartOf(world: World): Cart {
  const lines: CartLine[] = [...world.lines].map(([id, quantity]) => {
    const dead = world.dead.has(id);
    const unit = dead ? null : (PRICES[id] ?? 100);
    return {
      variantId: id,
      productSlug: 'arabic-coffee',
      nameAr: id === 'v3' ? 'هيل' : 'قهوة عربية',
      nameEn: id === 'v3' ? 'Cardamom' : 'Arabic coffee',
      attributes: { size: id },
      quantity,
      unitPriceFils: unit,
      lineTotalFils: unit === null ? null : unit * quantity,
      purchasable: !dead,
    };
  });
  return {
    lines,
    subtotalFils: lines.reduce((s, l) => s + (l.lineTotalFils ?? 0), 0),
    currency: 'JOD' as const,
    itemCount: lines.reduce((s, l) => s + (l.purchasable ? l.quantity : 0), 0),
  };
}

function world(start: Partial<World> = {}) {
  const w: World = {
    session: null,
    lines: new Map(),
    dead: new Set(),
    codeOk: true,
    ...start,
  };
  const calls = mockApi((url, method, body) => {
    const path = url.pathname;
    if (path === '/api/auth/session') {
      return w.session === null
        ? { status: 401, body: { error: 'not_signed_in' } }
        : { body: w.session };
    }
    if (path === '/api/cart' && method === 'GET') {
      return { body: cartOf(w) };
    }
    const item = /^\/api\/cart\/items\/(\w+)$/.exec(path);
    if (item?.[1] !== undefined) {
      if (w.refuse !== undefined) {
        return { status: w.refuse.status, body: { error: w.refuse.error } };
      }
      const quantity =
        method === 'DELETE' ? 0 : (body as { quantity: number }).quantity;
      if (quantity === 0) {
        w.lines.delete(item[1]);
      } else {
        w.lines.set(item[1], quantity);
      }
      return { body: cartOf(w), wait: method === 'PUT' ? w.hold : undefined };
    }
    if (path === '/api/catalog/products/arabic-coffee') {
      return { body: DETAIL };
    }
    if (
      path === '/api/auth/otp/request' ||
      path === '/api/auth/phone/request'
    ) {
      return w.refuse !== undefined
        ? { status: w.refuse.status, body: { error: w.refuse.error } }
        : { status: 202, body: { status: 'sent' } };
    }
    if (path === '/api/auth/otp/verify' || path === '/api/auth/phone/verify') {
      if (w.refuse !== undefined) {
        return { status: w.refuse.status, body: { error: w.refuse.error } };
      }
      if (!w.codeOk) {
        return { status: 401, body: { error: 'invalid_code' } };
      }
      w.session = {
        audience: 'CUSTOMER',
        authStrength: 'PHONE_OTP',
        phoneVerified: true,
      };
      return {
        body: path.endsWith('otp/verify')
          ? { signedIn: true }
          : { phoneVerified: true },
      };
    }
    if (path === '/api/auth/sign-out') {
      w.session = null;
      w.lines.clear();
      return { status: 204, body: null };
    }
    return undefined;
  });
  return { w, calls };
}

describe('api client', () => {
  it('accepts an empty 204 answer', async () => {
    world({
      session: {
        audience: 'CUSTOMER',
        authStrength: 'PHONE_OTP',
        phoneVerified: true,
      },
    });
    await expect(authApi.signOut()).resolves.toBeUndefined();
  });
});

describe('safe next path', () => {
  it('keeps internal paths and refuses anything that could leave the site', () => {
    expect(safeNext('/checkout')).toBe('/checkout');
    for (const bad of [
      '//evil.test',
      'https://evil.test',
      '/\\evil.test',
      'checkout',
      null,
      '/a\u0000b',
      `/${'x'.repeat(200)}`,
    ]) {
      expect(safeNext(bad)).toBe('/');
    }
    expect(parseRoute('/sign-in', '?next=%2F%2Fevil.test')).toEqual({
      name: 'signIn',
      next: '/',
    });
    expect(parseRoute('/verify-phone', '?next=%2Fcheckout')).toEqual({
      name: 'verifyPhone',
      next: '/checkout',
    });
  });
});

describe('adding to the cart', () => {
  it('adds the chosen quantity, caps at 10 and updates the header count', async () => {
    const { calls } = world();
    renderAt('/p/arabic-coffee');
    const add = await screen.findByRole('button', { name: 'أضف إلى السلة' });
    const more = screen.getByRole('button', { name: 'زيادة كمية قهوة عربية' });
    const less = screen.getByRole('button', { name: 'تقليل كمية قهوة عربية' });
    expect(
      screen.getByRole('group', { name: 'كمية قهوة عربية' }),
    ).toHaveTextContent('1');
    expect(less).toBeDisabled();
    fireEvent.click(more);
    expect(less).toBeEnabled();
    fireEvent.click(add);
    expect(await screen.findByText('أُضيفت إلى السلة.')).toBeInTheDocument();
    expect(screen.getByTestId('notice')).toHaveClass('text-success');
    expect(screen.getByTestId('notice-icon')).toHaveTextContent('✓');
    expect(screen.getByRole('link', { name: 'السلة (2)' })).toBeInTheDocument();
    expect(screen.getByTestId('cart-count')).toHaveTextContent('2');
    for (let i = 0; i < 7; i += 1) {
      fireEvent.click(more);
    }
    expect(
      screen.getByRole('group', { name: 'كمية قهوة عربية' }),
    ).toHaveTextContent('9');
    fireEvent.click(more);
    expect(more).toBeDisabled();
    fireEvent.click(less);
    fireEvent.click(screen.getByRole('button', { name: 'أضف إلى السلة' }));
    expect(
      await screen.findByRole('link', { name: 'السلة (10)' }),
    ).toBeInTheDocument();
    const puts = calls.requests.filter((r) => r.method === 'PUT');
    expect(puts.map((r) => [r.path, r.body])).toEqual([
      ['/api/cart/items/v1', { quantity: 2 }],
      ['/api/cart/items/v1', { quantity: 10 }],
    ]);
    expect(puts[0]?.init.headers).toMatchObject({
      'Content-Type': 'application/json',
    });
    expect(puts[0]?.init.credentials).toBe('same-origin');
  });

  it('explains a refusal and offers no button for an unavailable option', async () => {
    const { w } = world({
      refuse: { status: 409, error: 'quantity_unavailable' },
    });
    renderAt('/p/arabic-coffee');
    fireEvent.click(
      await screen.findByRole('button', { name: 'أضف إلى السلة' }),
    );
    expect(
      await screen.findByText('الكمية المطلوبة غير متوفرة.'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('notice')).toHaveClass('text-coral');
    expect(screen.getByTestId('notice')).not.toHaveClass('text-success');
    expect(screen.getByTestId('notice-icon')).toHaveTextContent('⚠');
    w.refuse = undefined;
    fireEvent.click(screen.getByRole('radio', { name: '1kg' }));
    expect(screen.queryByRole('button', { name: 'أضف إلى السلة' })).toBeNull();
  });
});

describe('add button while busy', () => {
  it('is disabled and marked busy until the cart answers', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    world({ hold: gate });
    renderAt('/p/arabic-coffee');
    const add = await screen.findByRole('button', { name: 'أضف إلى السلة' });
    expect(add).toHaveAttribute('aria-busy', 'false');
    fireEvent.click(add);
    await waitFor(() => expect(add).toBeDisabled());
    expect(add).toHaveAttribute('aria-busy', 'true');
    release();
    await waitFor(() => expect(add).toBeEnabled());
    expect(add).toHaveAttribute('aria-busy', 'false');
  });
});

describe('cart page', () => {
  it('shows lines, totals and lines no longer for sale, and changes quantities', async () => {
    const { calls } = world({
      lines: new Map([
        ['v1', 2],
        ['v3', 1],
      ]),
      dead: new Set(['v3']),
    });
    renderAt('/cart', 'en');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Shopping cart' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('No longer for sale')).toBeInTheDocument();
    expect(
      screen.queryByRole('group', { name: 'Quantity of Cardamom' }),
    ).toBeNull();
    const summary = screen.getByTestId('summary');
    expect(within(summary).getByTestId('price').textContent).toBe(
      formatMoney(2500, 'JOD', 'en'),
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Increase quantity of Arabic coffee',
      }),
    );
    await waitFor(() =>
      expect(within(summary).getByTestId('price').textContent).toBe(
        formatMoney(3750, 'JOD', 'en'),
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove Cardamom' }));
    await waitFor(() =>
      expect(screen.queryByText('No longer for sale')).toBeNull(),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove Arabic coffee' }),
    );
    expect(await screen.findByText('Your cart is empty.')).toBeInTheDocument();
    expect(
      calls.requests
        .filter((r) => r.method !== 'GET')
        .map((r) => [r.method, r.path, r.body]),
    ).toEqual([
      ['PUT', '/api/cart/items/v1', { quantity: 3 }],
      ['DELETE', '/api/cart/items/v3', {}],
      ['DELETE', '/api/cart/items/v1', {}],
    ]);
  });

  it('steps the quantity down and stops at the limits', async () => {
    const { calls } = world({ lines: new Map([['v1', 2]]) });
    renderAt('/cart', 'en');
    const group = await screen.findByRole('group', {
      name: 'Quantity of Arabic coffee',
    });
    const down = within(group).getByRole('button', {
      name: 'Decrease quantity of Arabic coffee',
    });
    const up = within(group).getByRole('button', {
      name: 'Increase quantity of Arabic coffee',
    });
    expect(within(group).getByRole('status')).toHaveTextContent('2');
    fireEvent.click(down);
    await waitFor(() =>
      expect(within(group).getByRole('status')).toHaveTextContent('1'),
    );
    expect(down).toBeDisabled();
    expect(up).toBeEnabled();
    expect(screen.getByTestId('notice')).toHaveTextContent(
      'The cart was updated.',
    );
    expect(screen.getByTestId('notice')).toHaveClass('text-success');
    expect(screen.getByTestId('notice-icon')).toHaveTextContent('✓');
    expect(calls.requests.filter((r) => r.method === 'PUT')).toHaveLength(1);
    expect(calls.requests.find((r) => r.method === 'PUT')?.body).toEqual({
      quantity: 1,
    });
  });

  it('disables the plus at ten', async () => {
    world({ lines: new Map([['v1', 10]]) });
    renderAt('/cart', 'en');
    const group = await screen.findByRole('group', {
      name: 'Quantity of Arabic coffee',
    });
    expect(
      within(group).getByRole('button', {
        name: 'Increase quantity of Arabic coffee',
      }),
    ).toBeDisabled();
    expect(
      within(group).getByRole('button', {
        name: 'Decrease quantity of Arabic coffee',
      }),
    ).toBeEnabled();
  });

  it('disables every cart control while a change is pending', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    world({ lines: new Map([['v1', 2]]), hold: gate });
    renderAt('/cart', 'en');
    const up = await screen.findByRole('button', {
      name: 'Increase quantity of Arabic coffee',
    });
    fireEvent.click(up);
    await waitFor(() => expect(up).toBeDisabled());
    expect(
      screen.getByRole('button', {
        name: 'Decrease quantity of Arabic coffee',
      }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Remove Arabic coffee' }),
    ).toBeDisabled();
    release();
    await waitFor(() => expect(up).toBeEnabled());
  });

  it('offers a way back to shopping from an empty cart', async () => {
    world();
    renderAt('/cart', 'en');
    const back = await screen.findByRole('link', { name: 'Continue shopping' });
    expect(back).toHaveAttribute('href', '/');
    expect(screen.queryByTestId('summary')).toBeNull();
  });

  it.each([
    [null, '/sign-in?next=%2Fcheckout'],
    [
      { audience: 'CUSTOMER', authStrength: 'SOCIAL', phoneVerified: false },
      '/verify-phone?next=%2Fcheckout',
    ],
    [
      { audience: 'CUSTOMER', authStrength: 'PHONE_OTP', phoneVerified: true },
      '/checkout',
    ],
  ])('continues according to the session %#', async (session, target) => {
    world({ session, lines: new Map([['v1', 1]]) });
    renderAt('/cart', 'en');
    const button = await screen.findByRole('button', { name: 'Continue' });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() =>
      expect(`${window.location.pathname}${window.location.search}`).toBe(
        target,
      ),
    );
  });
});

describe('phone from any country', () => {
  const arabicDigits = (digits: string) =>
    Array.from(digits, (d) => String.fromCharCode(0x660 + Number(d))).join('');
  const LRI = String.fromCharCode(0x2066);
  const PDI = String.fromCharCode(0x2069);

  async function open(locale: 'ar' | 'en' = 'ar') {
    const stack = world();
    renderAt('/sign-in?next=%2F', locale);
    const country = await screen.findByRole('combobox', {
      name: locale === 'ar' ? 'مفتاح الدولة' : 'Country code',
    });
    const phone = screen.getByRole('textbox', {
      name: locale === 'ar' ? 'رقم الهاتف' : 'Phone number',
    });
    return { ...stack, country, phone };
  }

  const send = () =>
    fireEvent.click(screen.getByRole('button', { name: 'أرسل الرمز' }));

  it('offers a labelled country list with Jordan first and an open choice', async () => {
    const { country, phone } = await open();
    expect(country).toHaveValue('+962');
    expect(phone).toHaveAttribute('autocomplete', 'tel');
    expect(phone).toHaveAttribute('inputmode', 'tel');
    expect(phone).toHaveAttribute('maxlength', '20');
    expect(country).toHaveAttribute('dir', 'rtl');
    expect(phone.parentElement).toHaveAttribute('dir', 'ltr');
    const options = within(country).getAllByRole('option');
    expect(options[0]).toHaveValue('+962');
    expect(options.at(-1)).toHaveValue('other');
    expect(within(country).getByRole('option', { name: /الأردن/ })).toHaveValue(
      '+962',
    );
    expect(options[0]?.textContent).toContain(`${LRI}+962${PDI}`);
  });

  it('builds a Jordan number from the chosen code and drops the trunk zero', async () => {
    const { calls, country, phone } = await open();
    fireEvent.change(country, { target: { value: '+962' } });
    fireEvent.change(phone, { target: { value: '0791234567' } });
    send();
    await screen.findByRole('textbox', { name: 'رمز التحقق' });
    expect(
      calls.requests.find((r) => r.path === '/api/auth/otp/request')?.body,
    ).toEqual({ phone: '+962791234567', locale: 'ar' });
    expect(screen.getByText(/962791234567/).textContent).toContain(
      `${LRI}+962791234567${PDI}`,
    );
  });

  it('moves the code to match a pasted full number', async () => {
    const { country, phone } = await open();
    fireEvent.change(phone, { target: { value: '+966 51 234 5678' } });
    expect(country).toHaveValue('+966');
    expect(phone).toHaveValue('512345678');
    fireEvent.change(phone, { target: { value: '00971 50 000 0000' } });
    expect(country).toHaveValue('+971');
    expect(phone).toHaveValue('500000000');
  });

  it('takes the full number for another country', async () => {
    const { calls, country, phone } = await open();
    fireEvent.change(phone, { target: { value: '+39 06 1234 5678' } });
    expect(country).toHaveValue('other');
    expect(phone).toHaveValue('+390612345678');
    expect(
      screen.getByText('اكتب الرقم كاملاً يبدأ بـ + ثم مفتاح الدولة.'),
    ).toBeInTheDocument();
    send();
    await screen.findByRole('textbox', { name: 'رمز التحقق' });
    expect(
      calls.requests.find((r) => r.path === '/api/auth/otp/request')?.body,
    ).toEqual({ phone: '+390612345678', locale: 'ar' });
  });

  it('reads Arabic-Indic digits', async () => {
    const { calls, phone } = await open();
    fireEvent.change(phone, { target: { value: arabicDigits('790000000') } });
    expect(phone).toHaveValue('790000000');
    send();
    await screen.findByRole('textbox', { name: 'رمز التحقق' });
    expect(
      calls.requests.find((r) => r.path === '/api/auth/otp/request')?.body,
    ).toEqual({ phone: '+962790000000', locale: 'ar' });
  });

  it('explains a bad number without sending it', async () => {
    const { calls, country, phone } = await open();
    fireEvent.change(phone, { target: { value: '+962 1000 0000' } });
    send();
    expect(
      await screen.findByText(/رقم الأردن يتكون من 9 أرقام/),
    ).toBeInTheDocument();
    expect(phone).toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(country, { target: { value: '+966' } });
    fireEvent.change(phone, { target: { value: '51abc4567' } });
    send();
    expect(
      await screen.findByText('أدخل رقم هاتف صحيحاً مع مفتاح الدولة.'),
    ).toBeInTheDocument();
    expect(phone).toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(country, { target: { value: 'other' } });
    fireEvent.change(phone, { target: { value: '962791234567' } });
    send();
    await waitFor(() =>
      expect(phone).toHaveAccessibleDescription(
        /أدخل رقم هاتف صحيحاً مع مفتاح الدولة/,
      ),
    );
    expect(calls.requests.some((r) => r.path === '/api/auth/otp/request')).toBe(
      false,
    );
  });

  it('shows English names, hints and errors', async () => {
    const { country, phone } = await open('en');
    expect(within(country).getByRole('option', { name: /Jordan/ })).toHaveValue(
      '+962',
    );
    expect(
      within(country).getByRole('option', { name: 'Other country' }),
    ).toHaveValue('other');
    expect(
      screen.getByText(
        'Enter the number without the country code, or paste the full number.',
      ),
    ).toBeInTheDocument();
    fireEvent.change(phone, { target: { value: '1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    expect(
      await screen.findByText(
        'A Jordan mobile number has 9 digits after the country code and starts with 77, 78 or 79.',
      ),
    ).toBeInTheDocument();
  });

  it('keeps the number and code when changing the number', async () => {
    const { country, phone } = await open();
    fireEvent.change(country, { target: { value: '+962' } });
    fireEvent.change(phone, { target: { value: '791234567' } });
    send();
    await screen.findByRole('textbox', { name: 'رمز التحقق' });
    fireEvent.click(screen.getByRole('button', { name: 'تغيير الرقم' }));
    expect(
      await screen.findByRole('combobox', { name: 'مفتاح الدولة' }),
    ).toHaveValue('+962');
    expect(screen.getByRole('textbox', { name: 'رقم الهاتف' })).toHaveValue(
      '791234567',
    );
  });
});

describe('sign-in', () => {
  it('checks the number, sends and verifies the code, then returns to the next page', async () => {
    const { w, calls } = world({ codeOk: false, lines: new Map([['v1', 1]]) });
    renderAt('/sign-in?next=%2Fcheckout');
    const phone = await screen.findByRole('textbox', { name: 'رقم الهاتف' });
    fireEvent.change(phone, { target: { value: '1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'أرسل الرمز' }));
    expect(
      await screen.findByText(
        'رقم الأردن يتكون من 9 أرقام بعد مفتاح الدولة ويبدأ بـ 77 أو 78 أو 79.',
      ),
    ).toBeInTheDocument();
    expect(calls.requests.some((r) => r.path === '/api/auth/otp/request')).toBe(
      false,
    );
    fireEvent.change(phone, { target: { value: '079 000 0000' } });
    fireEvent.click(screen.getByRole('button', { name: 'أرسل الرمز' }));
    const code = await screen.findByRole('textbox', { name: 'رمز التحقق' });
    expect(screen.getByText(/\+962790000000/).textContent).toContain(
      '\u2066+962790000000\u2069',
    );
    fireEvent.change(code, { target: { value: '12345' } });
    fireEvent.click(screen.getByRole('button', { name: 'تحقّق' }));
    expect(
      await screen.findByText('أدخل رمزاً من 6 أرقام.'),
    ).toBeInTheDocument();
    fireEvent.change(code, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'تحقّق' }));
    expect(
      await screen.findByText('الرمز غير صحيح أو منتهي.'),
    ).toBeInTheDocument();
    w.codeOk = true;
    fireEvent.click(screen.getByRole('button', { name: 'تحقّق' }));
    await waitFor(() => expect(window.location.pathname).toBe('/checkout'));
    expect(
      await screen.findByRole('button', { name: 'تسجيل الخروج' }),
    ).toBeInTheDocument();
    const posts = calls.requests.filter((r) => r.method === 'POST');
    expect(posts.map((r) => [r.path, r.body])).toEqual([
      ['/api/auth/otp/request', { phone: '+962790000000', locale: 'ar' }],
      [
        '/api/auth/otp/verify',
        { phone: '+962790000000', code: '123456', locale: 'ar' },
      ],
      [
        '/api/auth/otp/verify',
        { phone: '+962790000000', code: '123456', locale: 'ar' },
      ],
    ]);
    const after = calls.requests.findLastIndex(
      (r) => r.path === '/api/auth/otp/verify',
    );
    expect(calls.requests.slice(after).map((r) => r.path)).toEqual(
      expect.arrayContaining(['/api/auth/session', '/api/cart']),
    );
  });

  it('marks the phone or code field that is wrong, and only that field', async () => {
    const { w } = world({ codeOk: false });
    renderAt('/sign-in?next=%2F');
    const phone = await screen.findByRole('textbox', { name: 'رقم الهاتف' });
    expect(phone).toHaveAttribute('aria-invalid', 'false');
    fireEvent.change(phone, { target: { value: '1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'أرسل الرمز' }));
    await waitFor(() => expect(phone).toHaveAttribute('aria-invalid', 'true'));
    expect(phone).toHaveAccessibleDescription(/رقم الأردن يتكون من 9 أرقام/);
    const error = screen.getByTestId('field-error');
    expect(error).toHaveClass('text-coral');
    expect(error).toHaveTextContent('⚠');
    const after = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(after(phone, error)).toBe(true);
    w.refuse = { status: 429, error: 'rate_limited' };
    fireEvent.change(phone, { target: { value: '079 000 0000' } });
    fireEvent.click(screen.getByRole('button', { name: 'أرسل الرمز' }));
    expect(
      await screen.findByText('طلبات كثيرة. حاول مرة أخرى لاحقاً.'),
    ).toBeInTheDocument();
    expect(phone).toHaveAttribute('aria-invalid', 'false');
    expect(phone).not.toHaveAccessibleDescription(/رقم الأردن/);
    expect(after(screen.getByTestId('field-error'), phone)).toBe(true);
    w.refuse = undefined;
    fireEvent.click(screen.getByRole('button', { name: 'أرسل الرمز' }));
    const code = await screen.findByRole('textbox', { name: 'رمز التحقق' });
    expect(code).toHaveAttribute('aria-invalid', 'false');
    fireEvent.change(code, { target: { value: '12345' } });
    fireEvent.click(screen.getByRole('button', { name: 'تحقّق' }));
    await waitFor(() => expect(code).toHaveAttribute('aria-invalid', 'true'));
    expect(code).toHaveAccessibleDescription(/أدخل رمزاً من 6 أرقام\./);
    expect(after(code, screen.getByTestId('field-error'))).toBe(true);
    fireEvent.change(code, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'تحقّق' }));
    expect(
      await screen.findByText('الرمز غير صحيح أو منتهي.'),
    ).toBeInTheDocument();
    expect(code).toHaveAttribute('aria-invalid', 'true');
  });

  it('shows the rate limit message and keeps Google disabled until it is set up', async () => {
    world({ refuse: { status: 429, error: 'try_later' } });
    renderAt('/sign-in', 'en');
    expect(
      await screen.findByRole('button', { name: 'Continue with Google' }),
    ).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Phone number' }), {
      target: { value: '790000000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    expect(
      await screen.findByText('Too many requests. Please try again later.'),
    ).toBeInTheDocument();
  });

  it('verifies a phone for a signed-in customer with the phone endpoints', async () => {
    const { calls } = world({
      session: {
        audience: 'CUSTOMER',
        authStrength: 'SOCIAL',
        phoneVerified: false,
      },
    });
    renderAt('/verify-phone?next=%2Fcart', 'en');
    const depth = window.history.length;
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Verify your phone number',
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Continue with Google' }),
    ).toBeNull();
    fireEvent.change(screen.getByRole('textbox', { name: 'Phone number' }), {
      target: { value: '780000000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    fireEvent.change(
      await screen.findByRole('textbox', { name: 'Verification code' }),
      {
        target: { value: '654321' },
      },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    await waitFor(() => expect(window.location.pathname).toBe('/cart'));
    expect(window.history.length).toBe(depth);
    expect(
      calls.requests
        .filter((r) => r.method === 'POST')
        .map((r) => [r.path, r.body]),
    ).toEqual([
      ['/api/auth/phone/request', { phone: '+962780000000', locale: 'en' }],
      ['/api/auth/phone/verify', { phone: '+962780000000', code: '654321' }],
    ]);
  });

  it('sends a signed-out customer to sign-in and back to the same place', async () => {
    const { calls } = world();
    const depth = window.history.length;
    renderAt('/verify-phone?next=%2Fcheckout', 'en');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Sign in' }),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe('/sign-in');
    expect(new URLSearchParams(window.location.search).get('next')).toBe(
      '/verify-phone?next=%2Fcheckout',
    );
    expect(calls.requests.some((r) => r.method === 'POST')).toBe(false);
    expect(window.history.length).toBeLessThanOrEqual(depth + 1);
    fireEvent.change(screen.getByRole('textbox', { name: 'Phone number' }), {
      target: { value: '790000000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    fireEvent.change(
      await screen.findByRole('textbox', { name: 'Verification code' }),
      { target: { value: '123456' } },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    await waitFor(() => expect(window.location.pathname).toBe('/checkout'));
  });

  it('skips verification when the phone is already verified', async () => {
    const { calls } = world({
      session: {
        audience: 'CUSTOMER',
        authStrength: 'PHONE_OTP',
        phoneVerified: true,
      },
    });
    renderAt('/verify-phone?next=%2Fcart', 'en');
    await waitFor(() => expect(window.location.pathname).toBe('/cart'));
    expect(screen.queryByRole('textbox', { name: 'Phone number' })).toBeNull();
    expect(calls.requests.some((r) => r.method === 'POST')).toBe(false);
  });

  it('asks for sign-in again when the session ended before the code was sent', async () => {
    const { w } = world({
      session: {
        audience: 'CUSTOMER',
        authStrength: 'SOCIAL',
        phoneVerified: false,
      },
    });
    renderAt('/verify-phone?next=%2Fcheckout', 'en');
    fireEvent.change(
      await screen.findByRole('textbox', { name: 'Phone number' }),
      { target: { value: '790000000' } },
    );
    w.session = null;
    w.refuse = { status: 401, error: 'not_signed_in' };
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    await waitFor(() => expect(window.location.pathname).toBe('/sign-in'));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Sign in' }),
    ).toBeInTheDocument();
  });

  it.each([
    ['en', 'Phone number', 'Send code', /cannot be added to your account/],
    ['ar', 'رقم الهاتف', 'أرسل الرمز', /لا يمكن إضافة هذا الرقم إلى حسابك/],
  ] as const)(
    'says the number is the problem when it cannot be added (%s)',
    async (locale, field, send, message) => {
      world({
        session: {
          audience: 'CUSTOMER',
          authStrength: 'SOCIAL',
          phoneVerified: false,
        },
        refuse: { status: 403, error: 'sign_in_refused' },
      });
      renderAt('/verify-phone?next=%2Fcheckout', locale);
      const phone = await screen.findByRole('textbox', { name: field });
      fireEvent.change(phone, { target: { value: '790000000' } });
      fireEvent.click(screen.getByRole('button', { name: send }));
      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(phone).toHaveAttribute('aria-invalid', 'true');
      expect(phone).toHaveAccessibleDescription(message);
      expect(
        screen.queryByText(/This account cannot sign in|لا يمكن تسجيل الدخول/),
      ).toBeNull();
    },
  );

  it('shows the refusal next to the code when the number is taken meanwhile', async () => {
    const { w } = world({
      session: {
        audience: 'CUSTOMER',
        authStrength: 'SOCIAL',
        phoneVerified: false,
      },
    });
    renderAt('/verify-phone?next=%2Fcheckout', 'en');
    fireEvent.change(
      await screen.findByRole('textbox', { name: 'Phone number' }),
      { target: { value: '790000000' } },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    const code = await screen.findByRole('textbox', {
      name: 'Verification code',
    });
    w.refuse = { status: 403, error: 'sign_in_refused' };
    fireEvent.change(code, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    expect(
      await screen.findByText(/cannot be added to your account/),
    ).toBeInTheDocument();
    expect(code).toHaveAttribute('aria-invalid', 'false');
    expect(window.location.pathname).toBe('/verify-phone');
  });

  it('signs out from the header', async () => {
    const { calls } = world({
      session: {
        audience: 'CUSTOMER',
        authStrength: 'PHONE_OTP',
        phoneVerified: true,
      },
      lines: new Map([['v1', 1]]),
    });
    renderAt('/', 'en');
    const out = await screen.findByRole('button', { name: 'Sign out' });
    await act(async () => {
      fireEvent.click(out);
    });
    expect(
      await screen.findByRole('link', { name: 'Sign in' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cart (0)' })).toBeInTheDocument();
    expect(
      calls.requests.some(
        (r) => r.method === 'POST' && r.path === '/api/auth/sign-out',
      ),
    ).toBe(true);
  });
});
