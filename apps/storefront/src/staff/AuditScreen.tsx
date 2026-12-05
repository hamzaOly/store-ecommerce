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
import { useStaffLoad, type Loaded } from './useStaffLoad';

const when = (iso: string) => `${iso.replace('T', ' ').slice(0, 19)}`;

function Failed({ code, reload }: { code: number; reload: () => void }) {
  let text = 'Could not load the records.';
  if (code === 403) {
    text = 'You do not have permission to see the audit records.';
  } else if (code === 400) {
    text = 'Check the filters and try again.';
  }
  return (
    <p role="alert">
      {text}{' '}
      <button type="button" onClick={reload}>
        Retry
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
  label: string;
  offset: number;
  page: Paged<unknown>;
  onMove: (offset: number) => void;
}) {
  const from = page.items.length === 0 ? 0 : offset + 1;
  return (
    <p className="row">
      <button
        type="button"
        aria-label={`Previous ${label} page`}
        disabled={offset === 0}
        onClick={() => onMove(Math.max(0, offset - AUDIT_PAGE))}
      >
        Previous
      </button>
      <output>{`Showing ${from} to ${offset + page.items.length}`}</output>
      <button
        type="button"
        aria-label={`Next ${label} page`}
        disabled={!page.hasMore}
        onClick={() => onMove(offset + AUDIT_PAGE)}
      >
        Next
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
  label: string;
  state: Loaded<Paged<T>>;
  reload: () => void;
  offset: number;
  onMove: (offset: number) => void;
  empty: string;
  head: string[];
  row: (item: T) => { key: string; cells: ReactNode[] };
}) {
  if (state.status === 'loading') {
    return <output>Loading</output>;
  }
  if (state.status === 'error') {
    return <Failed code={state.code} reload={reload} />;
  }
  const page = state.data;
  return (
    <>
      {page.items.length === 0 ? (
        <p>{empty}</p>
      ) : (
        <table>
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
                    <td key={head[i]}>{cell}</td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <Pager label={label} offset={offset} page={page} onMove={onMove} />
    </>
  );
}

function Log({ all }: { all: boolean }) {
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
        className="panel row"
        aria-label="Audit filters"
        onSubmit={(e) => submit(e)}
      >
        <label>
          From
          <input name="from" type="date" />
        </label>
        <label>
          To
          <input name="to" type="date" />
        </label>
        <label>
          Action
          <input name="action" maxLength={64} />
        </label>
        <label>
          Entity type
          <input name="entityType" maxLength={64} />
        </label>
        <label>
          Entity id
          <input name="entityId" maxLength={36} />
        </label>
        <label>
          Actor id
          <input name="actorId" maxLength={36} />
        </label>
        <label>
          Result
          <select name="result" defaultValue="">
            <option value="">Any</option>
            <option value="SUCCEEDED">Succeeded</option>
            <option value="DENIED">Denied</option>
            <option value="FAILED">Failed</option>
          </select>
        </label>
        <button type="submit">Filter</button>
      </form>
      {all ? (
        <p>
          {windowSet ? (
            <a href={staffApi.auditCsvUrl(filter)}>Download audit (CSV)</a>
          ) : (
            'Set From and To, then Filter, to download the audit as CSV.'
          )}
        </p>
      ) : (
        <p>You see payment and refund events only.</p>
      )}
      <Records<AuditItem>
        state={load.state}
        reload={load.reload}
        offset={offset}
        onMove={setOffset}
        label="audit"
        empty="No audit records match."
        head={['Time (UTC)', 'Actor', 'Entity', 'Action', 'Result', 'Details']}
        row={(item) => ({
          key: item.id,
          cells: [
            when(item.occurredAt),
            item.actorId ?? item.actorKind,
            `${item.entityType} ${item.entityId}`,
            item.action,
            item.result,
            <code key="d">{JSON.stringify(item.details)}</code>,
          ],
        })}
      />
    </>
  );
}

function Events() {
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
        className="panel row"
        aria-label="Security event filters"
        onSubmit={(e) => submit(e)}
      >
        <label>
          Event type
          <input name="eventType" maxLength={64} />
        </label>
        <label>
          Severity
          <select name="severity" defaultValue="">
            <option value="">Any</option>
            <option value="INFO">Info</option>
            <option value="WARNING">Warning</option>
            <option value="HIGH">High</option>
            <option value="CRITICAL">Critical</option>
          </select>
        </label>
        <button type="submit">Filter events</button>
      </form>
      <Records<SecurityItem>
        state={load.state}
        reload={load.reload}
        offset={offset}
        onMove={setOffset}
        label="event"
        empty="No security events match."
        head={['Time (UTC)', 'Event', 'Severity', 'User', 'Network', 'Details']}
        row={(item) => ({
          key: item.id,
          cells: [
            when(item.occurredAt),
            item.eventType,
            item.severity,
            item.subjectUserId ?? '',
            item.networkRecorded ? 'recorded' : 'none',
            <code key="d">{JSON.stringify(item.details)}</code>,
          ],
        })}
      />
    </>
  );
}

export function AuditScreen() {
  const held = useStaffLoad(
    (signal) => staffApi.permissions(signal),
    'permissions',
  );
  if (held.state.status === 'loading') {
    return <output>Loading</output>;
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
        <h2>Audit</h2>
        <p role="alert">You do not have permission to see the audit records.</p>
      </section>
    );
  }
  const all = has('audit:read_all');
  return (
    <section>
      <h2>Audit</h2>
      <h3>Audit log</h3>
      <Log all={all} />
      {all ? (
        <>
          <h3>Security events</h3>
          <Events />
        </>
      ) : null}
    </section>
  );
}
