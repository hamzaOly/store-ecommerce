import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  DIRECTION,
  LOCALES,
  interpolate,
  type Locale,
} from '../../i18n/messages';
import { STAFF_MESSAGES, type StaffKey } from './messages';

const STORAGE_KEY = 'store.staff.locale';

type Vars = Record<string, string | number>;
type Value = {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: (key: StaffKey, vars?: Vars) => string;
};

const FALLBACK: Value = {
  locale: 'en',
  setLocale: () => undefined,
  t: (key, vars) => interpolate(STAFF_MESSAGES.en[key], vars),
};

const Context = createContext<Value>(FALLBACK);

function isLocale(value: unknown): value is Locale {
  return (
    typeof value === 'string' && (LOCALES as readonly string[]).includes(value)
  );
}

function initial(): Locale {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return isLocale(saved) ? saved : 'ar';
  } catch {
    return 'ar';
  }
}

export function StaffLocaleProvider({
  children,
  start,
}: {
  children: ReactNode;
  start?: Locale;
}) {
  const [locale, setState] = useState<Locale>(() => start ?? initial());

  useEffect(() => {
    const root = document.documentElement;
    root.lang = locale;
    root.dir = DIRECTION[locale];
    document.title = STAFF_MESSAGES[locale]['staff.title'];
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    setState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      return;
    }
  }, []);

  const value = useMemo<Value>(
    () => ({
      locale,
      setLocale,
      t: (key, vars) => interpolate(STAFF_MESSAGES[locale][key], vars),
    }),
    [locale, setLocale],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useStaffLocale(): Value {
  return useContext(Context);
}
