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

type SessionState =
  | { status: 'loading' }
  | { status: 'anonymous' }
  | { status: 'signedIn'; session: Session };

type StoreValue = {
  session: SessionState;
  cart: Cart | null;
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

async function load(): Promise<Loaded> {
  let failed = false;
  const found = await authApi.session().catch(() => {
    failed = true;
    return undefined;
  });
  const cart = await cartApi.get().catch(() => {
    failed = true;
    return undefined;
  });
  return { found, cart, failed };
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionState>({ status: 'loading' });
  const [cart, setCart] = useState<Cart | null>(null);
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
    apply(await load());
  }, [apply]);

  useEffect(() => {
    let live = true;
    load().then(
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
  }, [apply]);

  const signOut = useCallback(async () => {
    await authApi.signOut().catch(() => undefined);
    await refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({ session, cart, loadFailed, refresh, setCart, signOut }),
    [session, cart, loadFailed, refresh, signOut],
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
