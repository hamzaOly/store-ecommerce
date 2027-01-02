import type { ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { fields, locale, text } from './body.js';
import { cookieOptions, readCookie } from './cookies.js';
import { allowedOrigins, OriginGuard } from './origin.guard.js';

const request = (headers: Record<string, string>, method = 'POST') =>
  ({ headers, method }) as unknown as Request;

const context = (req: Request) =>
  ({
    switchToHttp: () => ({ getRequest: () => req }),
  }) as unknown as ExecutionContext;

describe('readCookie', () => {
  it('reads one cookie and ignores others', () => {
    expect(
      readCookie(request({ cookie: 'a=1; __Host-x=abc; b=2' }), '__Host-x'),
    ).toBe('abc');
    expect(readCookie(request({}), '__Host-x')).toBeUndefined();
  });

  it('treats a duplicated cookie as missing', () => {
    expect(
      readCookie(request({ cookie: '__Host-x=one; __Host-x=two' }), '__Host-x'),
    ).toBeUndefined();
  });
});

describe('cookieOptions', () => {
  it('sets the __Host- requirements', () => {
    expect(cookieOptions('strict', 1500.7)).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      path: '/',
      maxAge: 1500,
    });
    expect(cookieOptions('lax', -5).maxAge).toBe(0);
  });
});

describe('OriginGuard', () => {
  const previous = process.env.ALLOWED_ORIGINS;
  afterEach(() => {
    process.env.ALLOWED_ORIGINS = previous;
  });

  it('allows safe methods without an origin', () => {
    process.env.ALLOWED_ORIGINS = '';
    expect(new OriginGuard().canActivate(context(request({}, 'GET')))).toBe(
      true,
    );
  });

  it('needs a listed origin and a JSON body type for unsafe methods', () => {
    process.env.ALLOWED_ORIGINS =
      'https://store.test, https://admin.store.test';
    expect(allowedOrigins()).toEqual([
      'https://store.test',
      'https://admin.store.test',
    ]);
    const guard = new OriginGuard();
    const json = { 'content-type': 'application/json; charset=utf-8' };
    expect(
      guard.canActivate(
        context(request({ origin: 'https://store.test', ...json })),
      ),
    ).toBe(true);
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(() => guard.canActivate(context(request(json, method)))).toThrow(
        'Forbidden',
      );
    }
    expect(() =>
      guard.canActivate(
        context(request({ origin: 'https://evil.test', ...json })),
      ),
    ).toThrow('Forbidden');
    expect(() =>
      guard.canActivate(
        context(
          request({
            origin: 'https://store.test',
            'content-type': 'text/plain',
          }),
        ),
      ),
    ).toThrow('Unsupported Media Type');
    expect(() =>
      guard.canActivate(context(request({ origin: 'https://store.test' }))),
    ).toThrow('Unsupported Media Type');
  });

  it('refuses every unsafe request without configured origins', () => {
    delete process.env.ALLOWED_ORIGINS;
    expect(() =>
      new OriginGuard().canActivate(
        context(
          request({ origin: 'null', 'content-type': 'application/json' }),
        ),
      ),
    ).toThrow('Forbidden');
  });
});

describe('body checks', () => {
  it('accepts only expected keys and bounded strings', () => {
    expect(
      text(fields({ phone: '+962790000001' }, ['phone']), 'phone', 32),
    ).toBe('+962790000001');
    expect(() => fields({ phone: 'x', admin: true }, ['phone'])).toThrow(
      'Bad Request',
    );
    expect(() => fields([1], ['phone'])).toThrow('Bad Request');
    expect(() => fields('x', ['phone'])).toThrow('Bad Request');
    expect(() => text({ phone: 'x'.repeat(33) }, 'phone', 32)).toThrow(
      'Bad Request',
    );
    expect(() => text({ phone: '' }, 'phone', 32)).toThrow('Bad Request');
    expect(() => text({ phone: 5 }, 'phone', 32)).toThrow('Bad Request');
    expect(locale({ locale: 'ar' })).toBe('ar');
    expect(() => locale({ locale: 'fr' })).toThrow('Bad Request');
  });
});
