import { act, fireEvent, screen } from '@testing-library/react';
import { mockApi, renderAt } from '../test/render';
import { initialLocale } from './locale';
import { interpolate, LOCALES, MESSAGES } from './messages';
import { formatMoney, moneyParts } from './money';

const ARABIC = /[؀-ۿ]/;
const EMPTY_PAGE = { items: [], page: 1, pageSize: 24, total: 0 };

describe('messages', () => {
  it('has the same non-empty keys in every locale', () => {
    const keys = Object.keys(MESSAGES.ar).sort((a, b) => a.localeCompare(b));
    for (const locale of LOCALES) {
      expect(
        Object.keys(MESSAGES[locale]).sort((a, b) => a.localeCompare(b)),
      ).toEqual(keys);
      for (const text of Object.values(MESSAGES[locale])) {
        expect(text.trim()).not.toBe('');
      }
    }
  });

  it('keeps each locale in its own script, except the language switch and the store name', () => {
    for (const [key, text] of Object.entries(MESSAGES.ar)) {
      if (key !== 'nav.language' && key !== 'app.name') {
        expect({ key, arabic: ARABIC.test(text) }).toEqual({
          key,
          arabic: true,
        });
      }
    }
    for (const [key, text] of Object.entries(MESSAGES.en)) {
      if (key !== 'nav.language') {
        expect({ key, arabic: ARABIC.test(text) }).toEqual({
          key,
          arabic: false,
        });
      }
    }
  });

  it('uses the same placeholders in both locales', () => {
    const names = (text: string) =>
      [...text.matchAll(/\{(\w+)\}/g)]
        .map((m) => m[1] ?? '')
        .sort((a, b) => a.localeCompare(b));
    for (const key of Object.keys(
      MESSAGES.ar,
    ) as (keyof typeof MESSAGES.ar)[]) {
      expect({ key, vars: names(MESSAGES.en[key]) }).toEqual({
        key,
        vars: names(MESSAGES.ar[key]),
      });
    }
  });

  it('interpolates known names and leaves unknown ones', () => {
    expect(interpolate('{count} of {pages}', { count: 3 })).toBe(
      '3 of {pages}',
    );
  });
});

describe('formatMoney', () => {
  it('shows three decimals from integer fils with Latin digits', () => {
    expect(formatMoney(1250, 'JOD', 'en')).toMatch(/JOD\s?1\.250/);
    expect(formatMoney(1, 'JOD', 'en')).toMatch(/0\.001/);
    expect(formatMoney(1250, 'JOD', 'ar')).toMatch(/1[.,٫]250/);
    expect(formatMoney(1250, 'JOD', 'ar')).not.toMatch(/[٠-٩]/);
  });

  it('shows dollars with two decimals from integer cents', () => {
    expect(formatMoney(1450, 'USD', 'en')).toMatch(/\$\s?14\.50$/);
    expect(formatMoney(5, 'USD', 'ar')).toMatch(/0[.,٫]05/);
  });

  it('refuses non-integer fils', () => {
    expect(() => formatMoney(1.5, 'JOD', 'en')).toThrow(RangeError);
    expect(() => formatMoney(Number.NaN, 'USD', 'ar')).toThrow(RangeError);
    expect(() => moneyParts(1.5, 'JOD', 'ar')).toThrow(RangeError);
  });

  it('splits the same text into parts with the currency marked', () => {
    for (const locale of LOCALES) {
      for (const fils of [1, 1250, 1234567]) {
        const parts = moneyParts(fils, 'JOD', locale);
        expect(parts.map((p) => p.text).join('')).toBe(
          formatMoney(fils, 'JOD', locale),
        );
        const currency = parts.filter((p) => p.currency).map((p) => p.text);
        expect(currency).toHaveLength(1);
        expect(currency[0]).toMatch(locale === 'ar' ? /د\.أ/ : /JOD/);
      }
    }
  });
});

describe('locale and page shell', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockApi((url) =>
      url.pathname === '/api/catalog/categories'
        ? { body: [] }
        : url.pathname === '/api/catalog/products'
          ? { body: EMPTY_PAGE }
          : undefined,
    );
  });

  it('starts in Arabic, right to left', async () => {
    renderAt('/');
    expect(document.documentElement).toHaveAttribute('lang', 'ar');
    expect(document.documentElement).toHaveAttribute('dir', 'rtl');
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: MESSAGES.ar['catalog.all'],
      }),
    ).toBeInTheDocument();
    expect(document.title).toBe(MESSAGES.ar['app.name']);
  });

  it('switches to English, left to right, and remembers it', async () => {
    renderAt('/');
    act(() => {
      fireEvent.click(
        screen.getByRole('button', { name: MESSAGES.ar['nav.language'] }),
      );
    });
    expect(document.documentElement).toHaveAttribute('lang', 'en');
    expect(document.documentElement).toHaveAttribute('dir', 'ltr');
    expect(window.localStorage.getItem('store.locale')).toBe('en');
    expect(initialLocale()).toBe('en');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'All products' }),
    ).toBeInTheDocument();
  });

  it('falls back to Arabic for a bad or unreadable saved value', () => {
    window.localStorage.setItem('store.locale', 'fr');
    expect(initialLocale()).toBe('ar');
    const spy = vi
      .spyOn(Storage.prototype, 'getItem')
      .mockImplementation(() => {
        throw new Error('blocked');
      });
    expect(initialLocale()).toBe('ar');
    spy.mockRestore();
  });

  it('offers a skip link to the main landmark first', () => {
    renderAt('/', 'en');
    const links = screen.getAllByRole('link');
    expect(links[0]).toHaveTextContent(MESSAGES.en['app.skip']);
    expect(links[0]).toHaveAttribute('href', '#main');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main');
    expect(screen.getByRole('banner')).toBeInTheDocument();
  });
});
