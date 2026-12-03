import { fields, invalid, text } from '../auth/body.js';

const CODE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

function clean(value: string, newlines: boolean): string {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code === 127 || (code < 32 && !(newlines && code === 10))) {
      throw invalid();
    }
  }
  return value;
}

export type WalletMethodInput = {
  code: string;
  nameAr: string;
  nameEn: string;
  active: boolean;
  payee: string;
};

export function parseWalletMethod(body: unknown): WalletMethodInput {
  const input = fields(body, ['code', 'nameAr', 'nameEn', 'active', 'payee']);
  const code = text(input, 'code', 64);
  if (!CODE.test(code) || typeof input.active !== 'boolean') {
    throw invalid();
  }
  const payee = text(input, 'payee', 500);
  if (payee !== payee.trim()) {
    throw invalid();
  }
  return {
    code,
    nameAr: clean(text(input, 'nameAr', 200).trim(), false),
    nameEn: clean(text(input, 'nameEn', 200).trim(), false),
    active: input.active,
    payee: clean(payee, true),
  };
}
