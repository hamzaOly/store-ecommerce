import { useState, type FormEvent } from 'react';
import { field } from './form';
import { staffApi } from './api';
import { useLabel } from './i18n/labels';
import { useStaffLocale } from './i18n/locale';
import { ProductEditor } from './ProductEditor';
import { useStaffLoad } from './useStaffLoad';
import { TableScroll } from './TableScroll';

const PAGE = 20;

export function CatalogScreen() {
  const { t, locale } = useStaffLocale();
  const label = useLabel();
  const [selected, setSelected] = useState<string | null | undefined>(
    undefined,
  );
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [offset, setOffset] = useState(0);
  const categories = useStaffLoad(
    (signal) => staffApi.categories(signal),
    'categories',
  );
  const list = useStaffLoad(
    (signal) => staffApi.products({ q, status, offset }, signal),
    `list:${q}:${status}:${offset}`,
  );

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
        onOpen={setSelected}
        onBack={() => {
          setSelected(undefined);
          list.reload();
        }}
      />
    );
  }

  return (
    <section>
      <h2>{t('catalog.title')}</h2>
      <div className="row">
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
              <option value="ACTIVE">{label('ACTIVE')}</option>
              <option value="ARCHIVED">{label('ARCHIVED')}</option>
            </select>
          </label>
          <button type="submit">{t('catalog.search')}</button>
        </form>
        <button type="button" onClick={() => setSelected(null)}>
          {t('catalog.new')}
        </button>
      </div>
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
            <table>
              <thead>
                <tr>
                  <th>{t('catalog.name')}</th>
                  <th>{t('catalog.slug')}</th>
                  <th>{t('common.status')}</th>
                  <th>
                    <span className="sr">{t('common.open')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.state.data.items.map((item) => (
                  <tr key={item.id}>
                    <td>{locale === 'ar' ? item.nameAr : item.nameEn}</td>
                    <td dir="ltr">{item.slug}</td>
                    <td>
                      <span className="pill">{label(item.status)}</span>
                    </td>
                    <td>
                      <button
                        type="button"
                        aria-label={t('catalog.open', {
                          name: locale === 'ar' ? item.nameAr : item.nameEn,
                        })}
                        onClick={() => setSelected(item.id)}
                      >
                        {t('common.open')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
          {list.state.data.items.length === 0 ? (
            <p className="empty">{t('catalog.empty')}</p>
          ) : null}
          <div className="row">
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
