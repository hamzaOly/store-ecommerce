import { useState, type FormEvent } from 'react';
import { field } from './form';
import { staffApi } from './api';
import { ProductEditor } from './ProductEditor';
import { useStaffLoad } from './useStaffLoad';

const PAGE = 20;

export function CatalogScreen() {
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
      <h2>Products</h2>
      <div className="row">
        <form aria-label="Search" onSubmit={search} className="row">
          <label>
            Search
            <input name="q" maxLength={64} defaultValue={q} />
          </label>
          <label>
            Status
            <select name="status" defaultValue={status}>
              <option value="">All</option>
              <option value="ACTIVE">Active</option>
              <option value="ARCHIVED">Archived</option>
            </select>
          </label>
          <button type="submit">Search</button>
        </form>
        <button type="button" onClick={() => setSelected(null)}>
          New product
        </button>
      </div>
      {list.state.status === 'loading' ? <output>Loading</output> : null}
      {list.state.status === 'error' ? (
        <p role="alert">
          Could not load products.{' '}
          <button type="button" onClick={list.reload}>
            Retry
          </button>
        </p>
      ) : null}
      {list.state.status === 'ready' ? (
        <>
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Slug</th>
                <th>Status</th>
                <th>
                  <span className="sr">Open</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.state.data.items.map((item) => (
                <tr key={item.id}>
                  <td>{item.nameEn}</td>
                  <td>{item.slug}</td>
                  <td>{item.status}</td>
                  <td>
                    <button
                      type="button"
                      aria-label={`Open ${item.nameEn}`}
                      onClick={() => setSelected(item.id)}
                    >
                      Open
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.state.data.items.length === 0 ? <p>No products.</p> : null}
          <div className="row">
            <button
              type="button"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE))}
            >
              Previous
            </button>
            <span>{list.state.data.total} products</span>
            <button
              type="button"
              disabled={offset + PAGE >= list.state.data.total}
              onClick={() => setOffset(offset + PAGE)}
            >
              Next
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}
