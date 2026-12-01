import { render } from '@testing-library/react';
import { App } from '../App';
import { LocaleProvider } from '../i18n/locale';
import type { Locale } from '../i18n/messages';
import { RouterProvider } from '../router';

export type Reply = { status?: number; body: unknown; wait?: Promise<void> };

export function mockApi(routes: (url: URL) => Reply | undefined) {
  const calls: string[] = [];
  const fetchMock = vi.fn((input: string) => {
    const url = new URL(input, 'http://store.test');
    calls.push(`${url.pathname}${url.search}`);
    const reply = routes(url) ?? { status: 404, body: { error: 'not_found' } };
    const status = reply.status ?? 200;
    return (reply.wait ?? Promise.resolve()).then(
      () =>
        new Response(JSON.stringify(reply.body), {
          status,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  return calls;
}

export function renderAt(path: string, locale: Locale = 'ar') {
  window.history.pushState(null, '', path);
  return render(
    <LocaleProvider start={locale}>
      <RouterProvider>
        <App />
      </RouterProvider>
    </LocaleProvider>,
  );
}
