import { Fragment, useState } from 'react';
import { countryName } from '../checkout/countries';
import { staffApi, StaffApiError, type Contact } from './api';
import { useStaffLocale } from './i18n/locale';
import type { StaffKey } from './i18n/messages';

const LINES = [
  'country',
  'city',
  'region',
  'street',
  'building',
  'postalCode',
  'notes',
] as const;

function read(address: string | undefined): Record<string, unknown> {
  if (address === undefined) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(address);
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function ContactCard({ reference }: { reference: string }) {
  const { t, locale } = useStaffLocale();
  const [contact, setContact] = useState<Contact | null>(null);
  const [problem, setProblem] = useState<StaffKey | null>(null);
  const [busy, setBusy] = useState(false);

  function show() {
    setBusy(true);
    setProblem(null);
    staffApi
      .contact(reference)
      .then(setContact)
      .catch((error: unknown) => {
        const hidden =
          error instanceof StaffApiError && [403, 404].includes(error.status);
        setProblem(hidden ? 'contact.forbidden' : 'contact.error');
      })
      .finally(() => setBusy(false));
  }

  if (contact === null) {
    return (
      <div className="panel">
        <button type="button" disabled={busy} onClick={show}>
          {t('contact.show')}
        </button>
        {problem === null ? null : <p role="alert">{t(problem)}</p>}
      </div>
    );
  }
  const address = read(contact.address);
  return (
    <section className="panel" aria-label={t('contact.title')}>
      <h3>{t('contact.title')}</h3>
      <dl>
        {contact.phone === undefined ? null : (
          <>
            <dt>{t('contact.phone')}</dt>
            <dd dir="ltr">{contact.phone}</dd>
          </>
        )}
        {LINES.map((name) => {
          const value = address[name];
          return typeof value !== 'string' || value === '' ? null : (
            <Fragment key={name}>
              <dt>{t(`contact.${name}`)}</dt>
              <dd dir="auto">
                {name === 'country' ? countryName(value, locale) : value}
              </dd>
            </Fragment>
          );
        })}
      </dl>
    </section>
  );
}
