import React from 'react';
import type { Language } from '../types';
import { useLanguage } from '../contexts/LanguageContext';

interface LanguageSwitcherProps {
  variant?: 'light' | 'dark' | 'subtle';
  size?: 'sm' | 'md';
  onAfterChange?: (lang: Language) => void;
  className?: string;
}

export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({
  variant = 'light',
  size = 'sm',
  onAfterChange,
  className = '',
}) => {
  const { lang, setLang, t } = useLanguage();

  const handleSelect = (next: Language) => {
    if (next === lang) return;
    setLang(next);
    onAfterChange?.(next);
  };

  const containerStyle =
    variant === 'dark'
      ? 'bg-slate-800/90 border-slate-700 text-slate-300'
      : variant === 'subtle'
      ? 'bg-slate-100 border-slate-200 text-slate-600'
      : 'bg-slate-100 border-slate-200/80 text-slate-600 shadow-xs';

  const activeStyle =
    variant === 'dark'
      ? 'bg-indigo-600 text-white shadow-xs'
      : 'bg-white text-indigo-700 shadow-xs border border-slate-200/60';

  const inactiveStyle =
    variant === 'dark'
      ? 'text-slate-400 hover:text-white'
      : 'text-slate-500 hover:text-slate-800';

  const pad = size === 'md' ? 'px-2.5 py-1 text-xs' : 'px-2 py-0.5 text-[11px]';

  return (
    <div
      role="group"
      aria-label={t.header.switchLanguageTitle}
      title={t.header.switchLanguageTitle}
      className={`inline-flex items-center rounded-xl border p-0.5 shrink-0 ${containerStyle} ${className}`}
    >
      <button
        type="button"
        onClick={() => handleSelect('ru')}
        className={`${pad} rounded-lg font-bold tracking-wide transition-all cursor-pointer ${
          lang === 'ru' ? activeStyle : inactiveStyle
        }`}
      >
        RU
      </button>
      <button
        type="button"
        onClick={() => handleSelect('en')}
        className={`${pad} rounded-lg font-bold tracking-wide transition-all cursor-pointer ${
          lang === 'en' ? activeStyle : inactiveStyle
        }`}
      >
        EN
      </button>
    </div>
  );
};
