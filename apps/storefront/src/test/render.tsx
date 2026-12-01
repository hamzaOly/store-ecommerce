import { render } from '@testing-library/react';
import { App } from '../App';
import { LocaleProvider } from '../i18n/locale';
import type { Locale } from '../i18n/messages';
import { RouterProvider } from '../router';
import { StoreProvider } from '../store';

export type Reply = { status?: number; body: unknown; wait?: Promise<void> };

export type Call = {
  method: string;
  path: string;
  body: unknown;
  init: RequestInit;
};

export function mockApi(
  routes: (url: URL, method: string, body: unknown) => Reply | undefined,
) {
  const calls: string[] = [];
  const requests: Call[] = [];
  const fetchMock = vi.fn((input: string, init: RequestInit = {}) => {
    const url = new URL(input, 'http://store.test');
    const method = init.method ?? 'GET';
    const body: unknown =
      typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push(`${url.pathname}${url.search}`);
    requests.push({ method, path: `${url.pathname}${url.search}`, body, init });
    const reply = routes(url, method, body) ?? {
      status: 404,
      body: { error: 'not_found' },
    };
    const status = reply.status ?? 200;
    return (reply.wait ?? Promise.resolve()).then(
      () =>
        new Response(status === 204 ? null : JSON.stringify(reply.body), {
          status,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  return Object.assign(calls, { requests });
}

export function renderAt(path: string, locale: Locale = 'ar') {
  window.history.pushState(null, '', path);
  return render(
    <LocaleProvider start={locale}>
      <RouterProvider>
        <StoreProvider>
          <App />
        </StoreProvider>
      </RouterProvider>
    </LocaleProvider>,
  );
}
