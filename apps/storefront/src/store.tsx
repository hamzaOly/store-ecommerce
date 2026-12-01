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
  refresh: () => Promise<void>;
  setCart: (cart: Cart) => void;
  signOut: () => Promise<void>;
};

const StoreContext = createContext<StoreValue | null>(null);

async function load(): Promise<[Session | null, Cart | null]> {
  const found = await authApi.session().catch(() => null);
  const cart = await cartApi.get().catch(() => null);
  return [found, cart];
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionState>({ status: 'loading' });
  const [cart, setCart] = useState<Cart | null>(null);

  const apply = useCallback((found: Session | null, nextCart: Cart | null) => {
    setSession(
      found === null
        ? { status: 'anonymous' }
        : { status: 'signedIn', session: found },
    );
    setCart(nextCart);
  }, []);

  const refresh = useCallback(async () => {
    const [found, nextCart] = await load();
    apply(found, nextCart);
  }, [apply]);

  useEffect(() => {
    let live = true;
    load().then(
      ([found, nextCart]) => {
        if (live) {
          apply(found, nextCart);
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
    () => ({ session, cart, refresh, setCart, signOut }),
    [session, cart, refresh, signOut],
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
