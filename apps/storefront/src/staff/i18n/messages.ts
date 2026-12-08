import type { Locale } from '../../i18n/messages';
import { ACTIONS } from './actions';
import { AUDIT } from './audit';
import { CATALOG } from './catalog';
import { ERRORS } from './errors';
import { ORDERS } from './orders';
import { REFUNDS } from './refunds';
import { REPORTS } from './reports';
import { SHELL } from './shell';
import { STATUSES } from './statuses';

const en = {
  ...SHELL.en,
  ...STATUSES.en,
  ...ORDERS.en,
  ...CATALOG.en,
  ...REFUNDS.en,
  ...REPORTS.en,
  ...AUDIT.en,
  ...ACTIONS.en,
  ...ERRORS.en,
};
const ar = {
  ...SHELL.ar,
  ...STATUSES.ar,
  ...ORDERS.ar,
  ...CATALOG.ar,
  ...REFUNDS.ar,
  ...REPORTS.ar,
  ...AUDIT.ar,
  ...ACTIONS.ar,
  ...ERRORS.ar,
};

export type StaffKey = keyof typeof en;

export const STAFF_MESSAGES: Record<Locale, Record<StaffKey, string>> = {
  en,
  ar,
};
