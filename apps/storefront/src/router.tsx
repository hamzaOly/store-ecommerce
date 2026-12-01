import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { SORTS, type ListQuery, type Sort } from './api';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export type Route =
  | { name: 'list'; query: ListQuery }
  | { name: 'product'; slug: string }
  | { name: 'notFound' };

export function parseList(search: string): ListQuery {
  const params = new URLSearchParams(search);
  const q = params.get('q')?.trim().slice(0, 64);
  const category = params.get('category') ?? undefined;
  const sort = params.get('sort') ?? 'newest';
  const page = Number(params.get('page') ?? '1');
  return {
    q: q === undefined || q === '' ? undefined : q,
    category:
      category !== undefined && SLUG.test(category) ? category : undefined,
    sort: (SORTS as readonly string[]).includes(sort)
      ? (sort as Sort)
      : 'newest',
    page: Number.isInteger(page) && page >= 1 && page <= 1000 ? page : 1,
  };
}

export function parseRoute(pathname: string, search: string): Route {
  if (pathname === '/') {
    return { name: 'list', query: parseList(search) };
  }
  const product = /^\/p\/([^/]+)$/.exec(pathname);
  if (product !== null && product[1] !== undefined && SLUG.test(product[1])) {
    return { name: 'product', slug: product[1] };
  }
  return { name: 'notFound' };
}

export function listHref(query: ListQuery): string {
  const params = new URLSearchParams();
  if (query.q !== undefined) {
    params.set('q', query.q);
  }
  if (query.category !== undefined) {
    params.set('category', query.category);
  }
  if (query.sort !== 'newest') {
    params.set('sort', query.sort);
  }
  if (query.page !== 1) {
    params.set('page', String(query.page));
  }
  const text = params.toString();
  return text === '' ? '/' : `/?${text}`;
}

type RouterValue = { route: Route; navigate: (to: string) => void };

const RouterContext = createContext<RouterValue | null>(null);

function current(): Route {
  return parseRoute(window.location.pathname, window.location.search);
}

export function RouterProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<Route>(current);

  useEffect(() => {
    const onPop = () => setRoute(current());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((to: string) => {
    window.history.pushState(null, '', to);
    setRoute(current());
    window.scrollTo?.(0, 0);
  }, []);

  const value = useMemo(() => ({ route, navigate }), [route, navigate]);
  return (
    <RouterContext.Provider value={value}>{children}</RouterContext.Provider>
  );
}

export function useRouter(): RouterValue {
  const value = useContext(RouterContext);
  if (value === null) {
    throw new Error('useRouter outside RouterProvider');
  }
  return value;
}

export function Link({
  to,
  children,
  className,
  'aria-current': ariaCurrent,
}: {
  to: string;
  children: ReactNode;
  className?: string;
  'aria-current'?: 'page';
}) {
  const { navigate } = useRouter();
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    navigate(to);
  };
  return (
    <a
      href={to}
      onClick={onClick}
      className={className}
      aria-current={ariaCurrent}
    >
      {children}
    </a>
  );
}
