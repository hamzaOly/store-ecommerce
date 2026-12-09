import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { interpolate } from '../i18n/messages';
import { mockApi } from '../test/render';
import { StaffApiError } from './api';
import { STAFF_MESSAGES } from './i18n/messages';
import { StaffApp } from './StaffApp';
import { messageFor } from './useGuarded';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const REASONS =
  `order_closed stale reference_reused reference_missing reference_archived wrong_step request_key_reused operation_key_conflict not_paid window_open wallet_inactive variant_mismatch variant_archived unchanged unavailable reference_conflict payment_state payment_started paid_order out_of_range not_underpaid not_staff no_shortage mixed_suppliers message_not_confirmed merchant_reference_conflict invalid_transition image_limit has_open_reservation has_open_order has_credits has_active_children fee_notice_outdated credit_before_order cost_expired code_taken checkout_key_conflict cart_empty already_revoked already_ordered already_granted already_confirmed category_cycle checkout_unavailable credit_in_future dropshipping_variant exceeds_allocation exceeds_credits exceeds_requested holds_stock insufficient_stock location_inactive method mode_conflict no_cost no_payment_policy not_awaiting not_ready observation_expired observation_future observation_out_of_order open_order_limit own_request reference_exists self_grant version_conflict wrong_state sku_taken slug_taken duplicate no_location no_location_grant no_active_item no_price archived_product draft_product brand_new_reason`.split(
    ' ',
  );

const STATUSES = [400, 401, 403, 404, 409, 413, 415, 422, 429, 500, 502, 503];
const CODES = [
  null,
  'invalid_image',
  'images_unavailable',
  'login_name_taken',
  'conflict',
  'boom',
];

function translator(locale: 'en' | 'ar') {
  return (
    key: keyof (typeof STAFF_MESSAGES)['en'],
    vars?: Record<string, string | number>,
  ) => interpolate(STAFF_MESSAGES[locale][key], vars);
}

describe('staff error messages', () => {
  it('has the same message keys in English and Arabic', () => {
    expect(Object.keys(STAFF_MESSAGES.ar).sort()).toEqual(
      Object.keys(STAFF_MESSAGES.en).sort(),
    );
  });

  it('never shows a raw error code in either language', () => {
    for (const locale of ['en', 'ar'] as const) {
      const t = translator(locale);
      const errors: StaffApiError[] = [];
      for (const reason of REASONS) {
        errors.push(new StaffApiError(409, 'conflict', reason));
      }
      for (const status of STATUSES) {
        for (const code of CODES) {
          errors.push(new StaffApiError(status, code, null));
          errors.push(new StaffApiError(status, code, 'some_reason'));
        }
      }
      for (const error of errors) {
        const text = messageFor(error, t, { sku: '238' });
        expect(text).not.toMatch(/[a-z]+_[a-z]+/);
        expect(text).not.toMatch(/\{\w+\}/);
        expect(text).not.toMatch(/reload and try again|أعد التحميل ثم/i);
        if (locale === 'ar') {
          expect(text).toMatch(/[؀-ۿ]/);
        }
      }
      expect(messageFor(new TypeError('x'), t)).not.toMatch(/TypeError/);
    }
  });

  it('names the SKU and the way out when the SKU is taken', () => {
    const error = new StaffApiError(409, 'conflict', 'sku_taken');
    expect(messageFor(error, translator('ar'), { sku: '238' })).toBe(
      'رقم الـ SKU ‏(238) مستخدم لصنف ثاني. غيّر الرقم أو عدّل الصنف الموجود.',
    );
    expect(messageFor(error, translator('en'), { sku: '238' })).toBe(
      'The SKU (238) is used by another item. Change the number, or edit the existing item.',
    );
    expect(messageFor(error, translator('ar'))).toBe(
      'رقم الـ SKU مستخدم لصنف ثاني. غيّر الرقم أو عدّل الصنف الموجود.',
    );
  });

  it('says the slug is taken and what to do', () => {
    const error = new StaffApiError(409, 'conflict', 'slug_taken');
    expect(messageFor(error, translator('ar'))).toBe(
      'المعرّف مستخدم لمنتج ثاني. اختر معرّف غيره.',
    );
  });

  it('gives an unknown error a general message with its number', () => {
    const error = new StaffApiError(500, 'boom', null);
    expect(messageFor(error, translator('ar'))).toBe(
      'حدث خطأ غير متوقع (رقم الخطأ: 500). حاول مرة ثانية، وإذا تكرر بلّغ المسؤول.',
    );
    expect(
      messageFor(
        new StaffApiError(409, 'conflict', 'brand_new_reason'),
        translator('en'),
      ),
    ).toContain('error number 409');
  });
});

describe('a taken SKU on the screen', () => {
  const CATEGORY = {
    id: 'c1',
    slug: 'd',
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

  it('shows the reason and the fix, and the SKU and slug boxes do not autocomplete', async () => {
    mockApi((url, method) => {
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
      if (path === '/catalog/products/p1' && method === 'GET') {
        return { body: { ...PRODUCT, variants: [] } };
      }
      if (path === '/catalog/products/p1/variants' && method === 'POST') {
        return {
          status: 409,
          body: { error: 'conflict', reason: 'sku_taken' },
        };
      }
      return undefined;
    });
    render(<StaffApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Tea' }));
    const form = await screen.findByRole('form', { name: 'Add item' });
    const sku = within(form).getByLabelText('SKU');
    expect(sku).toHaveAttribute('autocomplete', 'off');
    expect(screen.getByLabelText('Slug')).toHaveAttribute(
      'autocomplete',
      'off',
    );
    fireEvent.change(sku, { target: { value: 'tea-1' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Add item' }));
    const note = await screen.findByText(/The SKU \(TEA-1\)/);
    expect(note).toHaveTextContent(
      'The SKU (TEA-1) is used by another item. Change the number, or edit the existing item.',
    );
    expect(note).not.toHaveTextContent(/sku taken|sku_taken|Reload/i);
  });
});
