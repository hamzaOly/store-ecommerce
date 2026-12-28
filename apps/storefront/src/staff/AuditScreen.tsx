import { useState, type FormEvent, type ReactNode } from 'react';
import {
  AUDIT_PAGE,
  staffApi,
  type AuditItem,
  type Filter,
  type Paged,
  type SecurityItem,
} from './api';
import { field } from './form';
import { useLabel } from './i18n/labels';
import { useStaffLocale } from './i18n/locale';
import { useStaffLoad, type Loaded } from './useStaffLoad';
import { TableScroll } from './TableScroll';

const when = (iso: string) => `${iso.replace('T', ' ').slice(0, 19)}`;

function Failed({ code, reload }: { code: number; reload: () => void }) {
  const { t } = useStaffLocale();
  let text = t('audit.error');
  if (code === 403) {
    text = t('audit.forbidden');
  } else if (code === 400) {
    text = t('audit.badFilter');
  }
  return (
    <p role="alert">
      {text}{' '}
      <button type="button" onClick={reload}>
        {t('common.retry')}
      </button>
    </p>
  );
}

function Pager({
  offset,
  page,
  onMove,
  label,
}: {
  label: 'audit' | 'event';
  offset: number;
  page: Paged<unknown>;
  onMove: (offset: number) => void;
}) {
  const { t } = useStaffLocale();
  const from = page.items.length === 0 ? 0 : offset + 1;
  return (
    <p className="row pager">
      <button
        type="button"
        aria-label={t(
          label === 'audit' ? 'audit.prevAudit' : 'audit.prevEvent',
        )}
        disabled={offset === 0}
        onClick={() => onMove(Math.max(0, offset - AUDIT_PAGE))}
      >
        {t('common.previous')}
      </button>
      <output>
        {t('audit.showing', { from, to: offset + page.items.length })}
      </output>
      <button
        type="button"
        aria-label={t(
          label === 'audit' ? 'audit.nextAudit' : 'audit.nextEvent',
        )}
        disabled={!page.hasMore}
        onClick={() => onMove(offset + AUDIT_PAGE)}
      >
        {t('common.next')}
      </button>
    </p>
  );
}

function Records<T>({
  state,
  reload,
  offset,
  onMove,
  empty,
  head,
  row,
  label,
}: {
  label: 'audit' | 'event';
  state: Loaded<Paged<T>>;
  reload: () => void;
  offset: number;
  onMove: (offset: number) => void;
  empty: string;
  head: string[];
  row: (item: T) => { key: string; cells: ReactNode[] };
}) {
  const { t } = useStaffLocale();
  if (state.status === 'loading') {
    return <output>{t('common.loading')}</output>;
  }
  if (state.status === 'error') {
    return <Failed code={state.code} reload={reload} />;
  }
  const page = state.data;
  return (
    <>
      {page.items.length === 0 ? (
        <p className="empty">{empty}</p>
      ) : (
        <TableScroll
          label={label === 'audit' ? t('audit.log') : t('audit.events')}
        >
          <table className="records">
            <thead>
              <tr>
                {head.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {page.items.map((item) => {
                const r = row(item);
                return (
                  <tr key={r.key}>
                    {r.cells.map((cell, i) => (
                      <td key={head[i]} data-label={head[i]}>
                        <bdi>{cell}</bdi>
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableScroll>
      )}
      <Pager label={label} offset={offset} page={page} onMove={onMove} />
    </>
  );
}

function Log({ all }: { all: boolean }) {
  const { t } = useStaffLocale();
  const label = useLabel();
  const [filter, setFilter] = useState<Filter>({});
  const [offset, setOffset] = useState(0);
  const load = useStaffLoad(
    (signal) => staffApi.auditLogs(filter, offset, signal),
    `audit:${JSON.stringify(filter)}:${offset}`,
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next: Filter = {};
    for (const key of [
      'from',
      'to',
      'action',
      'entityType',
      'entityId',
      'actorId',
      'result',
    ]) {
      next[key] = field(form, key).trim();
    }
    setOffset(0);
    setFilter(next);
  }

  const windowSet = (filter.from ?? '') !== '' && (filter.to ?? '') !== '';

  return (
    <>
      <form
        className="panel filters"
        aria-label={t('audit.filters')}
        onSubmit={(e) => submit(e)}
      >
        <label>
          {t('audit.from')}
          <input name="from" type="date" dir="ltr" />
        </label>
        <label>
          {t('audit.to')}
          <input name="to" type="date" dir="ltr" />
        </label>
        <label>
          {t('audit.action')}
          <input name="action" maxLength={64} />
        </label>
        <label>
          {t('audit.entityType')}
          <input name="entityType" maxLength={64} />
        </label>
        <label>
          {t('audit.entityId')}
          <input name="entityId" maxLength={36} />
        </label>
        <label>
          {t('audit.actorId')}
          <input name="actorId" maxLength={36} />
        </label>
        <label>
          {t('audit.result')}
          <select name="result" defaultValue="">
            <option value="">{t('audit.any')}</option>
            <option value="SUCCEEDED">{label('SUCCEEDED')}</option>
            <option value="DENIED">{label('DENIED')}</option>
            <option value="FAILED">{label('FAILED')}</option>
          </select>
        </label>
        <button type="submit">{t('audit.filter')}</button>
      </form>
      {all ? (
        <p className="download">
          {windowSet ? (
            <a href={staffApi.auditCsvUrl(filter)}>{t('audit.csv')}</a>
          ) : (
            t('audit.csvHint')
          )}
        </p>
      ) : (
        <p className="download">{t('audit.financeOnly')}</p>
      )}
      <Records<AuditItem>
        state={load.state}
        reload={load.reload}
        offset={offset}
        onMove={setOffset}
        label="audit"
        empty={t('audit.noRecords')}
        head={[
          t('audit.time'),
          t('audit.actor'),
          t('audit.entity'),
          t('audit.action'),
          t('audit.result'),
          t('audit.details'),
        ]}
        row={(item) => ({
          key: item.id,
          cells: [
            when(item.occurredAt),
            item.actorId ?? item.actorKind,
            `${item.entityType} ${item.entityId}`,
            item.action,
            label(item.result),
            <code key="d" dir="ltr">
              {JSON.stringify(item.details)}
            </code>,
          ],
        })}
      />
    </>
  );
}

function Events() {
  const { t } = useStaffLocale();
  const label = useLabel();
  const [filter, setFilter] = useState<Filter>({});
  const [offset, setOffset] = useState(0);
  const load = useStaffLoad(
    (signal) => staffApi.securityEvents(filter, offset, signal),
    `events:${JSON.stringify(filter)}:${offset}`,
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setOffset(0);
    setFilter({
      eventType: field(form, 'eventType').trim(),
      severity: field(form, 'severity'),
    });
  }

  return (
    <>
      <form
        className="panel filters"
        aria-label={t('audit.eventFilters')}
        onSubmit={(e) => submit(e)}
      >
        <label>
          {t('audit.eventType')}
          <input name="eventType" maxLength={64} />
        </label>
        <label>
          {t('audit.severity')}
          <select name="severity" defaultValue="">
            <option value="">{t('audit.any')}</option>
            <option value="INFO">{label('INFO')}</option>
            <option value="WARNING">{label('WARNING')}</option>
            <option value="HIGH">{label('HIGH')}</option>
            <option value="CRITICAL">{label('CRITICAL')}</option>
          </select>
        </label>
        <button type="submit">{t('audit.filterEvents')}</button>
      </form>
      <Records<SecurityItem>
        state={load.state}
        reload={load.reload}
        offset={offset}
        onMove={setOffset}
        label="event"
        empty={t('audit.noEvents')}
        head={[
          t('audit.time'),
          t('audit.event'),
          t('audit.severity'),
          t('audit.user'),
          t('audit.network'),
          t('audit.details'),
        ]}
        row={(item) => ({
          key: item.id,
          cells: [
            when(item.occurredAt),
            item.eventType,
            label(item.severity),
            item.subjectUserId ?? '',
            item.networkRecorded ? t('audit.recorded') : t('audit.none'),
            <code key="d" dir="ltr">
              {JSON.stringify(item.details)}
            </code>,
          ],
        })}
      />
    </>
  );
}

export function AuditScreen() {
  const { t } = useStaffLocale();
  const held = useStaffLoad(
    (signal) => staffApi.permissions(signal),
    'permissions',
  );
  if (held.state.status === 'loading') {
    return <output>{t('common.loading')}</output>;
  }
  if (held.state.status === 'error') {
    return <Failed code={held.state.code} reload={held.reload} />;
  }
  const has = (permission: string) =>
    held.state.status === 'ready' &&
    held.state.data.permissions.includes(permission);
  if (!has('audit:read_all') && !has('audit:read_finance')) {
    return (
      <section>
        <h2>{t('audit.title')}</h2>
        <p role="alert">{t('audit.forbidden')}</p>
      </section>
    );
  }
  const all = has('audit:read_all');
  return (
    <section>
      <h2>{t('audit.title')}</h2>
      <h3>{t('audit.log')}</h3>
      <Log all={all} />
      {all ? (
        <>
          <h3>{t('audit.events')}</h3>
          <Events />
        </>
      ) : null}
    </section>
  );
}
