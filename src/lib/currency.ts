import type { CurrencyCode, Language } from '../types';
import { getCurrentLanguage, getLocale, getTranslations } from './i18n';

export interface CurrencyOption {
  code: CurrencyCode;
  symbol: string;
  country: string;
  name: string;
}

export const DEFAULT_CURRENCY: CurrencyCode = 'RUB';

export const SUPPORTED_CURRENCIES: CurrencyOption[] = [
  { code: 'RUB', symbol: '₽', country: 'Russia', name: 'Russian Ruble' },
  { code: 'USD', symbol: '$', country: 'USA', name: 'US Dollar' },
  { code: 'VND', symbol: '₫', country: 'Vietnam', name: 'Vietnamese Dong' },
  { code: 'AMD', symbol: '֏', country: 'Armenia', name: 'Armenian Dram' },
  { code: 'THB', symbol: '฿', country: 'Thailand', name: 'Thai Baht' },
  { code: 'RSD', symbol: 'дин.', country: 'Serbia', name: 'Serbian Dinar' },
  { code: 'ARS', symbol: '$', country: 'Argentina', name: 'Argentine Peso' },
  { code: 'GEL', symbol: '₾', country: 'Georgia', name: 'Georgian Lari' },
  { code: 'BYN', symbol: 'Br', country: 'Belarus', name: 'Belarusian Ruble' },
  { code: 'KZT', symbol: '₸', country: 'Kazakhstan', name: 'Kazakhstani Tenge' },
];

const CURRENCY_MAP = new Map<CurrencyCode, CurrencyOption>(
  SUPPORTED_CURRENCIES.map((item) => [item.code, item])
);

export function normalizeCurrency(val?: unknown): CurrencyCode {
  if (!val) return DEFAULT_CURRENCY;
  const upper = String(val).trim().toUpperCase() as CurrencyCode;
  return CURRENCY_MAP.has(upper) ? upper : DEFAULT_CURRENCY;
}

export function getCurrencyOption(code?: CurrencyCode | string | null): CurrencyOption {
  const normalized = normalizeCurrency(code);
  return CURRENCY_MAP.get(normalized) || SUPPORTED_CURRENCIES[0];
}

export function getCurrencySymbol(code?: CurrencyCode | string | null): string {
  return getCurrencyOption(code).symbol;
}

export function getCurrencyCode(code?: CurrencyCode | string | null): CurrencyCode {
  return normalizeCurrency(code);
}

export function getCurrencySelectLabel(opt: CurrencyOption, lang?: Language): string {
  const t = getTranslations(lang);
  const localizedCountry = t.currency.countries[opt.code] || opt.country;
  const localizedName = t.currency.names[opt.code] || opt.name;
  const countryOrName = opt.code === 'RUB' ? localizedName : localizedCountry;
  return `${opt.code} (${opt.symbol}) — ${countryOrName}`;
}

export function formatMoney(
  amount: number,
  code?: CurrencyCode | string | null,
  lang?: Language
): string {
  const safe = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  const symbol = getCurrencySymbol(code);
  const resolvedLang = lang || getCurrentLanguage();
  return `${safe.toLocaleString(getLocale(resolvedLang))} ${symbol}`;
}
