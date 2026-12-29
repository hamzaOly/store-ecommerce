import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { authApi, cartApi, type Cart, type Session } from './api';
import { isCurrency, type Currency } from './i18n/money';

const CURRENCY_KEY = 'store.currency';

function savedCurrency(): Currency {
  try {
    const saved = window.localStorage.getItem(CURRENCY_KEY);
    return isCurrency(saved) ? saved : 'JOD';
  } catch {
    return 'JOD';
  }
}

type SessionState =
  | { status: 'loading' }
  | { status: 'anonymous' }
  | { status: 'signedIn'; session: Session };

type StoreValue = {
  session: SessionState;
  cart: Cart | null;
  currency: Currency;
  setCurrency: (currency: Currency) => void;
  loadFailed: boolean;
  refresh: () => Promise<void>;
  setCart: (cart: Cart) => void;
  signOut: () => Promise<void>;
};

const StoreContext = createContext<StoreValue | null>(null);

type Loaded = {
  found: Session | null | undefined;
  cart: Cart | undefined;
  failed: boolean;
};

async function load(currency: Currency): Promise<Loaded> {
  let failed = false;
  const found = await authApi.session().catch(() => {
    failed = true;
    return undefined;
  });
  const cart = await cartApi.get(currency).catch(() => {
    failed = true;
    return undefined;
  });
  return { found, cart, failed };
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionState>({ status: 'loading' });
  const [cart, setCart] = useState<Cart | null>(null);
  const [currency, setCurrencyState] = useState<Currency>(savedCurrency);
  const [loadFailed, setLoadFailed] = useState(false);

  const apply = useCallback((loaded: Loaded) => {
    if (loaded.found !== undefined) {
      setSession(
        loaded.found === null
          ? { status: 'anonymous' }
          : { status: 'signedIn', session: loaded.found },
      );
    }
    if (loaded.cart !== undefined) {
      setCart(loaded.cart);
    }
    setLoadFailed(loaded.failed);
  }, []);

  const refresh = useCallback(async () => {
    apply(await load(currency));
  }, [apply, currency]);

  const setCurrency = useCallback((next: Currency) => {
    setCurrencyState(next);
    try {
      window.localStorage.setItem(CURRENCY_KEY, next);
    } catch {
      return;
    }
  }, []);

  useEffect(() => {
    let live = true;
    load(currency).then(
      (loaded) => {
        if (live) {
          apply(loaded);
        }
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [apply, currency]);

  const signOut = useCallback(async () => {
    await authApi.signOut().catch(() => undefined);
    await refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({
      session,
      cart,
      currency,
      setCurrency,
      loadFailed,
      refresh,
      setCart,
      signOut,
    }),
    [session, cart, currency, setCurrency, loadFailed, refresh, signOut],
  );
  return (
    <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
  );
}

export function useStore(): StoreValue {
  const value = useContext(StoreContext);
  if (value === null) {
    throw new Error('useStore outside StoreProvider');
  }
  return value;
}
