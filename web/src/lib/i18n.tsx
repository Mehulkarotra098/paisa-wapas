import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { en, type Key, type Messages, type Params } from '../locales/en';
import { hi } from '../locales/hi';
import { safeStorage } from './hooks';

export type Locale = 'en' | 'hi';
const TABLE: Record<Locale, Messages> = { en, hi };

interface I18n {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: (key: Key, params?: Params) => string;
  has: (key: string) => key is Key;
}
const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const store = safeStorage();
  const [locale, setLocaleState] = useState<Locale>(() => (store.get('pw-locale') === 'hi' ? 'hi' : 'en'));
  useEffect(() => {
    document.documentElement.lang = locale === 'en' ? 'en-IN' : 'hi-Latn';
  }, [locale]);
  // keep stage frames (same-origin iframes) and other tabs on the same language
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'pw-locale') setLocaleState(e.newValue === 'hi' ? 'hi' : 'en');
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  const setLocale = useCallback(
    (l: Locale) => {
      setLocaleState(l);
      store.set('pw-locale', l);
    },
    [store],
  );
  const value = useMemo<I18n>(() => {
    const table = TABLE[locale];
    return {
      locale,
      setLocale,
      t: (key, params = {}) => {
        const m = table[key] ?? en[key];
        return typeof m === 'function' ? m(params) : (m as string);
      },
      has: (key: string): key is Key => key in en,
    };
  }, [locale, setLocale]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n() {
  const v = useContext(Ctx);
  if (!v) throw new Error('I18nProvider missing');
  return v;
}
