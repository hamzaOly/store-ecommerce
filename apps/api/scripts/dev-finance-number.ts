export const SYNTHETIC_FINANCE = '+962790000001';
export const SYNTHETIC_SALES = '+962790000002';
const SYNTHETIC_SALES_ALT = '+962790000003';
const E164 = /^\+[1-9][0-9]{7,14}$/;

export type DevNumbers = { finance: string; sales: string; custom: boolean };

export function devNumbers(raw: string | undefined): DevNumbers {
  const value = (raw ?? '').replace(/[\s\-.()]/g, '');
  if (value === '') {
    return {
      finance: SYNTHETIC_FINANCE,
      sales: SYNTHETIC_SALES,
      custom: false,
    };
  }
  if (!E164.test(value)) {
    throw new Error('DEV_FINANCE_WHATSAPP_E164 must be an E.164 number');
  }
  return {
    finance: value,
    sales: value === SYNTHETIC_SALES ? SYNTHETIC_SALES_ALT : SYNTHETIC_SALES,
    custom: true,
  };
}
