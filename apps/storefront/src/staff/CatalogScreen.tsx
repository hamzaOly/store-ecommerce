import { Fragment, useState, type FormEvent } from 'react';
import { field } from './form';
import { staffApi } from './api';
import { useLabel } from './i18n/labels';
import { useStaffLocale } from './i18n/locale';
import { Ask } from './Ask';
import { ProductEditor } from './ProductEditor';
import { TableScroll } from './TableScroll';
import { useGuarded } from './useGuarded';
import { useStaffLoad } from './useStaffLoad';

const PAGE = 20;

export function CatalogScreen() {
  const { t, locale } = useStaffLocale();
  const label = useLabel();
  const [selected, setSelected] = useState<string | null | undefined>(
    undefined,
  );
  const [carried, setCarried] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [offset, setOffset] = useState(0);
  const [asking, setAsking] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const guard = useGuarded(setProblem);
  const categories = useStaffLoad(
    (signal) => staffApi.categories(signal),
    'categories',
  );
  const list = useStaffLoad(
    (signal) => staffApi.products({ q, status, offset }, signal),
    `list:${q}:${status}:${offset}`,
  );

  function remove(id: string, name: string) {
    setAsking(null);
    setNotice(null);
    setProblem(null);
    void guard.run(async () => {
      await staffApi.productStatus(id, 'archive');
      setNotice(t('catalog.deleteDone', { name }));
      list.reload();
    });
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setOffset(0);
    setQ(field(form, 'q').trim());
    setStatus(field(form, 'status'));
  }

  if (selected !== undefined) {
    return (
      <ProductEditor
        key={selected ?? 'new'}
        id={selected}
        categories={
          categories.state.status === 'ready' ? categories.state.data.items : []
        }
        initialNotice={carried}
        onOpen={(opened, message) => {
          setCarried(message ?? null);
          setSelected(opened);
        }}
        onBack={() => {
          setCarried(null);
          setSelected(undefined);
          list.reload();
        }}
      />
    );
  }

  return (
    <section>
      <h2>{t('catalog.title')}</h2>
      <div className="toolbar">
        <form
          aria-label={t('catalog.search')}
          onSubmit={search}
          className="row"
        >
          <label>
            {t('catalog.search')}
            <input name="q" maxLength={64} defaultValue={q} />
          </label>
          <label>
            {t('common.status')}
            <select name="status" defaultValue={status}>
              <option value="">{t('common.all')}</option>
              <option value="DRAFT">{label('DRAFT')}</option>
              <option value="ACTIVE">{label('ACTIVE')}</option>
              <option value="ARCHIVED">{t('catalog.deleted')}</option>
            </select>
          </label>
          <button type="submit">{t('catalog.search')}</button>
        </form>
        <button
          type="button"
          className="primary"
          onClick={() => setSelected(null)}
        >
          {t('catalog.new')}
        </button>
      </div>
      {guard.prompt}
      {notice === null ? null : <output>{notice}</output>}
      {problem === null ? null : <p role="alert">{problem}</p>}
      {list.state.status === 'loading' ? (
        <output>{t('common.loading')}</output>
      ) : null}
      {list.state.status === 'error' ? (
        <p role="alert">
          {t('catalog.error')}{' '}
          <button type="button" onClick={list.reload}>
            {t('common.retry')}
          </button>
        </p>
      ) : null}
      {list.state.status === 'ready' ? (
        <>
          <TableScroll label={t('catalog.title')}>
            <table className="product-list">
              <thead>
                <tr>
                  <th>{t('catalog.name')}</th>
                  <th>{t('catalog.slug')}</th>
                  <th>{t('common.status')}</th>
                  <th>
                    <span className="sr">{t('common.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.state.data.items.map((item) => {
                  const name = locale === 'ar' ? item.nameAr : item.nameEn;
                  return (
                    <Fragment key={item.id}>
                      <tr>
                        <td>{name}</td>
                        <td dir="ltr">{item.slug}</td>
                        <td>
                          <span className="pill">
                            {item.status === 'ARCHIVED'
                              ? t('catalog.deleted')
                              : label(item.status)}
                          </span>
                        </td>
                        <td>
                          <div className="row">
                            <button
                              type="button"
                              aria-label={t('catalog.open', { name })}
                              onClick={() => setSelected(item.id)}
                            >
                              {t('common.open')}
                            </button>
                            {item.status !== 'ARCHIVED' ? (
                              <button
                                type="button"
                                className="danger"
                                aria-label={t('catalog.deleteName', { name })}
                                onClick={() => setAsking(item.id)}
                              >
                                {t('catalog.delete')}
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                      {asking === item.id ? (
                        <tr>
                          <td colSpan={4}>
                            <Ask
                              action={t('catalog.deleteAction', { name })}
                              onNo={() => setAsking(null)}
                              onYes={() => remove(item.id, name)}
                            />
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
          {list.state.data.items.length === 0 ? (
            <p className="empty">{t('catalog.empty')}</p>
          ) : null}
          <div className="row pager">
            <button
              type="button"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE))}
            >
              {t('common.previous')}
            </button>
            <span>{t('catalog.count', { count: list.state.data.total })}</span>
            <button
              type="button"
              disabled={offset + PAGE >= list.state.data.total}
              onClick={() => setOffset(offset + PAGE)}
            >
              {t('common.next')}
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}
