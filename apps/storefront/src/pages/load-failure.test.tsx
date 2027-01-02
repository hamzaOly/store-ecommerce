import { fireEvent, screen } from '@testing-library/react';
import type { Cart, Session } from '../api';
import { mockApi, renderAt } from '../test/render';

const EMPTY: Cart = {
  lines: [],
  subtotalFils: 0,
  currency: 'JOD' as const,
  itemCount: 0,
};
const SIGNED: Session = {
  audience: 'CUSTOMER',
  authStrength: 'PHONE_OTP',
  phoneVerified: true,
};

type Setup = {
  session: Session | null;
  sessionFails: number;
  cartFails: number;
  failStatus: number;
};

function setup(start: Partial<Setup> = {}) {
  const s: Setup = {
    session: null,
    sessionFails: 0,
    cartFails: 0,
    failStatus: 429,
    ...start,
  };
  mockApi((url) => {
    if (url.pathname === '/api/auth/session') {
      if (s.sessionFails > 0) {
        s.sessionFails -= 1;
        return { status: s.failStatus, body: { error: 'rate_limited' } };
      }
      return s.session === null
        ? { status: 401, body: { error: 'not_signed_in' } }
        : { body: s.session };
    }
    if (url.pathname === '/api/cart') {
      if (s.cartFails > 0) {
        s.cartFails -= 1;
        return { status: s.failStatus, body: { error: 'rate_limited' } };
      }
      return { body: EMPTY };
    }
    return undefined;
  });
  return s;
}

describe('a failed cart or session load', () => {
  it('says so on the cart page and recovers on retry', async () => {
    setup({ cartFails: 1 });
    renderAt('/cart');
    expect(
      await screen.findByText('تعذّر تحميل سلتك أو حسابك.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText('جارٍ التحميل…')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'متابعة' }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'أعد المحاولة' }));
    expect(await screen.findByText('سلتك فارغة.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not treat a failed session load as signed out', async () => {
    setup({ session: SIGNED, sessionFails: 1, failStatus: 500 });
    renderAt('/checkout');
    expect(
      await screen.findByText('تعذّر تحميل سلتك أو حسابك.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('سجّل الدخول وتحقق من رقم هاتفك للمتابعة.'),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'أعد المحاولة' }));
    expect(await screen.findByText('سلتك فارغة.')).toBeInTheDocument();
    expect(
      screen.queryByText('سجّل الدخول وتحقق من رقم هاتفك للمتابعة.'),
    ).not.toBeInTheDocument();
  });

  it('keeps a plain 401 as signed out with no alert', async () => {
    setup();
    renderAt('/checkout');
    expect(
      await screen.findByText('سجّل الدخول وتحقق من رقم هاتفك للمتابعة.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the English message', async () => {
    setup({ cartFails: 1, failStatus: 503 });
    renderAt('/cart', 'en');
    expect(
      await screen.findByText('Your cart or account could not be loaded.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
  });
});
