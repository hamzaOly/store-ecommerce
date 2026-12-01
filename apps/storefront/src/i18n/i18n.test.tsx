import { act, fireEvent, render, screen } from '@testing-library/react';
import { App } from '../App';
import { LocaleProvider, initialLocale } from './locale';
import { LOCALES, MESSAGES } from './messages';
import { formatKwd } from './money';

const ARABIC = /[؀-ۿ]/;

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

  it('keeps each locale in its own script, except the language switch', () => {
    for (const [key, text] of Object.entries(MESSAGES.ar)) {
      if (key !== 'nav.language') {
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
});

describe('formatKwd', () => {
  it('shows three decimals from integer fils with Latin digits', () => {
    expect(formatKwd(1250, 'en')).toMatch(/KWD\s?1\.250/);
    expect(formatKwd(1, 'en')).toMatch(/0\.001/);
    expect(formatKwd(1250, 'ar')).toMatch(/1[.,٫]250/);
    expect(formatKwd(1250, 'ar')).not.toMatch(/[٠-٩]/);
  });

  it('refuses non-integer fils', () => {
    expect(() => formatKwd(1.5, 'en')).toThrow(RangeError);
    expect(() => formatKwd(Number.NaN, 'ar')).toThrow(RangeError);
  });
});

describe('LocaleProvider and App', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute('lang');
    document.documentElement.removeAttribute('dir');
  });

  it('starts in Arabic, right to left', () => {
    render(
      <LocaleProvider>
        <App />
      </LocaleProvider>,
    );
    expect(document.documentElement).toHaveAttribute('lang', 'ar');
    expect(document.documentElement).toHaveAttribute('dir', 'rtl');
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: MESSAGES.ar['home.greeting'],
      }),
    ).toBeInTheDocument();
    expect(document.title).toBe(MESSAGES.ar['app.name']);
  });

  it('switches to English, left to right, and remembers it', () => {
    render(
      <LocaleProvider>
        <App />
      </LocaleProvider>,
    );
    act(() => {
      fireEvent.click(
        screen.getByRole('button', { name: MESSAGES.ar['nav.languageLabel'] }),
      );
    });
    expect(document.documentElement).toHaveAttribute('lang', 'en');
    expect(document.documentElement).toHaveAttribute('dir', 'ltr');
    expect(window.localStorage.getItem('store.locale')).toBe('en');
    expect(initialLocale()).toBe('en');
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
    render(
      <LocaleProvider start="en">
        <App />
      </LocaleProvider>,
    );
    const links = screen.getAllByRole('link');
    expect(links[0]).toHaveTextContent(MESSAGES.en['app.skip']);
    expect(links[0]).toHaveAttribute('href', '#main');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main');
    expect(screen.getByRole('banner')).toBeInTheDocument();
  });
});
