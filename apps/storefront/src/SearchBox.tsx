import { useRef, useState, type FormEvent } from 'react';
import type { ListQuery } from './api';
import { useLocale } from './i18n/locale';
import { listHref, useRouter } from './router';

const FRESH: ListQuery = { sort: 'newest', page: 1 };

export function SearchBox({ className = '' }: { className?: string }) {
  const { route } = useRouter();
  const current = route.name === 'list' ? route.query : FRESH;
  return <Box key={current.q ?? ''} query={current} className={className} />;
}

function Box({ query, className }: { query: ListQuery; className: string }) {
  const { t } = useLocale();
  const { navigate } = useRouter();
  const [text, setText] = useState(query.q ?? '');
  const input = useRef<HTMLInputElement>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const q = text.trim();
    navigate(listHref({ ...query, q: q === '' ? undefined : q, page: 1 }));
  };
  const control =
    'absolute top-0 flex size-11 items-center justify-center rounded-full text-ink focus-visible:outline-2 focus-visible:outline-reef lg:size-12';
  return (
    <search className={className}>
      <form onSubmit={submit} className="relative">
        <label htmlFor="search" className="sr-only">
          {t('catalog.searchLabel')}
        </label>
        <input
          ref={input}
          id="search"
          type="search"
          maxLength={64}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('catalog.searchLabel')}
          className="h-11 w-full rounded-full border border-field bg-muted ps-11 pe-11 text-base text-ink placeholder:text-subtle focus:outline-2 focus:outline-reef lg:h-12 lg:ps-12 lg:pe-12 [&::-webkit-search-cancel-button]:appearance-none"
        />
        <button
          type="submit"
          aria-label={t('catalog.searchButton')}
          className={`${control} start-0`}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="size-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
        </button>
        {text !== '' && (
          <button
            type="button"
            aria-label={t('catalog.searchClear')}
            onClick={() => {
              setText('');
              input.current?.focus();
            }}
            className={`${control} end-0`}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="size-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        )}
      </form>
    </search>
  );
}
