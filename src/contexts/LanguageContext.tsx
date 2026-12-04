import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Language } from '../types';
import {
  detectInitialLanguage,
  getLocale,
  getStoredLanguage,
  normalizeLanguage,
  setStoredLanguage,
  TRANSLATIONS,
  type TranslationDict,
} from '../lib/i18n';

interface LanguageContextValue {
  lang: Language;
  locale: 'ru-RU' | 'en-US';
  setLang: (next: Language) => void;
  applyProfileLanguageIfUnset: (profileLang?: unknown) => void;
  t: TranslationDict;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Language>(() => detectInitialLanguage());

  const setLang = useCallback((next: Language) => {
    setStoredLanguage(next);
    setLangState(next);
  }, []);

  const applyProfileLanguageIfUnset = useCallback((profileLang?: unknown) => {
    const stored = getStoredLanguage();
    if (stored) return;
    const normalized = normalizeLanguage(profileLang);
    if (normalized) {
      setStoredLanguage(normalized);
      setLangState(normalized);
    }
  }, []);

  const t = useMemo(() => TRANSLATIONS[lang] || TRANSLATIONS.ru, [lang]);
  const locale = useMemo(() => getLocale(lang), [lang]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = lang;
    document.title = t.brand.pageTitle;

    const descMeta = document.querySelector('meta[name="description"]');
    if (descMeta) {
      descMeta.setAttribute('content', t.brand.pageDescription);
    }
    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) {
      ogTitle.setAttribute('content', t.brand.pageTitle);
    }
    const ogDesc = document.querySelector('meta[property="og:description"]');
    if (ogDesc) {
      ogDesc.setAttribute('content', t.brand.pageDescription);
    }
  }, [lang, t]);

  const value = useMemo<LanguageContextValue>(
    () => ({
      lang,
      locale,
      setLang,
      applyProfileLanguageIfUnset,
      t,
    }),
    [lang, locale, setLang, applyProfileLanguageIfUnset, t]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return ctx;
}
