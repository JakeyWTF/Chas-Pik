import { supabase } from '../lib/supabase';
import bcrypt from 'bcryptjs';
import { User, Shift, PlannedShift, MonthStats, PlanStats, FixedPattern, ScheduleMode, RateType, LinkedPointAccount, CurrencyCode, Language, SuperadminShiftEntry } from '../types';
import { DEFAULT_CURRENCY, getCurrencySymbol, normalizeCurrency } from '../lib/currency';
import { getCurrentLanguage, getLocale, getTranslations, normalizeLanguage } from '../lib/i18n';

/**
 * Calculates hours worked between start and end time (handling overnight shifts).
 */
export function calculateHoursWorked(start: string, end: string): number {
  if (!start || !end) return 0;
  const [startH, startM] = start.split(':').map(Number);
  const [endH, endM] = end.split(':').map(Number);
  const startMinutes = (startH || 0) * 60 + (startM || 0);
  let endMinutes = (endH || 0) * 60 + (endM || 0);

  if (endMinutes <= startMinutes) {
    endMinutes += 24 * 60;
  }
  const diffMinutes = endMinutes - startMinutes;
  return Number((diffMinutes / 60).toFixed(2));
}

/**
 * Formats time string to HH:MM format
 */
export function formatTimeHHMM(timeStr?: string): string {
  if (!timeStr) return '12:00';
  const parts = timeStr.split(':');
  if (parts.length >= 2) {
    return `${parts[0].padStart(2, '0')}:${parts[1].padStart(2, '0')}`;
  }
  return timeStr;
}

/**
 * Normalizes payment/rate type from various English and Russian aliases
 */
export function normalizeRateType(val: any): RateType {
  if (!val) return 'hourly';
  const str = String(val).toLowerCase().trim();
  if (
    str === 'fixed_shift' ||
    str === 'fixed' ||
    str === 'flat' ||
    str.includes('оклад') ||
    str.includes('выход') ||
    str.includes('фикс')
  ) {
    return 'fixed_shift';
  }
  if (str === 'combined' || str.includes('комбин')) {
    return 'combined';
  }
  if (str === 'percent' || str.includes('%') || str.includes('процент') || str.includes('касс') || str.includes('продаж')) {
    return 'percent';
  }
  return 'hourly';
}

export interface ShiftBreakdown {
  baseEarned: number;
  personalPercentEarned: number;
  sharedPercentEarned: number;
  tips: number;
  totalEarned: number;
  formulaText: string;
  parts: Array<{ label: string; amount: number; detail?: string }>;
}

/**
 * Calculates complete breakdown of earnings (Base, Personal %, General %, Tips, and Formula text)
 */
export function calculateShiftBreakdown(params: {
  hoursWorked: number;
  rateType?: RateType | string;
  hourlyRate?: number;
  shiftFlatRate?: number;
  salesPercent?: number;
  personalSales?: number;
  sharedSalesPercent?: number;
  sharedSales?: number;
  tips?: number;
  currency?: CurrencyCode | string;
  lang?: Language;
}): ShiftBreakdown {
  const {
    hoursWorked = 0,
    rateType = 'hourly',
    hourlyRate = 350,
    shiftFlatRate = 0,
    salesPercent = 0,
    personalSales = 0,
    sharedSalesPercent = 0,
    sharedSales = 0,
    tips = 0,
    currency = DEFAULT_CURRENCY,
    lang,
  } = params;

  const resolvedLang = lang || getCurrentLanguage();
  const locale = getLocale(resolvedLang);
  const t = getTranslations(resolvedLang);
  const sym = getCurrencySymbol(currency);
  const normalized = normalizeRateType(rateType);

  let baseEarned = 0;
  let personalPercentEarned = 0;
  let sharedPercentEarned = 0;

  if (normalized === 'hourly') {
    baseEarned = Math.round(hoursWorked * hourlyRate);
  } else if (normalized === 'fixed_shift') {
    baseEarned = Math.round(shiftFlatRate);
  } else if (normalized === 'percent') {
    personalPercentEarned = Math.round(((personalSales || 0) * (salesPercent || 0)) / 100);
    sharedPercentEarned = Math.round(((sharedSales || 0) * (sharedSalesPercent || 0)) / 100);
  } else if (normalized === 'combined') {
    const hourlyPart = hoursWorked * (hourlyRate || 0);
    baseEarned = Math.round(hourlyPart + (shiftFlatRate || 0));
    personalPercentEarned = Math.round(((personalSales || 0) * (salesPercent || 0)) / 100);
    sharedPercentEarned = Math.round(((sharedSales || 0) * (sharedSalesPercent || 0)) / 100);
  }

  // Also support custom entered percentages if employee has them configured
  if (normalized !== 'percent' && normalized !== 'combined') {
    if (salesPercent > 0 && personalSales > 0) {
      personalPercentEarned = Math.round((personalSales * salesPercent) / 100);
    }
    if (sharedSalesPercent > 0 && sharedSales > 0) {
      sharedPercentEarned = Math.round((sharedSales * sharedSalesPercent) / 100);
    }
  }

  const safeTips = Math.round(tips || 0);
  const totalEarned = baseEarned + personalPercentEarned + sharedPercentEarned + safeTips;

  const parts: Array<{ label: string; amount: number; detail?: string }> = [];
  const hShort = t.common.hoursShort;
  const perH = t.common.perHourShort;

  if (baseEarned > 0 || (personalPercentEarned === 0 && sharedPercentEarned === 0)) {
    let baseDetail = '';
    if (normalized === 'fixed_shift') {
      baseDetail = `${t.rates.fixedBasePrefix} ${shiftFlatRate.toLocaleString(locale)} ${sym}`;
    } else if (normalized === 'hourly') {
      baseDetail = `${hoursWorked}${hShort} × ${hourlyRate} ${sym}${perH}`;
    } else if (normalized === 'combined') {
      if (hoursWorked > 0 && hourlyRate > 0 && shiftFlatRate > 0) {
        baseDetail = `${hoursWorked}${hShort} × ${hourlyRate} ${sym} + ${t.rates.fixedBasePrefix.toLowerCase()} ${shiftFlatRate} ${sym}`;
      } else if (shiftFlatRate > 0) {
        baseDetail = `${t.rates.fixedBasePrefix} ${shiftFlatRate.toLocaleString(locale)} ${sym}`;
      } else {
        baseDetail = `${hoursWorked}${hShort} × ${hourlyRate} ${sym}${perH}`;
      }
    }
    parts.push({
      label: shiftFlatRate > 0 && (!hourlyRate || hourlyRate === 0) ? t.rates.fixedBaseLabel : t.rates.baseRateLabel,
      amount: baseEarned,
      detail: baseDetail || `${baseEarned} ${sym}`,
    });
  }

  if (salesPercent > 0 || personalPercentEarned > 0) {
    parts.push({
      label: t.rates.personalPercentLabel,
      amount: personalPercentEarned,
      detail: `${salesPercent}% ${t.rates.ofWord} ${personalSales.toLocaleString(locale)} ${sym}`,
    });
  }

  if (sharedSalesPercent > 0 || sharedPercentEarned > 0) {
    parts.push({
      label: t.rates.sharedPercentLabel,
      amount: sharedPercentEarned,
      detail: `${sharedSalesPercent}% ${t.rates.ofWord} ${(sharedSales || 0).toLocaleString(locale)} ${sym}`,
    });
  }

  if (safeTips > 0) {
    parts.push({
      label: t.rates.tipsLabel,
      amount: safeTips,
      detail: t.rates.tipsDetail,
    });
  }

  const formulaSegments = parts.map((p) => {
    if (p.detail) return `${p.detail} (${p.amount.toLocaleString(locale)} ${sym})`;
    return `${p.label} (${p.amount.toLocaleString(locale)} ${sym})`;
  });
  const formulaText = formulaSegments.length > 0 ? formulaSegments.join(' + ') : `${totalEarned} ${sym}`;

  return {
    baseEarned,
    personalPercentEarned,
    sharedPercentEarned,
    tips: safeTips,
    totalEarned,
    formulaText,
    parts,
  };
}

/**
 * Calculates planned earned money based on employee payment_type / rateType
 */
export function calculatePlannedEarned(params: {
  hoursWorked: number;
  rateType?: RateType | string;
  hourlyRate?: number;
  shiftFlatRate?: number;
  salesPercent?: number;
  plannedSales?: number;
  sharedSalesPercent?: number;
  plannedSharedSales?: number;
  currency?: CurrencyCode | string;
  lang?: Language;
}): number {
  const {
    hoursWorked = 0,
    rateType = 'hourly',
    hourlyRate = 350,
    shiftFlatRate = 0,
    salesPercent = 0,
    plannedSales = 0,
    sharedSalesPercent = 0,
    plannedSharedSales = 0,
    currency = DEFAULT_CURRENCY,
    lang,
  } = params;

  const breakdown = calculateShiftBreakdown({
    hoursWorked,
    rateType,
    hourlyRate,
    shiftFlatRate,
    salesPercent,
    personalSales: plannedSales,
    sharedSalesPercent,
    sharedSales: plannedSharedSales,
    tips: 0,
    currency,
    lang,
  });

  return breakdown.totalEarned;
}

export function isValidUuid(val?: string | null): boolean {
  if (!val) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(val).trim());
}

export function isNumericTelegramId(val?: string | null): boolean {
  if (!val) return false;
  return /^\d{4,}$/.test(String(val).trim());
}

export interface EffectivePoint {
  id: string;
  raw_code: string;
  code: string;
  name: string;
  pin: string;
  created_at: string;
}

/**
 * Parses user position metadata which may contain JSON with extra profile settings
 */
export function parseUserMetadata(row: any): {
  name: string;
  role_title: string;
  hourly_rate: number;
  default_rate_type: RateType;
  payment_type: RateType;
  shift_flat_rate: number;
  fixed_rate: number;
  sales_percent: number;
  shared_sales_percent: number;
  schedule_mode: ScheduleMode;
  fixed_pattern: FixedPattern;
  currency: CurrencyCode;
  language?: Language;
  tg_id: string;
  telegram_id?: string;
  tg_username?: string;
  tg_name?: string;
  login_alias?: string;
  profile_group_id?: string;
  is_tg_link?: boolean;
  is_system_meta?: boolean;
  is_superadmin?: boolean;
  is_point_meta_override?: boolean;
  target_point_id?: string;
  raw_point_code?: string;
  override_name?: string;
  override_code?: string;
  override_pin?: string;
  is_user_override?: boolean;
  target_user_id?: string;
  override_username?: string;
  override_role_title?: string;
  override_default_rate_type?: RateType;
  override_hourly_rate?: number;
  override_shift_flat_rate?: number;
  override_sales_percent?: number;
  override_shared_sales_percent?: number;
  has_new_password?: boolean;
  updated_at?: string;
  linked_user_id?: string;
  linked_username?: string;
  point_pin?: string;
} {
  let name = row.username || getTranslations().common.employee;
  let role_title = getTranslations().common.employee;
  let hourly_rate = 350;
  let default_rate_type: RateType = 'hourly';
  let shift_flat_rate = 0;
  let sales_percent = 0;
  let shared_sales_percent = 0;
  let schedule_mode: ScheduleMode = 'weekly';
  let fixed_pattern: FixedPattern = '2/2';
  let currency: CurrencyCode = DEFAULT_CURRENCY;
  let language: Language | undefined;
  let tg_id = row.username || row.id;
  let telegram_id: string | undefined = row.telegram_id ? String(row.telegram_id) : undefined;
  let tg_username: string | undefined;
  let tg_name: string | undefined;
  let login_alias: string | undefined;
  let profile_group_id: string | undefined;
  let is_tg_link = false;
  let is_system_meta = false;
  let is_superadmin = false;
  let is_point_meta_override = false;
  let target_point_id: string | undefined;
  let raw_point_code: string | undefined;
  let override_name: string | undefined;
  let override_code: string | undefined;
  let override_pin: string | undefined;
  let is_user_override = false;
  let target_user_id: string | undefined;
  let override_username: string | undefined;
  let override_role_title: string | undefined;
  let override_default_rate_type: RateType | undefined;
  let override_hourly_rate: number | undefined;
  let override_shift_flat_rate: number | undefined;
  let override_sales_percent: number | undefined;
  let override_shared_sales_percent: number | undefined;
  let has_new_password: boolean | undefined;
  let updated_at: string | undefined;
  let linked_user_id: string | undefined;
  let linked_username: string | undefined;
  let point_pin: string | undefined;

  // Check direct row properties first if present
  if (row.hourly_rate !== undefined && row.hourly_rate !== null) hourly_rate = Number(row.hourly_rate);
  if (row.shift_flat_rate !== undefined && row.shift_flat_rate !== null) shift_flat_rate = Number(row.shift_flat_rate);
  if (row.fixed_rate !== undefined && row.fixed_rate !== null) shift_flat_rate = Number(row.fixed_rate);
  if (row.sales_percent !== undefined && row.sales_percent !== null) sales_percent = Number(row.sales_percent);
  if (row.shared_sales_percent !== undefined && row.shared_sales_percent !== null) shared_sales_percent = Number(row.shared_sales_percent);
  if (row.common_sales_percent !== undefined && row.common_sales_percent !== null) shared_sales_percent = Number(row.common_sales_percent);
  if (row.default_rate_type) default_rate_type = normalizeRateType(row.default_rate_type);
  if (row.payment_type) default_rate_type = normalizeRateType(row.payment_type);
  if (row.rate_type) default_rate_type = normalizeRateType(row.rate_type);

  const applyMetaObject = (meta: any) => {
    if (meta.name) name = meta.name;
    if (meta.role_title) role_title = meta.role_title;
    if (meta.hourly_rate !== undefined && meta.hourly_rate !== null) hourly_rate = Number(meta.hourly_rate);
    if (meta.default_rate_type) default_rate_type = normalizeRateType(meta.default_rate_type);
    if (meta.payment_type) default_rate_type = normalizeRateType(meta.payment_type);
    if (meta.rate_type) default_rate_type = normalizeRateType(meta.rate_type);
    if (meta.shift_flat_rate !== undefined && meta.shift_flat_rate !== null) shift_flat_rate = Number(meta.shift_flat_rate);
    if (meta.fixed_rate !== undefined && meta.fixed_rate !== null) shift_flat_rate = Number(meta.fixed_rate);
    if (meta.sales_percent !== undefined && meta.sales_percent !== null) sales_percent = Number(meta.sales_percent);
    if (meta.shared_sales_percent !== undefined && meta.shared_sales_percent !== null) shared_sales_percent = Number(meta.shared_sales_percent);
    if (meta.common_sales_percent !== undefined && meta.common_sales_percent !== null) shared_sales_percent = Number(meta.common_sales_percent);
    if (meta.schedule_mode) schedule_mode = meta.schedule_mode;
    if (meta.fixed_pattern) fixed_pattern = meta.fixed_pattern;
    if (meta.currency) currency = normalizeCurrency(meta.currency);
    if (meta.language) {
      const parsedLang = normalizeLanguage(meta.language);
      if (parsedLang) language = parsedLang;
    }
    if (meta.tg_id) tg_id = String(meta.tg_id);
    if (meta.telegram_id) telegram_id = String(meta.telegram_id);
    if (meta.tg_username) tg_username = String(meta.tg_username);
    if (meta.tg_name) tg_name = String(meta.tg_name);
    if (meta.login_alias) login_alias = String(meta.login_alias);
    if (meta.profile_group_id) profile_group_id = String(meta.profile_group_id);
    if (meta.is_tg_link) is_tg_link = Boolean(meta.is_tg_link);
    if (meta.is_system_meta) is_system_meta = Boolean(meta.is_system_meta);
    if (meta.is_superadmin) is_superadmin = Boolean(meta.is_superadmin);
    if (meta.is_point_meta_override) is_point_meta_override = Boolean(meta.is_point_meta_override);
    if (meta.target_point_id) target_point_id = String(meta.target_point_id);
    if (meta.raw_point_code) raw_point_code = String(meta.raw_point_code);
    if (meta.override_name !== undefined && meta.override_name !== null) override_name = String(meta.override_name);
    if (meta.override_code !== undefined && meta.override_code !== null) override_code = String(meta.override_code);
    if (meta.override_pin !== undefined && meta.override_pin !== null) override_pin = String(meta.override_pin);
    if (meta.is_user_override) is_user_override = Boolean(meta.is_user_override);
    if (meta.target_user_id) target_user_id = String(meta.target_user_id);
    if (meta.override_username !== undefined && meta.override_username !== null) override_username = String(meta.override_username);
    if (meta.override_role_title !== undefined && meta.override_role_title !== null) override_role_title = String(meta.override_role_title);
    if (meta.override_default_rate_type) override_default_rate_type = normalizeRateType(meta.override_default_rate_type);
    if (meta.override_hourly_rate !== undefined && meta.override_hourly_rate !== null) override_hourly_rate = Number(meta.override_hourly_rate);
    if (meta.override_shift_flat_rate !== undefined && meta.override_shift_flat_rate !== null) override_shift_flat_rate = Number(meta.override_shift_flat_rate);
    if (meta.override_sales_percent !== undefined && meta.override_sales_percent !== null) override_sales_percent = Number(meta.override_sales_percent);
    if (meta.override_shared_sales_percent !== undefined && meta.override_shared_sales_percent !== null) override_shared_sales_percent = Number(meta.override_shared_sales_percent);
    if (meta.has_new_password !== undefined) has_new_password = Boolean(meta.has_new_password);
    if (meta.updated_at) updated_at = String(meta.updated_at);
    if (meta.linked_user_id) linked_user_id = String(meta.linked_user_id);
    if (meta.linked_username) linked_username = String(meta.linked_username);
    if (meta.point_pin !== undefined && meta.point_pin !== null) point_pin = String(meta.point_pin);
  };

  if (row.position) {
    try {
      if (typeof row.position === 'string' && row.position.startsWith('{')) {
        applyMetaObject(JSON.parse(row.position));
      } else if (typeof row.position === 'object' && row.position !== null) {
        applyMetaObject(row.position);
      } else {
        role_title = String(row.position);
      }
    } catch {
      role_title = String(row.position);
    }
  }

  if (!telegram_id && isNumericTelegramId(tg_id)) {
    telegram_id = String(tg_id).trim();
  }

  return {
    name,
    role_title,
    hourly_rate,
    default_rate_type,
    payment_type: default_rate_type,
    shift_flat_rate,
    fixed_rate: shift_flat_rate,
    sales_percent,
    shared_sales_percent,
    schedule_mode,
    fixed_pattern,
    currency,
    language,
    tg_id: telegram_id || tg_id,
    telegram_id,
    tg_username,
    tg_name,
    login_alias,
    profile_group_id,
    is_tg_link,
    is_system_meta,
    is_superadmin,
    is_point_meta_override,
    target_point_id,
    raw_point_code,
    override_name,
    override_code,
    override_pin,
    is_user_override,
    target_user_id,
    override_username,
    override_role_title,
    override_default_rate_type,
    override_hourly_rate,
    override_shift_flat_rate,
    override_sales_percent,
    override_shared_sales_percent,
    has_new_password,
    updated_at,
    linked_user_id,
    linked_username,
    point_pin,
  };
}

export function isSystemMetaRow(row: any): boolean {
  if (!row) return true;
  const meta = parseUserMetadata(row);
  return Boolean(
    meta.is_tg_link ||
      meta.is_system_meta ||
      meta.is_point_meta_override ||
      meta.is_user_override
  );
}

export function isSuperadminAccountRow(row: any): boolean {
  if (!row) return false;
  const meta = parseUserMetadata(row);
  const uname = String(row.username || '').trim().toLowerCase();
  return uname === 'admin' && (row.role === 'superadmin' || Boolean(meta.is_superadmin));
}

export function clearLegacyUserLocalCaches(userId?: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    localStorage.removeItem('chaspik_user');
    localStorage.removeItem('chaspik_saved_accounts');
    if (userId) {
      localStorage.removeItem('chaspik_custom_rates_' + userId);
    } else {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('chaspik_custom_rates_')) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    }
  } catch {
    // Ignore storage access errors
  }
}

export function formatSupabaseWriteError(
  actionLabel: string,
  error: any,
  affectedRowsCount?: number,
  tableName?: string
): string {
  const errCode = String(error?.code || '');
  const errMsg = String(error?.message || '').trim();
  const lowerMsg = errMsg.toLowerCase();
  const tErr = getTranslations().errors;

  if (errCode === '42703' || errCode === 'PGRST204' || lowerMsg.includes('schema cache') || lowerMsg.includes('does not exist')) {
    return `${actionLabel}: ${tableName ? `${tableName} — ` : ''}${tErr.rlsMissingColumn} (${errMsg})`;
  }

  if (errCode === '23503' || lowerMsg.includes('foreign key constraint')) {
    return `${actionLabel}: ${tErr.rlsForeignKey} (${errMsg})`;
  }

  if (errCode === '42501' || lowerMsg.includes('row-level security') || lowerMsg.includes('permission denied')) {
    return `${actionLabel}: ${tErr.rlsBlocked} (${errMsg})`;
  }

  if (error) {
    return `${actionLabel}: ${errMsg || 'Supabase error'}${errCode ? ` (${errCode})` : ''}`;
  }

  if (affectedRowsCount === 0) {
    return `${actionLabel}: ${tableName ? `${tableName} — ` : ''}${tErr.rlsZeroRows}`;
  }

  return `${actionLabel}: ${tErr.genericSaveError}`;
}

/**
 * Builds a standardized User object from Supabase users and points row (single source of truth)
 */
export function mapSupabaseUser(userRow: any, pointRow?: any): User {
  const meta = parseUserMetadata(userRow);
  const effectiveCode = pointRow?.code || userRow.point_code || '';
  const effectiveName = pointRow?.name || effectiveCode || getTranslations().common.point;
  const rawCode = pointRow?.raw_code || userRow.point_code || effectiveCode;

  return {
    id: userRow.id,
    tg_id: meta.telegram_id || meta.tg_id,
    telegram_id: meta.telegram_id,
    tg_username: meta.tg_username,
    tg_name: meta.tg_name,
    login_alias: meta.login_alias,
    profile_group_id: meta.profile_group_id,
    username: userRow.username,
    workplace_id: pointRow?.id || rawCode || effectiveCode,
    name: meta.name,
    role_title: meta.role_title,
    role: userRow.role,
    currency: meta.currency || DEFAULT_CURRENCY,
    language: meta.language,
    default_rate_type: meta.default_rate_type,
    payment_type: meta.default_rate_type,
    hourly_rate: meta.hourly_rate,
    shift_flat_rate: meta.shift_flat_rate,
    fixed_rate: meta.shift_flat_rate,
    sales_percent: meta.sales_percent,
    shared_sales_percent: meta.shared_sales_percent || 0,
    workplace_name: effectiveName,
    workplace_code: effectiveCode,
    raw_point_code: rawCode,
    previous_usernames: Array.isArray(userRow._previous_usernames) ? userRow._previous_usernames : undefined,
    schedule_mode: meta.schedule_mode,
    fixed_pattern: meta.fixed_pattern,
    created_at: userRow.created_at,
    is_superadmin: isSuperadminAccountRow(userRow),
  };
}

// -------------------------------------------------------------
// POINT & AUTH SERVICES
// -------------------------------------------------------------

export function getDuplicateUsernameMessage(): string {
  return getTranslations().errors.duplicateUsername;
}

/**
 * Validates password strength:
 * - Minimum 6 characters
 * - Must contain letters and digits
 */
export function validatePasswordStrength(password: string): { isValid: boolean; message?: string } {
  const trimmed = (password || '').trim();
  const tErr = getTranslations().errors;
  if (trimmed.length < 6) {
    return {
      isValid: false,
      message: tErr.passwordTooShort,
    };
  }
  const hasLetter = /[a-zA-Zа-яА-ЯёЁ]/.test(trimmed);
  const hasDigit = /[0-9]/.test(trimmed);
  if (!hasLetter || !hasDigit) {
    return {
      isValid: false,
      message: tErr.passwordNeedsLettersDigits,
    };
  }
  return { isValid: true };
}

/**
 * Hashes password using bcrypt with 10 salt rounds
 */
export function hashPassword(plainPassword: string): string {
  const salt = bcrypt.genSaltSync(10);
  return bcrypt.hashSync(plainPassword.trim(), salt);
}

/**
 * Securely verifies plain password against bcrypt hash or legacy plain-text pin
 */
export function verifyPassword(plainPassword: string, storedHash?: string): boolean {
  if (!plainPassword || !storedHash) return false;
  const cleanPass = plainPassword.trim();
  const cleanHash = storedHash.trim();

  // If storedHash is bcrypt ($2a$, $2b$, $2y$)
  if (cleanHash.startsWith('$2a$') || cleanHash.startsWith('$2b$') || cleanHash.startsWith('$2y$')) {
    try {
      return bcrypt.compareSync(cleanPass, cleanHash);
    } catch (e) {
      console.warn('bcrypt compare error:', e);
      return false;
    }
  }

  // Fallback for legacy accounts with unhashed 4-digit PINs
  return cleanHash === cleanPass;
}

export function isDuplicateUsernameError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || err.statusCode || err.status || '');
  if (code === '23505' || code === '409') return true;

  const msg = String(err.message || '').toLowerCase();
  const details = String(err.details || '').toLowerCase();
  const hint = String(err.hint || '').toLowerCase();

  return (
    code.includes('23505') ||
    msg.includes('23505') ||
    details.includes('23505') ||
    msg.includes('duplicate key') ||
    details.includes('duplicate key') ||
    msg.includes('unique constraint') ||
    details.includes('unique constraint') ||
    msg.includes('users_username') ||
    details.includes('users_username') ||
    msg.includes('already exists') ||
    details.includes('already exists') ||
    msg.includes('сотрудник с таким логином уже существует')
  );
}

function resolveEffectivePoints(pointRows: any[], allUserRows: any[]): EffectivePoint[] {
  const sortedUsers = [...(allUserRows || [])].sort((a, b) =>
    String(a.created_at || '').localeCompare(String(b.created_at || ''))
  );

  const pointUsersMap = new Map<string, any[]>();
  for (const u of sortedUsers) {
    if (!isSystemMetaRow(u) && !isSuperadminAccountRow(u) && u.point_code) {
      const codeKey = String(u.point_code).toUpperCase();
      const arr = pointUsersMap.get(codeKey) || [];
      arr.push(u);
      pointUsersMap.set(codeKey, arr);
    }
  }

  return (pointRows || []).map((p) => {
    const rawCode = String(p.code || '').trim();
    let dbPin = '';
    if ((p as any).pin !== undefined && (p as any).pin !== null && String((p as any).pin).trim() !== '') {
      dbPin = String((p as any).pin).trim();
    } else {
      const pUsers = pointUsersMap.get(rawCode.toUpperCase()) || [];
      const adminUser = pUsers.find((u) => u.role === 'admin') || pUsers[0];
      const ordered = adminUser ? [adminUser, ...pUsers.filter((u) => u.id !== adminUser.id)] : pUsers;
      for (const pu of ordered) {
        const pm = parseUserMetadata(pu);
        if (pm.point_pin !== undefined && pm.point_pin !== null && String(pm.point_pin).trim() !== '') {
          dbPin = String(pm.point_pin).trim();
          break;
        }
      }
    }

    return {
      id: p.id,
      raw_code: rawCode,
      code: rawCode.toUpperCase(),
      name: String(p.name || rawCode).trim(),
      pin: dbPin,
      created_at: p.created_at,
    };
  });
}

async function fetchEffectivePoints(): Promise<EffectivePoint[]> {
  const [{ data: points }, { data: users }] = await Promise.all([
    supabase.from('points').select('*').order('created_at', { ascending: false }),
    supabase.from('users').select('id, point_code, role, username, position, created_at').order('created_at', { ascending: true }),
  ]);
  return resolveEffectivePoints(points || [], users || []);
}

function findEffectivePoint(points: EffectivePoint[], codeOrRawOrId?: string | null): EffectivePoint | undefined {
  if (!codeOrRawOrId) return undefined;
  const raw = String(codeOrRawOrId).trim();
  const upper = raw.toUpperCase();
  return (
    points.find((p) => p.code.toUpperCase() === upper) ||
    points.find((p) => p.raw_code.toUpperCase() === upper) ||
    points.find((p) => p.id === raw)
  );
}

function getPointQueryCodes(point?: EffectivePoint, fallbackCode?: string): string[] {
  const set = new Set<string>();
  const addVariants = (val?: string) => {
    if (!val) return;
    const trimmed = val.trim();
    if (!trimmed) return;
    set.add(trimmed);
    set.add(trimmed.toUpperCase());
    set.add(trimmed.toLowerCase());
  };
  addVariants(point?.raw_code);
  addVariants(point?.code);
  addVariants(fallbackCode);
  return Array.from(set);
}

function resolveEffectiveUsers(allUserRows: any[]): any[] {
  const sorted = [...(allUserRows || [])].sort((a, b) =>
    String(a.created_at || '').localeCompare(String(b.created_at || ''))
  );

  const baseRows = sorted.filter((u) => !isSystemMetaRow(u));
  const tgLinks = sorted.filter((u) => {
    const m = parseUserMetadata(u);
    return m.is_tg_link && !m.is_point_meta_override && !m.is_user_override;
  });

  const linksByTargetId = new Map<string, any[]>();
  const linksByTargetUsername = new Map<string, any[]>();
  tgLinks.forEach((l) => {
    const m = parseUserMetadata(l);
    if (m.linked_user_id) {
      const arr = linksByTargetId.get(m.linked_user_id) || [];
      arr.push(m);
      linksByTargetId.set(m.linked_user_id, arr);
    }
    if (m.linked_username) {
      const arr = linksByTargetUsername.get(m.linked_username.toLowerCase()) || [];
      arr.push(m);
      linksByTargetUsername.set(m.linked_username.toLowerCase(), arr);
    }
  });

  return baseRows.map((base) => {
    const resolvedMeta: any = parseUserMetadata(base);
    const matchingLinks = [
      ...(linksByTargetId.get(base.id) || []),
      ...(base.username ? linksByTargetUsername.get(String(base.username).toLowerCase()) || [] : []),
    ];
    for (const lm of matchingLinks) {
      if (!resolvedMeta.telegram_id && lm.telegram_id) resolvedMeta.telegram_id = lm.telegram_id;
      if (!resolvedMeta.telegram_id && lm.tg_id) resolvedMeta.tg_id = lm.tg_id;
      if (!resolvedMeta.tg_username && lm.tg_username) resolvedMeta.tg_username = lm.tg_username;
      if (!resolvedMeta.tg_name && lm.tg_name) resolvedMeta.tg_name = lm.tg_name;
      if (!resolvedMeta.profile_group_id && lm.profile_group_id) resolvedMeta.profile_group_id = lm.profile_group_id;
    }

    return {
      ...base,
      position: JSON.stringify(resolvedMeta),
    };
  });
}

async function fetchAllPointsMap(): Promise<Map<string, EffectivePoint>> {
  const effectivePoints = await fetchEffectivePoints();
  const map = new Map<string, EffectivePoint>();
  effectivePoints.forEach((p) => {
    if (p.raw_code) map.set(p.raw_code, p);
    if (p.code) map.set(p.code, p);
  });
  return map;
}

/**
 * Persists Telegram binding on an existing user row (update with RLS fallback insert shadow row)
 */
async function persistTelegramBindingOnUserRow(
  userRow: any,
  tgInfo: { telegram_id?: string; tg_username?: string; tg_name?: string; profile_group_id?: string }
): Promise<any> {
  const cleanTgId = String(tgInfo.telegram_id || '').trim();
  const cleanGroupId = String(tgInfo.profile_group_id || '').trim();
  if ((!cleanTgId && !cleanGroupId) || !userRow) return userRow;

  const meta = parseUserMetadata(userRow);
  const updatedMeta = {
    ...meta,
    ...(cleanTgId ? { tg_id: cleanTgId, telegram_id: cleanTgId } : {}),
    ...(tgInfo.tg_username ? { tg_username: tgInfo.tg_username } : {}),
    ...(tgInfo.tg_name ? { tg_name: tgInfo.tg_name } : {}),
    ...(cleanGroupId ? { profile_group_id: cleanGroupId } : {}),
  };

  const { data: updatedRows, error: updErr } = await supabase
    .from('users')
    .update({ position: JSON.stringify(updatedMeta) })
    .eq('id', userRow.id)
    .select();

  if (updErr || !updatedRows || updatedRows.length === 0) {
    throw new Error(
      formatSupabaseWriteError(
        getTranslations().auth.telegramLinkError,
        updErr,
        updatedRows?.length ?? 0,
        'users'
      )
    );
  }

  return updatedRows[0];
}

/**
 * Resolves raw user rows (including shadow tg_link rows) into deduplicated LinkedPointAccount list
 */
function resolveAccountsFromRows(
  matchedRows: any[],
  effectiveUsers: any[],
  pointsMap: Map<string, EffectivePoint>
): LinkedPointAccount[] {
  const userById = new Map<string, any>();
  effectiveUsers.forEach((u) => userById.set(u.id, u));

  const seenPointKeys = new Set<string>();
  const accounts: LinkedPointAccount[] = [];

  for (const row of matchedRows) {
    const meta = parseUserMetadata(row);
    let targetRow = row;

    if (meta.is_tg_link && meta.linked_user_id) {
      const original = userById.get(meta.linked_user_id);
      if (original) {
        const origMeta = parseUserMetadata(original);
        const mergedMeta = {
          ...origMeta,
          tg_id: meta.telegram_id || meta.tg_id || origMeta.tg_id,
          telegram_id: meta.telegram_id || origMeta.telegram_id,
          tg_username: meta.tg_username || origMeta.tg_username,
          tg_name: meta.tg_name || origMeta.tg_name,
          profile_group_id: meta.profile_group_id || origMeta.profile_group_id,
        };
        targetRow = {
          ...original,
          position: JSON.stringify(mergedMeta),
        };
      } else {
        continue;
      }
    } else if (isSystemMetaRow(row) || isSuperadminAccountRow(row)) {
      continue;
    } else if (userById.has(row.id)) {
      targetRow = userById.get(row.id);
    }

    if (isSuperadminAccountRow(targetRow)) continue;

    const dedupeKey = `${targetRow.point_code}___${targetRow.id}`;
    if (seenPointKeys.has(dedupeKey)) continue;
    seenPointKeys.add(dedupeKey);

    const pointData = pointsMap.get(targetRow.point_code);
    const mappedUser = mapSupabaseUser(targetRow, pointData);

    accounts.push({
      user: mappedUser,
      workplace: {
        id: pointData?.id || targetRow.point_code,
        code: pointData?.code || targetRow.point_code,
        name: pointData?.name || targetRow.point_code,
      },
    });
  }

  return accounts;
}

/**
 * Creates a new point and the founder user in Supabase
 */
export async function createPointInSupabase(params: {
  name: string;
  pin_code: string;
  user_name: string;
  username: string;
  password?: string;
  role_title?: string;
  hourly_rate?: number;
  tg_id?: string;
  telegram_id?: string;
  tg_username?: string;
  tg_name?: string;
}): Promise<{ user: User; workplace: any }> {
  const {
    name,
    pin_code,
    user_name,
    username,
    password,
    role_title,
    hourly_rate,
    tg_id,
    telegram_id,
    tg_username,
    tg_name,
  } = params;

  const cleanUsername = username.trim();
  if (cleanUsername.toLowerCase() === 'admin') {
    throw new Error(getTranslations().errors.adminReserved);
  }

  // Validate personal password
  const passToUse = (password || '').trim() || pin_code.trim();
  const passValidation = validatePasswordStrength(passToUse);
  if (!passValidation.isValid) {
    throw new Error(passValidation.message);
  }
  const passwordHash = hashPassword(passToUse);

  // Generate unique Latin uppercase code (e.g. BAR-409, POINT-128)
  const cleanName = name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase();
  const prefix = cleanName.length >= 2 ? cleanName : 'POINT';
  const randNum = Math.floor(100 + Math.random() * 900);
  const code = `${prefix}-${randNum}`;

  // 1. Insert into points table in Supabase (saving pin column when available)
  let { data: pointData, error: pointError } = await supabase
    .from('points')
    .insert({
      code,
      name: name.trim(),
      pin: pin_code.trim(),
    })
    .select()
    .single();

  if (
    pointError &&
    (pointError.code === '42703' ||
      pointError.code === 'PGRST204' ||
      String(pointError.message || '').toLowerCase().includes('pin'))
  ) {
    const retryRes = await supabase
      .from('points')
      .insert({
        code,
        name: name.trim(),
      })
      .select()
      .single();
    pointData = retryRes.data;
    pointError = retryRes.error;
  }

  if (pointError) {
    console.error('Supabase point creation error:', pointError);
    throw new Error(pointError.message || getTranslations().errors.actionCreatePoint);
  }

  const cleanTelegramId = String(telegram_id || (isNumericTelegramId(tg_id) ? tg_id : '') || '').trim();

  // 2. Prepare user position JSON metadata
  const baseMeta: any = {
    name: user_name.trim() || cleanUsername,
    role_title: role_title?.trim() || getTranslations().common.employee,
    hourly_rate: Number(hourly_rate) || 350,
    default_rate_type: 'hourly',
    shift_flat_rate: 0,
    sales_percent: 0,
    schedule_mode: 'weekly',
    fixed_pattern: '2/2',
    currency: DEFAULT_CURRENCY,
    language: getCurrentLanguage(),
    tg_id: cleanTelegramId || tg_id || cleanUsername,
    ...(cleanTelegramId ? { telegram_id: cleanTelegramId } : {}),
    ...(tg_username ? { tg_username } : {}),
    ...(tg_name ? { tg_name } : {}),
    point_pin: pin_code.trim(),
  };

  // 3. Insert user into users table in Supabase
  let { data: userData, error: userError } = await supabase
    .from('users')
    .insert({
      point_code: code,
      username: cleanUsername,
      password_hash: passwordHash,
      role: 'admin',
      position: JSON.stringify(baseMeta),
    })
    .select()
    .single();

  // If username is already taken globally, allow multi-point membership ONLY for the same user (matching password or telegram_id)
  if (userError && isDuplicateUsernameError(userError)) {
    const { data: existingRows } = await supabase
      .from('users')
      .select('*')
      .ilike('username', cleanUsername);

    const existingSameUser = (existingRows || []).find((u) => {
      const m = parseUserMetadata(u);
      const samePass = verifyPassword(passToUse, u.password_hash);
      const sameTg = Boolean(
        cleanTelegramId &&
          (m.telegram_id === cleanTelegramId || m.tg_id === cleanTelegramId)
      );
      return samePass || sameTg;
    });

    if (existingSameUser) {
      const scopedUsername = `${cleanUsername}__${code}`;
      const multiMeta = { ...baseMeta, login_alias: cleanUsername };
      const retryRes = await supabase
        .from('users')
        .insert({
          point_code: code,
          username: scopedUsername,
          password_hash: passwordHash,
          role: 'admin',
          position: JSON.stringify(multiMeta),
        })
        .select()
        .single();

      userData = retryRes.data;
      userError = retryRes.error;
    }
  }

  if (userError || !userData) {
    console.error('Supabase user creation error:', userError);
    // If point was inserted but user registration failed, clean up the orphan point
    try {
      await supabase.from('points').delete().eq('code', code);
    } catch (cleanupErr) {
      console.warn('Failed to clean up point on user creation error:', cleanupErr);
    }

    if (isDuplicateUsernameError(userError)) {
      throw new Error(getDuplicateUsernameMessage());
    }
    throw new Error(userError?.message || getTranslations().errors.actionCreatePoint);
  }

  const appUser = mapSupabaseUser(userData, pointData);
  return {
    user: appUser,
    workplace: { id: pointData.id, code: pointData.code, name: pointData.name },
  };
}

/**
 * Joins an existing point by code, point PIN and personal password in Supabase.
 */
export async function joinPointInSupabase(params: {
  code: string;
  pin_code: string;
  username: string;
  password?: string;
  user_name?: string;
  role_title?: string;
  hourly_rate?: number;
  tg_id?: string;
  telegram_id?: string;
  tg_username?: string;
  tg_name?: string;
}): Promise<{ user: User; workplace: any }> {
  const {
    code,
    pin_code,
    username,
    password,
    user_name,
    role_title,
    hourly_rate,
    tg_id,
    telegram_id,
    tg_username,
    tg_name,
  } = params;

  // 1. Sanitize & convert parameters to cleaned strings
  const cleanCode = String(code || '').trim().toUpperCase();
  const cleanPin = String(pin_code || '').trim();
  const cleanUsername = String(username || '').trim();
  const cleanPassword = String(password || '').trim() || cleanPin;
  const cleanTelegramId = String(telegram_id || (isNumericTelegramId(tg_id) ? tg_id : '') || '').trim();
  const tErr = getTranslations().errors;

  if (!cleanCode) {
    throw new Error(tErr.enterPointCode);
  }
  if (!cleanPin) {
    throw new Error(tErr.enterPointPin);
  }
  if (!cleanUsername) {
    throw new Error(tErr.enterLogin);
  }
  if (cleanUsername.toLowerCase() === 'admin') {
    throw new Error(tErr.adminReserved);
  }

  // 2. Resolve effective point (supporting point code/name/PIN overrides)
  const effectivePoints = await fetchEffectivePoints();
  const effectivePoint = findEffectivePoint(effectivePoints, cleanCode);

  if (!effectivePoint) {
    throw new Error(tErr.pointNotFound);
  }

  const queryCodes = getPointQueryCodes(effectivePoint, cleanCode);

  // Fetch users belonging to this point and resolve overrides
  const { data: allUsersRaw, error: usersErr } = await supabase
    .from('users')
    .select('*')
    .order('created_at', { ascending: true });

  if (usersErr) {
    console.error('Error fetching point users:', usersErr);
  }

  const effectiveUsersAll = resolveEffectiveUsers(allUsersRaw || []);
  const realPointUsers = effectiveUsersAll.filter(
    (u) => !isSuperadminAccountRow(u) && u.point_code && queryCodes.includes(String(u.point_code))
  );

  // 3. Obtain effective PIN (from point override or existing users)
  let dbPin: string | null = effectivePoint.pin ? String(effectivePoint.pin).trim() : null;

  // 4. Determine if PIN matches using String(...).trim() comparison
  let pinMatches = false;
  if (dbPin !== null && dbPin !== '') {
    pinMatches = String(dbPin).trim() === String(cleanPin).trim();
  } else {
    const hashMatch = realPointUsers.some(
      (u) =>
        String(u.password_hash || '').trim() === cleanPin ||
        verifyPassword(cleanPin, u.password_hash)
    );
    pinMatches = Boolean(hashMatch || cleanPin);
  }

  // 5. Query users on THIS specific point ONLY
  let existingUserOnPoint = realPointUsers.find((u) => {
    const m = parseUserMetadata(u);
    return (
      (u.username && u.username.toLowerCase() === cleanUsername.toLowerCase()) ||
      (m.login_alias && m.login_alias.toLowerCase() === cleanUsername.toLowerCase())
    );
  });

  // 6. Branch: User ALREADY EXISTS on this point vs NEW USER on this point
  if (existingUserOnPoint) {
    const isPassValid =
      verifyPassword(cleanPassword, existingUserOnPoint.password_hash) ||
      verifyPassword(cleanPin, existingUserOnPoint.password_hash) ||
      String(existingUserOnPoint.password_hash || '').trim() === cleanPassword ||
      String(existingUserOnPoint.password_hash || '').trim() === cleanPin;

    if (!isPassValid) {
      if (!pinMatches) {
        throw new Error(tErr.wrongPin);
      }
      throw new Error(tErr.wrongPassword);
    }

    // Backfill point_pin if needed
    if (!dbPin && cleanPin) {
      try {
        const meta = parseUserMetadata(existingUserOnPoint);
        (meta as any).point_pin = cleanPin;
        await supabase
          .from('users')
          .update({ position: JSON.stringify(meta) })
          .eq('id', existingUserOnPoint.id);
      } catch (backfillErr) {
        console.warn('Failed to backfill point_pin:', backfillErr);
      }
    }

    // If telegram_id was provided, persist Telegram binding to this existing point user
    let resolvedRow = existingUserOnPoint;
    if (cleanTelegramId) {
      resolvedRow = await persistTelegramBindingOnUserRow(existingUserOnPoint, {
        telegram_id: cleanTelegramId,
        tg_username,
        tg_name,
      });
    }

    const appUser = mapSupabaseUser(resolvedRow, effectivePoint);
    return {
      user: appUser,
      workplace: { id: effectivePoint.id, code: effectivePoint.code, name: effectivePoint.name },
    };
  }

  // 7. NEW USER on this point -> Verify PIN before inserting new employee
  if (!pinMatches) {
    throw new Error(tErr.wrongPin);
  }

  const passValidation = validatePasswordStrength(cleanPassword);
  if (!passValidation.isValid) {
    throw new Error(passValidation.message);
  }
  const passwordHash = hashPassword(cleanPassword);

  // Prepare metadata for new user on this point
  const baseMeta: any = {
    name: user_name?.trim() || cleanUsername,
    role_title: role_title?.trim() || getTranslations().common.employee,
    hourly_rate: Number(hourly_rate) || 350,
    default_rate_type: 'hourly',
    shift_flat_rate: 0,
    sales_percent: 0,
    schedule_mode: 'weekly',
    fixed_pattern: '2/2',
    currency: DEFAULT_CURRENCY,
    language: getCurrentLanguage(),
    tg_id: cleanTelegramId || tg_id || cleanUsername,
    ...(cleanTelegramId ? { telegram_id: cleanTelegramId } : {}),
    ...(tg_username ? { tg_username } : {}),
    ...(tg_name ? { tg_name } : {}),
    point_pin: cleanPin,
  };

  // Perform INSERT for new employee on this point using immutable raw_code for FK compatibility
  let { data: userData, error: userError } = await supabase
    .from('users')
    .insert({
      point_code: effectivePoint.raw_code,
      username: cleanUsername,
      password_hash: passwordHash,
      role: 'employee',
      position: JSON.stringify(baseMeta),
    })
    .select()
    .single();

  // Handle global username uniqueness when the same user joins a second point
  if (userError && isDuplicateUsernameError(userError)) {
    const samePersonRow = effectiveUsersAll.find((u) => {
      if (isSuperadminAccountRow(u)) return false;
      const m = parseUserMetadata(u);
      const matchesName =
        (u.username && u.username.toLowerCase() === cleanUsername.toLowerCase()) ||
        (m.login_alias && m.login_alias.toLowerCase() === cleanUsername.toLowerCase());
      if (!matchesName) return false;
      const samePass = verifyPassword(cleanPassword, u.password_hash);
      const sameTg = Boolean(
        cleanTelegramId &&
          (m.telegram_id === cleanTelegramId || m.tg_id === cleanTelegramId)
      );
      return samePass || sameTg;
    });

    if (samePersonRow) {
      const scopedUsername = `${cleanUsername}__${effectivePoint.code}`;
      const multiMeta = { ...baseMeta, login_alias: cleanUsername };
      const retryRes = await supabase
        .from('users')
        .insert({
          point_code: effectivePoint.raw_code,
          username: scopedUsername,
          password_hash: passwordHash,
          role: 'employee',
          position: JSON.stringify(multiMeta),
        })
        .select()
        .single();

      userData = retryRes.data;
      userError = retryRes.error;
    }
  }

  if (userError || !userData) {
    console.error('Supabase join point user error:', userError);
    if (isDuplicateUsernameError(userError)) {
      throw new Error(getDuplicateUsernameMessage());
    }
    throw new Error(userError?.message || tErr.actionJoinPoint);
  }

  const appUser = mapSupabaseUser(userData, effectivePoint);
  return {
    user: appUser,
    workplace: { id: effectivePoint.id, code: effectivePoint.code, name: effectivePoint.name },
  };
}

/**
 * Find all linked point accounts in Supabase by Telegram ID
 */
export async function fetchUserAccountsByTelegramId(telegramId: string): Promise<LinkedPointAccount[]> {
  const cleanTgId = String(telegramId || '').trim();
  if (!cleanTgId) return [];

  const [{ data: allUsers, error }, pointsMap] = await Promise.all([
    supabase.from('users').select('*').order('created_at', { ascending: true }),
    fetchAllPointsMap(),
  ]);

  if (error || !allUsers) {
    console.error('Error querying users by telegram_id:', error);
    return [];
  }

  const effectiveUsers = resolveEffectiveUsers(allUsers);
  const matched = effectiveUsers.filter((u) => {
    if (isSuperadminAccountRow(u)) return false;
    const meta = parseUserMetadata(u);
    return (
      String(meta.telegram_id || '') === cleanTgId ||
      String(meta.tg_id || '') === cleanTgId ||
      String(u.telegram_id || '') === cleanTgId
    );
  });

  return resolveAccountsFromRows(matched, effectiveUsers, pointsMap);
}

/**
 * Fetch all linked point accounts for a login + password combination
 */
export async function fetchUserAccountsByCredentials(
  usernameOrTgId: string,
  passwordOrPin: string
): Promise<LinkedPointAccount[]> {
  const cleanUsername = usernameOrTgId.trim();
  const cleanPassword = passwordOrPin.trim();
  const tErr = getTranslations().errors;

  if (!cleanPassword) {
    throw new Error(tErr.enterPassword);
  }

  const [{ data: allUsers, error }, pointsMap] = await Promise.all([
    supabase.from('users').select('*').order('created_at', { ascending: true }),
    fetchAllPointsMap(),
  ]);

  if (error || !allUsers) {
    throw new Error(tErr.dbConnectionError);
  }

  const effectiveUsers = resolveEffectiveUsers(allUsers).filter((u) => !isSuperadminAccountRow(u));

  // Find users matching login (username, login_alias, name, or tg_id)
  const loginMatches = effectiveUsers.filter((u) => {
    const meta = parseUserMetadata(u);
    return (
      (u.username && u.username.toLowerCase() === cleanUsername.toLowerCase()) ||
      (meta.login_alias && meta.login_alias.toLowerCase() === cleanUsername.toLowerCase()) ||
      meta.name.toLowerCase() === cleanUsername.toLowerCase() ||
      meta.tg_id.toLowerCase() === cleanUsername.toLowerCase()
    );
  });

  if (loginMatches.length === 0) {
    throw new Error(tErr.userNotFoundByLogin);
  }

  const passwordVerifiedRows = loginMatches.filter((u) => verifyPassword(cleanPassword, u.password_hash));
  if (passwordVerifiedRows.length === 0) {
    throw new Error(tErr.wrongPassword);
  }

  // Also collect any other point accounts linked to the same verified numeric telegram_id or profile_group_id
  const verifiedTgIds = new Set<string>();
  const verifiedProfileGroups = new Set<string>();
  passwordVerifiedRows.forEach((u) => {
    const m = parseUserMetadata(u);
    if (m.telegram_id && isNumericTelegramId(m.telegram_id)) {
      verifiedTgIds.add(m.telegram_id);
    } else if (isNumericTelegramId(m.tg_id)) {
      verifiedTgIds.add(m.tg_id);
    }
    if (m.profile_group_id) {
      verifiedProfileGroups.add(m.profile_group_id);
    }
  });

  const combinedRows = [...passwordVerifiedRows];
  if (verifiedTgIds.size > 0 || verifiedProfileGroups.size > 0) {
    effectiveUsers.forEach((u) => {
      const m = parseUserMetadata(u);
      const tg = m.telegram_id || (isNumericTelegramId(m.tg_id) ? m.tg_id : '');
      const grp = m.profile_group_id || '';
      if ((tg && verifiedTgIds.has(tg)) || (grp && verifiedProfileGroups.has(grp))) {
        combinedRows.push(u);
      }
    });
  }

  return resolveAccountsFromRows(combinedRows, effectiveUsers, pointsMap);
}

/**
 * Link Telegram WebApp user (telegram_id) to an existing profile verified by login & password
 */
export async function linkTelegramToExistingAccountInSupabase(params: {
  username: string;
  password: string;
  tgUser: {
    id: string | number;
    first_name?: string;
    last_name?: string;
    username?: string;
  };
}): Promise<LinkedPointAccount[]> {
  const cleanUsername = params.username.trim();
  const cleanPassword = params.password.trim();
  const cleanTgId = String(params.tgUser.id || '').trim();
  const tgFullName = [params.tgUser.first_name, params.tgUser.last_name].filter(Boolean).join(' ').trim();
  const tErr = getTranslations().errors;

  if (!cleanUsername || !cleanPassword) {
    throw new Error(tErr.missingLoginPasswordForTgLink);
  }
  if (!cleanTgId) {
    throw new Error(tErr.cannotGetTgId);
  }

  const [{ data: allUsers, error }, pointsMap] = await Promise.all([
    supabase.from('users').select('*').order('created_at', { ascending: true }),
    fetchAllPointsMap(),
  ]);

  if (error || !allUsers) {
    throw new Error(tErr.dbReadError);
  }

  const effectiveUsers = resolveEffectiveUsers(allUsers).filter((u) => !isSuperadminAccountRow(u));
  const loginMatches = effectiveUsers.filter((u) => {
    const meta = parseUserMetadata(u);
    return (
      (u.username && u.username.toLowerCase() === cleanUsername.toLowerCase()) ||
      (meta.login_alias && meta.login_alias.toLowerCase() === cleanUsername.toLowerCase())
    );
  });

  if (loginMatches.length === 0) {
    throw new Error(tErr.userNotFoundByLogin);
  }

  const verifiedRows = loginMatches.filter((u) => verifyPassword(cleanPassword, u.password_hash));
  if (verifiedRows.length === 0) {
    throw new Error(tErr.wrongPassword);
  }

  const updatedRows: any[] = [];
  for (const row of verifiedRows) {
    const updated = await persistTelegramBindingOnUserRow(row, {
      telegram_id: cleanTgId,
      tg_username: params.tgUser.username,
      tg_name: tgFullName,
    });
    updatedRows.push(updated);
  }

  // Refresh all accounts bound to this Telegram ID
  const byTg = await fetchUserAccountsByTelegramId(cleanTgId);
  if (byTg.length > 0) {
    return byTg;
  }

  return resolveAccountsFromRows(updatedRows, effectiveUsers, pointsMap);
}

/**
 * Fetch all linked points for an already-authenticated user
 */
export async function fetchLinkedAccountsForUser(user: User): Promise<LinkedPointAccount[]> {
  if (!user || user.is_superadmin) return [];

  const [{ data: allUsers }, pointsMap] = await Promise.all([
    supabase.from('users').select('*').order('created_at', { ascending: true }),
    fetchAllPointsMap(),
  ]);

  if (!allUsers) return [];
  const effectiveUsers = resolveEffectiveUsers(allUsers).filter((u) => !isSuperadminAccountRow(u));
  const currentRow = effectiveUsers.find((u) => u.id === user.id);

  const realTgId =
    user.telegram_id && isNumericTelegramId(user.telegram_id)
      ? user.telegram_id
      : isNumericTelegramId(user.tg_id)
      ? user.tg_id
      : '';

  const targetGroupIds = new Set<string>();
  if (user.profile_group_id) targetGroupIds.add(user.profile_group_id);
  if (currentRow) {
    const cm = parseUserMetadata(currentRow);
    if (cm.profile_group_id) targetGroupIds.add(cm.profile_group_id);
  }
  const targetTgIds = new Set<string>();
  if (realTgId) targetTgIds.add(realTgId);
  if (currentRow) {
    const cm = parseUserMetadata(currentRow);
    if (cm.telegram_id && isNumericTelegramId(cm.telegram_id)) targetTgIds.add(cm.telegram_id);
  }

  const targetLogin = (user.login_alias || user.username || '').toLowerCase();
  const matched = effectiveUsers.filter((u) => {
    const m = parseUserMetadata(u);
    if (u.id === user.id) return true;
    const rowTg = m.telegram_id || (isNumericTelegramId(m.tg_id) ? m.tg_id : '');
    if (rowTg && targetTgIds.has(rowTg)) return true;
    if (m.profile_group_id && targetGroupIds.has(m.profile_group_id)) return true;

    const sameLogin =
      (u.username && u.username.toLowerCase() === targetLogin) ||
      (m.login_alias && m.login_alias.toLowerCase() === targetLogin);
    const sameHash = currentRow?.password_hash && u.password_hash === currentRow.password_hash;
    return Boolean(targetLogin && sameLogin && sameHash);
  });

  return resolveAccountsFromRows(matched, effectiveUsers, pointsMap);
}

/**
 * Connect an existing point (by code + PIN) OR create a new point directly from an active user profile,
 * preserving all existing points and linking them via profile_group_id + telegram_id + password_hash.
 */
export async function addPointForCurrentUserInSupabase(params: {
  mode: 'join' | 'create';
  currentUser: User;
  code?: string;
  name?: string;
  pin_code: string;
  user_name?: string;
  role_title?: string;
  hourly_rate?: number;
}): Promise<{ addedAccount: LinkedPointAccount; allAccounts: LinkedPointAccount[] }> {
  const { mode, currentUser, code, name, pin_code, user_name, role_title, hourly_rate } = params;

  const cleanPin = String(pin_code || '').trim();
  const t = getTranslations();
  const tErr = t.errors;
  if (!cleanPin) {
    throw new Error(tErr.enterPointPin);
  }

  // Fetch current user row to obtain password_hash & existing metadata
  const { data: currentRow } = isValidUuid(currentUser.id)
    ? await supabase.from('users').select('*').eq('id', currentUser.id).maybeSingle()
    : { data: null };

  const currentMeta = currentRow ? parseUserMetadata(currentRow) : null;
  const profileGroupId =
    currentMeta?.profile_group_id ||
    currentUser.profile_group_id ||
    (isValidUuid(currentUser.id) ? currentUser.id : `grp-${Date.now()}`);

  const realTgId =
    currentMeta?.telegram_id ||
    (currentUser.telegram_id && isNumericTelegramId(currentUser.telegram_id)
      ? currentUser.telegram_id
      : isNumericTelegramId(currentUser.tg_id)
      ? currentUser.tg_id
      : '');

  const baseLogin = (currentMeta?.login_alias || currentUser.login_alias || currentUser.username || `user_${Date.now()}`).trim();
  const displayName = (user_name || currentUser.name || baseLogin).trim();
  const displayRole = (role_title || currentUser.role_title || t.common.employee).trim();
  const targetRate = Number(hourly_rate) || currentUser.hourly_rate || 350;
  const passwordHashToUse = currentRow?.password_hash || hashPassword(cleanPin + 'Aa1!');

  // Persist profileGroupId onto current user row so Supabase always links existing + new points together
  if (currentRow && !currentMeta?.profile_group_id) {
    await persistTelegramBindingOnUserRow(currentRow, {
      ...(realTgId ? { telegram_id: realTgId } : {}),
      ...(currentMeta?.tg_username || currentUser.tg_username
        ? { tg_username: currentMeta?.tg_username || currentUser.tg_username }
        : {}),
      ...(currentMeta?.tg_name || currentUser.tg_name
        ? { tg_name: currentMeta?.tg_name || currentUser.tg_name }
        : {}),
      profile_group_id: profileGroupId,
    });
  }

  let pointData: any = null;
  let insertedOrExistingRow: any = null;

  if (mode === 'create') {
    const pointName = String(name || '').trim();
    if (!pointName) {
      throw new Error(tErr.enterNewPointName);
    }

    const cleanName = pointName.replace(/[^a-zA-Z0-9]/g, '').slice(0, 3).toUpperCase();
    const prefix = cleanName.length >= 2 ? cleanName : 'POINT';
    const randNum = Math.floor(100 + Math.random() * 900);
    const generatedCode = `${prefix}-${randNum}`;

    let { data: createdPoint, error: pointErr } = await supabase
      .from('points')
      .insert({ code: generatedCode, name: pointName, pin: cleanPin })
      .select()
      .single();

    if (
      pointErr &&
      (pointErr.code === '42703' ||
        pointErr.code === 'PGRST204' ||
        String(pointErr.message || '').toLowerCase().includes('pin'))
    ) {
      const retryPt = await supabase
        .from('points')
        .insert({ code: generatedCode, name: pointName })
        .select()
        .single();
      createdPoint = retryPt.data;
      pointErr = retryPt.error;
    }

    if (pointErr || !createdPoint) {
      throw new Error(pointErr?.message || tErr.actionCreatePoint);
    }
    pointData = createdPoint;

    const newMeta: any = {
      name: displayName,
      role_title: displayRole,
      hourly_rate: targetRate,
      default_rate_type: currentUser.default_rate_type || 'hourly',
      shift_flat_rate: currentUser.shift_flat_rate || 0,
      sales_percent: currentUser.sales_percent || 0,
      shared_sales_percent: currentUser.shared_sales_percent || 0,
      schedule_mode: 'weekly',
      fixed_pattern: '2/2',
      currency: normalizeCurrency(currentMeta?.currency || currentUser.currency),
      language: currentMeta?.language || currentUser.language || getCurrentLanguage(),
      tg_id: realTgId || baseLogin,
      ...(realTgId ? { telegram_id: realTgId } : {}),
      ...(currentUser.tg_username ? { tg_username: currentUser.tg_username } : {}),
      ...(currentUser.tg_name ? { tg_name: currentUser.tg_name } : {}),
      profile_group_id: profileGroupId,
      login_alias: baseLogin,
      point_pin: cleanPin,
    };

    const scopedUsername = `${baseLogin}__${generatedCode}`;
    const { data: newUserRow, error: userErr } = await supabase
      .from('users')
      .insert({
        point_code: generatedCode,
        username: scopedUsername,
        password_hash: passwordHashToUse,
        role: 'admin',
        position: JSON.stringify(newMeta),
      })
      .select()
      .single();

    if (userErr || !newUserRow) {
      try {
        await supabase.from('points').delete().eq('code', generatedCode);
      } catch {}
      throw new Error(userErr?.message || tErr.actionCreatePoint);
    }

    insertedOrExistingRow = newUserRow;
  } else {
    const cleanCode = String(code || '').trim().toUpperCase();
    if (!cleanCode) {
      throw new Error(tErr.enterPointCode);
    }

    const effectivePoints = await fetchEffectivePoints();
    const foundEffective = findEffectivePoint(effectivePoints, cleanCode);
    if (!foundEffective) {
      throw new Error(tErr.pointNotFoundByCode);
    }
    pointData = foundEffective;
    const queryCodes = getPointQueryCodes(foundEffective, cleanCode);

    const { data: allUsersRaw } = await supabase
      .from('users')
      .select('*')
      .order('created_at', { ascending: true });

    const realPointUsers = resolveEffectiveUsers(allUsersRaw || []).filter(
      (u) => !isSuperadminAccountRow(u) && u.point_code && queryCodes.includes(String(u.point_code))
    );

    const dbPin: string | null = foundEffective.pin ? String(foundEffective.pin).trim() : null;

    let pinMatches = false;
    if (dbPin !== null && dbPin !== '') {
      pinMatches = String(dbPin).trim() === cleanPin;
    } else if (realPointUsers.length > 0) {
      pinMatches = realPointUsers.some(
        (u) => String(u.password_hash || '').trim() === cleanPin || verifyPassword(cleanPin, u.password_hash)
      );
    } else {
      pinMatches = true;
    }

    if (!pinMatches) {
      throw new Error(tErr.wrongPin);
    }

    // Check if user is already a member of this point
    const alreadyMember = realPointUsers.find((u) => {
      const m = parseUserMetadata(u);
      return (
        (m.profile_group_id && m.profile_group_id === profileGroupId) ||
        (realTgId && (m.telegram_id === realTgId || m.tg_id === realTgId)) ||
        (u.username && u.username.toLowerCase() === baseLogin.toLowerCase()) ||
        (m.login_alias && m.login_alias.toLowerCase() === baseLogin.toLowerCase())
      );
    });

    if (alreadyMember) {
      insertedOrExistingRow = await persistTelegramBindingOnUserRow(alreadyMember, {
        ...(realTgId ? { telegram_id: realTgId } : {}),
        ...(currentUser.tg_username ? { tg_username: currentUser.tg_username } : {}),
        ...(currentUser.tg_name ? { tg_name: currentUser.tg_name } : {}),
        profile_group_id: profileGroupId,
      });
    } else {
      const newMeta: any = {
        name: displayName,
        role_title: displayRole,
        hourly_rate: targetRate,
        default_rate_type: currentUser.default_rate_type || 'hourly',
        shift_flat_rate: currentUser.shift_flat_rate || 0,
        sales_percent: currentUser.sales_percent || 0,
        shared_sales_percent: currentUser.shared_sales_percent || 0,
        schedule_mode: 'weekly',
        fixed_pattern: '2/2',
        currency: normalizeCurrency(currentMeta?.currency || currentUser.currency),
        language: currentMeta?.language || currentUser.language || getCurrentLanguage(),
        tg_id: realTgId || baseLogin,
        ...(realTgId ? { telegram_id: realTgId } : {}),
        ...(currentUser.tg_username ? { tg_username: currentUser.tg_username } : {}),
        ...(currentUser.tg_name ? { tg_name: currentUser.tg_name } : {}),
        profile_group_id: profileGroupId,
        login_alias: baseLogin,
        point_pin: cleanPin,
      };

      const scopedUsername = `${baseLogin}__${foundEffective.code}`;
      let insertRes = await supabase
        .from('users')
        .insert({
          point_code: foundEffective.raw_code,
          username: scopedUsername,
          password_hash: passwordHashToUse,
          role: 'employee',
          position: JSON.stringify(newMeta),
        })
        .select()
        .single();

      if (insertRes.error && isDuplicateUsernameError(insertRes.error)) {
        const fallbackUsername = `${baseLogin}__${foundEffective.code}_${Math.floor(100 + Math.random() * 900)}`;
        insertRes = await supabase
          .from('users')
          .insert({
            point_code: foundEffective.raw_code,
            username: fallbackUsername,
            password_hash: passwordHashToUse,
            role: 'employee',
            position: JSON.stringify(newMeta),
          })
          .select()
          .single();
      }

      if (insertRes.error || !insertRes.data) {
        throw new Error(insertRes.error?.message || tErr.actionJoinPoint);
      }
      insertedOrExistingRow = insertRes.data;
    }
  }

  const mappedAddedUser = mapSupabaseUser(insertedOrExistingRow, pointData);
  const addedAccount: LinkedPointAccount = {
    user: { ...mappedAddedUser, profile_group_id: profileGroupId },
    workplace: {
      id: pointData.id || pointData.code,
      code: pointData.code,
      name: pointData.name || pointData.code,
    },
  };

  let allAccounts = await fetchLinkedAccountsForUser(addedAccount.user);
  if (!allAccounts.some((a) => a.workplace.code === addedAccount.workplace.code)) {
    allAccounts = [...allAccounts, addedAccount];
  }

  return { addedAccount, allAccounts };
}

/**
 * Verify an existing superadmin session strictly against the DB Admin (role=superadmin) record
 */
export async function verifySuperadminSessionInSupabase(
  userId?: string | null
): Promise<{ valid: boolean; user?: User }> {
  const { data: allUsers, error } = await supabase
    .from('users')
    .select('*')
    .order('created_at', { ascending: true });

  if (error || !allUsers) return { valid: false };

  const effectiveUsers = resolveEffectiveUsers(allUsers);
  const adminRow = effectiveUsers.find((u) => {
    if (!isSuperadminAccountRow(u)) return false;
    if (userId && isValidUuid(userId)) {
      return u.id === userId;
    }
    return true;
  });

  if (!adminRow) return { valid: false };

  const allPointsName = getTranslations().common.allPoints;
  const mapped = mapSupabaseUser(adminRow, {
    id: 'superadmin',
    code: 'ALL',
    raw_code: 'ALL',
    name: allPointsName,
  });
  return {
    valid: true,
    user: {
      ...mapped,
      is_superadmin: true,
      workplace_name: allPointsName,
      workplace_code: 'ALL',
      workplace_id: 'superadmin',
    },
  };
}

/**
 * Log into profile using username & password from Supabase users
 */
export async function profileLoginInSupabase(
  usernameOrTgId: string,
  passwordOrPin: string
): Promise<{ user: User; workplace: any; allAccounts?: LinkedPointAccount[] }> {
  const cleanUsername = usernameOrTgId.trim();
  const cleanPassword = passwordOrPin.trim();
  const t = getTranslations();
  const tErr = t.errors;

  if (!cleanPassword) {
    throw new Error(tErr.enterPassword);
  }

  // Strictly bind Superadmin access to database account with login "Admin" and role/flag "superadmin"
  if (cleanUsername.toLowerCase() === 'admin') {
    const { data: allUsers, error } = await supabase
      .from('users')
      .select('*')
      .order('created_at', { ascending: true });

    if (error || !allUsers) {
      throw new Error(tErr.dbConnectionError);
    }

    const effectiveUsers = resolveEffectiveUsers(allUsers);
    const adminRow = effectiveUsers.find((u) => isSuperadminAccountRow(u));

    if (!adminRow || !verifyPassword(cleanPassword, adminRow.password_hash)) {
      throw new Error(tErr.wrongAdminCredentials);
    }

    const allPointsName = t.common.allPoints;
    const mappedAdmin = mapSupabaseUser(adminRow, {
      id: 'superadmin',
      code: 'ALL',
      raw_code: 'ALL',
      name: allPointsName,
    });

    return {
      user: {
        ...mappedAdmin,
        is_superadmin: true,
        workplace_name: allPointsName,
        workplace_code: 'ALL',
        workplace_id: 'superadmin',
      },
      workplace: { id: 'superadmin', code: 'ALL', name: allPointsName },
    };
  }

  const accounts = await fetchUserAccountsByCredentials(cleanUsername, cleanPassword);
  const primary = accounts[0];

  return {
    user: primary.user,
    workplace: primary.workplace,
    allAccounts: accounts,
  };
}

/**
 * Fetch current user profile by user ID, username, or Telegram ID
 */
export async function fetchUserFromSupabase(identifier: string): Promise<User | null> {
  if (!identifier) return null;

  const preferredUserId =
    typeof window !== 'undefined' && window.localStorage
      ? localStorage.getItem('chaspik_active_user_id')
      : null;

  const [{ data: allUsers }, pointsMap] = await Promise.all([
    supabase.from('users').select('*').order('created_at', { ascending: true }),
    fetchAllPointsMap(),
  ]);

  if (!allUsers) return null;
  const effectiveUsers = resolveEffectiveUsers(allUsers).filter((u) => !isSuperadminAccountRow(u));

  // 1. Check preferred active user ID first if valid UUID
  if (preferredUserId && isValidUuid(preferredUserId)) {
    const prefUser = effectiveUsers.find((u) => u.id === preferredUserId);
    if (prefUser) {
      const m = parseUserMetadata(prefUser);
      const matchesIdentifier =
        prefUser.id === identifier ||
        (prefUser.username && prefUser.username.toLowerCase() === identifier.toLowerCase()) ||
        (m.login_alias && m.login_alias.toLowerCase() === identifier.toLowerCase()) ||
        String(m.telegram_id || '') === identifier ||
        String(m.tg_id || '') === identifier;

      if (matchesIdentifier) {
        return mapSupabaseUser(prefUser, pointsMap.get(prefUser.point_code));
      }
    }
  }

  // 2. Try finding by UUID ID only if valid UUID
  let targetUser: any = null;
  if (isValidUuid(identifier)) {
    targetUser = effectiveUsers.find((u) => u.id === identifier) || null;
  }

  // 3. Try by exact username / login_alias
  if (!targetUser) {
    targetUser =
      effectiveUsers.find((u) => {
        const m = parseUserMetadata(u);
        return (
          (u.username && u.username.toLowerCase() === identifier.toLowerCase()) ||
          (m.login_alias && m.login_alias.toLowerCase() === identifier.toLowerCase())
        );
      }) || null;
  }

  // 4. Try by Telegram ID inside resolved metadata
  if (!targetUser) {
    const tgAccounts = await fetchUserAccountsByTelegramId(identifier);
    if (tgAccounts.length > 0) {
      return tgAccounts[0].user;
    }
    return null;
  }

  return mapSupabaseUser(targetUser, pointsMap.get(targetUser.point_code));
}

/**
 * Fetch team members for a point code from Supabase users
 */
export async function fetchTeamMembersFromSupabase(pointCode: string): Promise<User[]> {
  if (!pointCode) return [];

  const [effectivePoints, { data: allUsers, error }] = await Promise.all([
    fetchEffectivePoints(),
    supabase.from('users').select('*').order('created_at', { ascending: true }),
  ]);

  if (error || !allUsers) {
    console.error('Error fetching team members:', error);
    return [];
  }

  const effectivePoint = findEffectivePoint(effectivePoints, pointCode);
  const queryCodes = getPointQueryCodes(effectivePoint, pointCode);
  const effectiveUsers = resolveEffectiveUsers(allUsers);

  return effectiveUsers
    .filter((u) => !isSuperadminAccountRow(u) && u.point_code && queryCodes.includes(String(u.point_code)))
    .map((u) => mapSupabaseUser(u, effectivePoint));
}

/**
 * Update personal rate settings or position in Supabase users table
 */
export async function updateRateSettingsInSupabase(
  userId: string,
  settings: {
    hourly_rate?: number;
    shift_flat_rate?: number;
    sales_percent?: number;
    shared_sales_percent?: number;
    default_rate_type?: 'hourly' | 'fixed_shift' | 'percent' | 'combined';
    currency?: CurrencyCode;
    language?: Language;
    role_title?: string;
    username?: string;
    password?: string;
    schedule_mode?: ScheduleMode;
    fixed_pattern?: FixedPattern;
  }
): Promise<User> {
  const t = getTranslations(settings.language);
  const tErr = t.errors;

  // 1. Superadmin special handling (when previewing a point as Admin)
  if (userId.startsWith('superadmin') || userId === 'superadmin') {
    let workplaceCode = '';
    let workplaceName = t.common.allPoints;
    let workplaceId = 'superadmin';
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const storedPoint = localStorage.getItem('chaspik_superadmin_selected_point');
        if (storedPoint) {
          const parsed = JSON.parse(storedPoint);
          workplaceCode = parsed.code || '';
          workplaceName = parsed.name || '';
          workplaceId = parsed.id || '';
        }
      }
    } catch {}

    return {
      id: userId,
      tg_id: 'superadmin',
      username: 'Admin',
      name: t.auth.superadminTitle,
      role: 'superadmin',
      role_title: settings.role_title !== undefined ? settings.role_title : t.auth.superadminRole,
      currency: normalizeCurrency(settings.currency),
      language: settings.language || getCurrentLanguage(),
      default_rate_type: settings.default_rate_type || 'hourly',
      hourly_rate: settings.hourly_rate !== undefined ? Number(settings.hourly_rate) : 0,
      shift_flat_rate: settings.shift_flat_rate !== undefined ? Number(settings.shift_flat_rate) : 0,
      sales_percent: settings.sales_percent !== undefined ? Number(settings.sales_percent) : 0,
      shared_sales_percent: settings.shared_sales_percent !== undefined ? Number(settings.shared_sales_percent) : 0,
      schedule_mode: settings.schedule_mode || 'weekly',
      fixed_pattern: settings.fixed_pattern || '2/2',
      workplace_id: workplaceId,
      workplace_code: workplaceCode,
      workplace_name: workplaceName,
      created_at: new Date().toISOString(),
      is_superadmin: true,
    };
  }

  // 2. Regular user lookup directly from Supabase
  const { data: allUsers, error: fetchErr } = await supabase
    .from('users')
    .select('*')
    .order('created_at', { ascending: true });

  if (fetchErr || !allUsers) {
    throw new Error(fetchErr?.message || tErr.dbReadError);
  }

  const effectiveUsers = resolveEffectiveUsers(allUsers);
  let currentUser = effectiveUsers.find((u) => u.id === userId) || null;
  if (!currentUser) {
    currentUser =
      effectiveUsers.find(
        (u) => u.username && u.username.toLowerCase() === String(userId).toLowerCase()
      ) || null;
  }

  if (!currentUser) {
    throw new Error(tErr.userNotFoundInDb);
  }

  const cleanNewUsername = settings.username ? settings.username.trim() : undefined;
  if (cleanNewUsername) {
    if (cleanNewUsername.toLowerCase() === 'admin') {
      throw new Error(tErr.adminReserved);
    }
    const conflict = effectiveUsers.find((u) => {
      if (u.id === currentUser.id) return false;
      const um = parseUserMetadata(u);
      return (
        (u.username && u.username.toLowerCase() === cleanNewUsername.toLowerCase()) ||
        (um.login_alias && um.login_alias.toLowerCase() === cleanNewUsername.toLowerCase())
      );
    });
    if (conflict) {
      throw new Error(getDuplicateUsernameMessage());
    }
  }

  const existingMeta = parseUserMetadata(currentUser);
  const updatedRateType = normalizeRateType(settings.default_rate_type || existingMeta.default_rate_type);
  const updatedFlatRate = settings.shift_flat_rate !== undefined ? Number(settings.shift_flat_rate) : existingMeta.shift_flat_rate;
  const nowIso = new Date().toISOString();

  const updatedCurrency = settings.currency
    ? normalizeCurrency(settings.currency)
    : normalizeCurrency(existingMeta.currency);

  const updatedLanguage = settings.language
    ? normalizeLanguage(settings.language) || existingMeta.language
    : existingMeta.language;

  const updatedMeta: any = {
    ...existingMeta,
    role_title: settings.role_title !== undefined ? settings.role_title : existingMeta.role_title,
    currency: updatedCurrency,
    ...(updatedLanguage ? { language: updatedLanguage } : {}),
    hourly_rate: settings.hourly_rate !== undefined ? Number(settings.hourly_rate) : existingMeta.hourly_rate,
    shift_flat_rate: updatedFlatRate,
    fixed_rate: updatedFlatRate,
    sales_percent: settings.sales_percent !== undefined ? Number(settings.sales_percent) : existingMeta.sales_percent,
    shared_sales_percent: settings.shared_sales_percent !== undefined ? Number(settings.shared_sales_percent) : (existingMeta.shared_sales_percent || 0),
    default_rate_type: updatedRateType,
    payment_type: updatedRateType,
    schedule_mode: settings.schedule_mode || existingMeta.schedule_mode,
    fixed_pattern: settings.fixed_pattern || existingMeta.fixed_pattern,
    ...(cleanNewUsername && existingMeta.login_alias ? { login_alias: cleanNewUsername } : {}),
    updated_at: nowIso,
  };

  let newPasswordHash: string | undefined;
  if (settings.password && settings.password.trim()) {
    const passValidation = validatePasswordStrength(settings.password);
    if (!passValidation.isValid) {
      throw new Error(passValidation.message);
    }
    newPasswordHash = hashPassword(settings.password.trim());
  }

  const updatePayload: any = {
    position: JSON.stringify(updatedMeta),
  };
  if (cleanNewUsername) {
    updatePayload.username = cleanNewUsername;
  }
  if (newPasswordHash) {
    updatePayload.password_hash = newPasswordHash;
  }

  const { data: updatedRows, error: updateErr } = await supabase
    .from('users')
    .update(updatePayload)
    .eq('id', currentUser.id)
    .select();

  if (updateErr) {
    if (isDuplicateUsernameError(updateErr)) {
      throw new Error(getDuplicateUsernameMessage());
    }
    throw new Error(formatSupabaseWriteError(tErr.actionUpdateProfile, updateErr, 0, 'users'));
  }

  if (!updatedRows || updatedRows.length === 0) {
    throw new Error(formatSupabaseWriteError(tErr.actionUpdateProfile, null, 0, 'users'));
  }

  const updatedUserRow = updatedRows[0];

  // Sync shifts.username if login changed
  if (cleanNewUsername && cleanNewUsername !== currentUser.username) {
    const { error: shiftUserErr } = await supabase
      .from('shifts')
      .update({ username: cleanNewUsername })
      .eq('user_id', currentUser.id);
    if (shiftUserErr) {
      throw new Error(formatSupabaseWriteError(tErr.actionUpdateProfile, shiftUserErr, undefined, 'shifts'));
    }
  }

  clearLegacyUserLocalCaches(currentUser.id);

  const pointsMap = await fetchAllPointsMap();
  const pointData = pointsMap.get(updatedUserRow.point_code);
  return mapSupabaseUser(updatedUserRow, pointData);
}

// -------------------------------------------------------------
// SHIFTS SERVICES (PLANNED, ACTUAL, SWAP EXCHANGE)
// -------------------------------------------------------------

/**
 * Fetch shifts from Supabase for a point code
 */
export async function fetchShiftsFromSupabase(params: {
  pointCode: string;
  month?: string;
  userId?: string;
  username?: string;
}): Promise<{
  plannedShifts: PlannedShift[];
  myShifts: Shift[];
  allShifts: Shift[];
  planStats: PlanStats;
  stats: MonthStats;
  allPointStats: MonthStats;
}> {
  const { pointCode, month, userId, username } = params;

  if (!pointCode) {
    return {
      plannedShifts: [],
      myShifts: [],
      allShifts: [],
      planStats: { plannedTotalEarned: 0, plannedTotalHours: 0, plannedShiftsCount: 0 },
      stats: { totalEarned: 0, totalHours: 0, shiftsCount: 0 },
      allPointStats: { totalEarned: 0, totalHours: 0, shiftsCount: 0 },
    };
  }

  const effectivePoints = await fetchEffectivePoints();
  const effectivePoint = findEffectivePoint(effectivePoints, pointCode);
  const queryCodes = getPointQueryCodes(effectivePoint, pointCode);

  // Query Supabase shifts table for this point (supporting raw_code, overridden code, and case variants)
  let query = supabase.from('shifts').select('*').in('point_code', queryCodes);

  if (month) {
    // Filter by +/- 1 month window around target month (e.g. 2026-12)
    const [y, m] = month.split('-').map(Number);
    const prevM = m === 1 ? 12 : m - 1;
    const prevY = m === 1 ? y - 1 : y;
    const nextM = m === 12 ? 1 : m + 1;
    const nextY = m === 12 ? y + 1 : y;
    const lastNextDay = new Date(nextY, nextM, 0).getDate();
    const minDate = `${prevY}-${String(prevM).padStart(2, '0')}-01`;
    const maxDate = `${nextY}-${String(nextM).padStart(2, '0')}-${String(lastNextDay).padStart(2, '0')}`;
    query = query.gte('shift_date', minDate).lte('shift_date', maxDate);
  }

  const { data: rawShifts, error } = await query.order('created_at', { ascending: false });

  if (error || !rawShifts) {
    console.error('Error fetching shifts from Supabase:', error);
    return {
      plannedShifts: [],
      myShifts: [],
      allShifts: [],
      planStats: { plannedTotalEarned: 0, plannedTotalHours: 0, plannedShiftsCount: 0 },
      stats: { totalEarned: 0, totalHours: 0, shiftsCount: 0 },
      allPointStats: { totalEarned: 0, totalHours: 0, shiftsCount: 0 },
    };
  }

  // Fetch users for this point & resolve overrides so renamed display names/usernames stay linked
  const { data: allPointUsersRaw } = await supabase
    .from('users')
    .select('*')
    .in('point_code', queryCodes)
    .order('created_at', { ascending: true });

  const resolvedPointUsers = resolveEffectiveUsers(allPointUsersRaw || []).filter(
    (u) => !isSuperadminAccountRow(u)
  );
  const pointDisplayName = effectivePoint?.name || pointCode;
  const pointDisplayCode = effectivePoint?.code || pointCode;
  const pointWorkplaceId = effectivePoint?.raw_code || pointCode;

  const userFullMap = new Map<string, ReturnType<typeof parseUserMetadata>>();
  const canonicalUserIdMap = new Map<string, string>();

  const registerUserKey = (key: string | undefined, canonicalId: string, meta: ReturnType<typeof parseUserMetadata>) => {
    if (!key) return;
    userFullMap.set(key, meta);
    userFullMap.set(key.toLowerCase(), meta);
    canonicalUserIdMap.set(key, canonicalId);
    canonicalUserIdMap.set(key.toLowerCase(), canonicalId);
  };

  resolvedPointUsers.forEach((u) => {
    const meta = parseUserMetadata(u);
    registerUserKey(u.id, u.id, meta);
    registerUserKey(u.username, u.id, meta);
    if (Array.isArray(u._previous_usernames)) {
      u._previous_usernames.forEach((prev: string) => registerUserKey(prev, u.id, meta));
    }
  });

  const activeUserRow = resolvedPointUsers.find(
    (u) =>
      (userId && u.id === userId) ||
      (username &&
        (u.username?.toLowerCase() === username.toLowerCase() ||
          (u._previous_usernames || []).some((p: string) => p.toLowerCase() === username.toLowerCase())))
  );
  const myUsernameAliases = new Set<string>();
  const addMyAlias = (val?: string) => {
    if (!val) return;
    myUsernameAliases.add(val);
    myUsernameAliases.add(val.toLowerCase());
  };
  addMyAlias(username);
  addMyAlias(activeUserRow?.username);
  if (Array.isArray(activeUserRow?._previous_usernames)) {
    activeUserRow._previous_usernames.forEach((p: string) => addMyAlias(p));
  }

  const isRowOwnedByUser = (rowUserId?: string, rowUsername?: string, displayName?: string) => {
    if (userId && rowUserId === userId) return true;
    if (rowUsername && (myUsernameAliases.has(rowUsername) || myUsernameAliases.has(rowUsername.toLowerCase()))) {
      return true;
    }
    if (displayName && (myUsernameAliases.has(displayName) || myUsernameAliases.has(displayName.toLowerCase()))) {
      return true;
    }
    return false;
  };

  const resolveRowHours = (row: any): number => {
    if (row.hours !== null && row.hours !== undefined) {
      return Number(row.hours);
    }
    if (row.start_time && row.end_time) {
      return calculateHoursWorked(formatTimeHHMM(row.start_time), formatTimeHHMM(row.end_time));
    }
    return 0;
  };

  const resolveCanonicalUserKey = (row: any): string => {
    if (row.user_id && canonicalUserIdMap.has(row.user_id)) {
      return canonicalUserIdMap.get(row.user_id)!;
    }
    if (row.username) {
      const lower = String(row.username).toLowerCase();
      if (canonicalUserIdMap.has(lower)) {
        return canonicalUserIdMap.get(lower)!;
      }
      return lower;
    }
    return String(row.user_id || row.id);
  };

  const resolveRowUserMeta = (row: any) => {
    const uname = row.username ? String(row.username) : '';
    return (
      (row.user_id && userFullMap.get(row.user_id)) ||
      (uname && (userFullMap.get(uname) || userFullMap.get(uname.toLowerCase()))) ||
      undefined
    );
  };

  // Group ALL point shifts by (shift_date, canonicalUserKey) so the Team Schedule shows
  // every employee's shifts on the point — whether created as planned (tips === null) OR logged directly (tips !== null).
  const scheduleBuckets = new Map<string, { planned: any[]; actual: any[] }>();

  for (const row of rawShifts) {
    const key = `${row.shift_date}___${resolveCanonicalUserKey(row)}`;
    let bucket = scheduleBuckets.get(key);
    if (!bucket) {
      bucket = { planned: [], actual: [] };
      scheduleBuckets.set(key, bucket);
    }
    if (row.tips === null || row.tips === undefined) {
      bucket.planned.push(row);
    } else {
      bucket.actual.push(row);
    }
  }

  const scheduleRows: Array<{ row: any; isConfirmedFact: boolean }> = [];
  scheduleBuckets.forEach((bucket) => {
    // rawShifts is ordered newest-first (created_at DESC)
    const newestPlanned = bucket.planned[0];
    const newestActual = bucket.actual[0];

    if (newestPlanned && resolveRowHours(newestPlanned) > 0) {
      scheduleRows.push({ row: newestPlanned, isConfirmedFact: false });
    } else if (newestActual && resolveRowHours(newestActual) > 0) {
      scheduleRows.push({ row: newestActual, isConfirmedFact: true });
    }
  });

  // Sort chronologically for schedule display
  scheduleRows.sort((a, b) => a.row.shift_date.localeCompare(b.row.shift_date));

  const plannedShifts: PlannedShift[] = scheduleRows.map(({ row, isConfirmedFact }) => {
    const hours = resolveRowHours(row);
    const userMeta = resolveRowUserMeta(row);
    const hourlyRate = Number(row.hourly_rate || userMeta?.hourly_rate || 350);
    const displayName = userMeta?.name || row.username;
    const roleTitle = userMeta?.role_title || getTranslations().common.employee;
    const rateType = normalizeRateType(userMeta?.default_rate_type);
    const shiftFlatRate = userMeta?.shift_flat_rate ?? 0;
    const salesPercent = userMeta?.sales_percent ?? 0;
    const sharedSalesPercent = userMeta?.shared_sales_percent ?? 0;

    let plannedEarned = 0;
    if (rateType === 'hourly') {
      plannedEarned = Math.round(hours * hourlyRate);
    } else if (rateType === 'fixed_shift') {
      plannedEarned = Math.round(shiftFlatRate);
    } else if (rateType === 'combined') {
      plannedEarned = Math.round(hours * hourlyRate + shiftFlatRate);
    } else if (rateType === 'percent') {
      plannedEarned = 0;
    }

    return {
      id: row.id,
      user_id: row.user_id || row.username,
      workplace_id: pointWorkplaceId,
      workplace_code: pointDisplayCode,
      workplace_name: pointDisplayName,
      currency: normalizeCurrency(userMeta?.currency),
      date: row.shift_date,
      is_day_off: 0,
      start_time: formatTimeHHMM(row.start_time),
      end_time: formatTimeHHMM(row.end_time),
      hours_worked: hours,
      planned_earned: plannedEarned,
      swap_status: row.on_market ? 'seeking_swap' : 'none',
      swap_note: row.on_market ? getTranslations().calendar.seekingSwapShort : undefined,
      comment: '',
      user_name: displayName,
      role_title: roleTitle,
      default_rate_type: rateType,
      hourly_rate: hourlyRate,
      shift_flat_rate: shiftFlatRate,
      sales_percent: salesPercent,
      shared_sales_percent: sharedSalesPercent,
      schedule_type: row.is_fixed ? 'fixed' : 'weekly',
      is_confirmed_fact: isConfirmedFact,
      created_at: row.created_at,
      updated_at: row.created_at,
    };
  });

  // Calculate planned stats for the active user in current month
  let plannedTotalEarned = 0;
  let plannedTotalHours = 0;
  let plannedShiftsCount = 0;

  plannedShifts.forEach((ps, idx) => {
    const rawRow = scheduleRows[idx]?.row;
    const isMe = isRowOwnedByUser(ps.user_id, rawRow?.username, ps.user_name);
    const matchesMonth = month ? ps.date.startsWith(month) : true;
    if (isMe && matchesMonth) {
      plannedTotalEarned += ps.planned_earned;
      plannedTotalHours += ps.hours_worked;
      plannedShiftsCount += 1;
    }
  });

  // Map ALL actual worked shifts (ФАКТ) for the point (where tips !== null), deduplicated newest-first per (date, employee)
  const seenActualKeys = new Set<string>();
  const allActualRows: typeof rawShifts = [];
  for (const row of rawShifts) {
    if (row.tips === null || row.tips === undefined) continue;
    const key = `${row.shift_date}___${resolveCanonicalUserKey(row)}`;
    if (!seenActualKeys.has(key)) {
      seenActualKeys.add(key);
      if (resolveRowHours(row) > 0) {
        allActualRows.push(row);
      }
    }
  }

  let factTotalEarned = 0;
  let factTotalHours = 0;
  let factShiftsCount = 0;
  let factTotalBase = 0;
  let factTotalPersonalPercent = 0;
  let factTotalSharedPercent = 0;
  let factTotalTips = 0;

  let pointFactTotalEarned = 0;
  let pointFactTotalHours = 0;
  let pointFactShiftsCount = 0;
  let pointFactTotalBase = 0;
  let pointFactTotalPersonalPercent = 0;
  let pointFactTotalSharedPercent = 0;
  let pointFactTotalTips = 0;

  const myShifts: Shift[] = [];
  const allShifts: Shift[] = [];

  allActualRows.forEach((row) => {
    const hours = resolveRowHours(row);
    const hourlyRate = Number(row.hourly_rate || 350);
    const tips = Number(row.tips || 0);

    const userMeta = resolveRowUserMeta(row);
    const displayName = userMeta?.name || row.username;
    const roleTitle = userMeta?.role_title || getTranslations().common.employee;

    let savedShiftMeta: any = null;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const cached = localStorage.getItem(`chaspik_shift_meta_${row.id}`) ||
                       localStorage.getItem(`chaspik_shift_meta_${row.shift_date}_${row.user_id}`) ||
                       localStorage.getItem(`chaspik_shift_meta_${row.shift_date}_${row.username}`);
        if (cached) savedShiftMeta = JSON.parse(cached);
      }
    } catch (e) {}

    const rateType = savedShiftMeta?.rate_type || userMeta?.default_rate_type || 'hourly';
    const shiftFlatRate = savedShiftMeta?.shift_flat_rate ?? userMeta?.shift_flat_rate ?? 0;
    const salesPercent = savedShiftMeta?.sales_percent ?? userMeta?.sales_percent ?? 0;
    const sharedSalesPercent = savedShiftMeta?.shared_sales_percent ?? userMeta?.shared_sales_percent ?? 0;
    const personalSales = savedShiftMeta?.personal_sales ?? 0;
    const sharedSales = savedShiftMeta?.shared_sales ?? 0;

    const shiftCurrency = normalizeCurrency(userMeta?.currency);

    const breakdown = calculateShiftBreakdown({
      hoursWorked: hours,
      rateType,
      hourlyRate,
      shiftFlatRate,
      salesPercent,
      personalSales,
      sharedSalesPercent,
      sharedSales,
      tips,
      currency: shiftCurrency,
    });

    const totalEarned = breakdown.totalEarned;
    const matchesMonth = month ? row.shift_date.startsWith(month) : true;
    const isMe = isRowOwnedByUser(row.user_id, row.username, displayName);

    if (matchesMonth) {
      pointFactTotalEarned += totalEarned;
      pointFactTotalHours += hours;
      pointFactShiftsCount += 1;
      pointFactTotalBase += breakdown.baseEarned;
      pointFactTotalPersonalPercent += breakdown.personalPercentEarned;
      pointFactTotalSharedPercent += breakdown.sharedPercentEarned;
      pointFactTotalTips += breakdown.tips;

      if (isMe) {
        factTotalEarned += totalEarned;
        factTotalHours += hours;
        factShiftsCount += 1;
        factTotalBase += breakdown.baseEarned;
        factTotalPersonalPercent += breakdown.personalPercentEarned;
        factTotalSharedPercent += breakdown.sharedPercentEarned;
        factTotalTips += breakdown.tips;
      }
    }

    const mappedShift: Shift = {
      id: row.id,
      user_id: row.user_id || row.username,
      workplace_id: pointWorkplaceId,
      workplace_code: pointDisplayCode,
      workplace_name: pointDisplayName,
      currency: shiftCurrency,
      date: row.shift_date,
      is_day_off: 0,
      start_time: formatTimeHHMM(row.start_time),
      end_time: formatTimeHHMM(row.end_time),
      hours_worked: hours,
      rate_type: normalizeRateType(rateType),
      hourly_rate: hourlyRate,
      shift_flat_rate: shiftFlatRate,
      sales_percent: salesPercent,
      personal_sales: personalSales,
      shared_sales_percent: sharedSalesPercent,
      shared_sales: sharedSales,
      base_earned: breakdown.baseEarned,
      personal_sales_earned: breakdown.personalPercentEarned,
      shared_sales_earned: breakdown.sharedPercentEarned,
      tips,
      total_earned: totalEarned,
      comment: savedShiftMeta?.comment || '',
      user_name: displayName,
      role_title: roleTitle,
      created_at: row.created_at,
      updated_at: row.created_at,
    };

    allShifts.push(mappedShift);
    if (isMe) {
      myShifts.push(mappedShift);
    }
  });

  return {
    plannedShifts,
    myShifts,
    allShifts,
    planStats: {
      plannedTotalEarned,
      plannedTotalHours: Math.round(plannedTotalHours * 10) / 10,
      plannedShiftsCount,
    },
    stats: {
      totalEarned: factTotalEarned,
      totalHours: Math.round(factTotalHours * 10) / 10,
      shiftsCount: factShiftsCount,
      baseEarned: factTotalBase,
      personalPercentEarned: factTotalPersonalPercent,
      sharedPercentEarned: factTotalSharedPercent,
      tipsTotal: factTotalTips,
    },
    allPointStats: {
      totalEarned: pointFactTotalEarned,
      totalHours: Math.round(pointFactTotalHours * 10) / 10,
      shiftsCount: pointFactShiftsCount,
      baseEarned: pointFactTotalBase,
      personalPercentEarned: pointFactTotalPersonalPercent,
      sharedPercentEarned: pointFactTotalSharedPercent,
      tipsTotal: pointFactTotalTips,
    },
  };
}

/**
 * Fetch and aggregate factual shifts and user's own planned shifts across ALL linked points
 */
export async function fetchMultiPointCalendarShiftsFromSupabase(params: {
  accounts: LinkedPointAccount[];
  month: string;
}): Promise<{
  allMyShifts: Shift[];
  allMyPlannedShifts: PlannedShift[];
  totalStats: MonthStats;
  statsByPoint: Record<string, MonthStats>;
}> {
  const { accounts, month } = params;
  if (!accounts || accounts.length === 0) {
    return {
      allMyShifts: [],
      allMyPlannedShifts: [],
      totalStats: { totalEarned: 0, totalHours: 0, shiftsCount: 0 },
      statsByPoint: {},
    };
  }

  const results = await Promise.all(
    accounts.map(async (acc) => {
      const res = await fetchShiftsFromSupabase({
        pointCode: acc.workplace.code,
        month,
        userId: acc.user.id,
        username: acc.user.username,
      });
      return { acc, res };
    })
  );

  const allMyShifts: Shift[] = [];
  const allMyPlannedShifts: PlannedShift[] = [];
  const statsByPoint: Record<string, MonthStats> = {};

  let totalEarned = 0;
  let totalHours = 0;
  let shiftsCount = 0;
  let baseEarned = 0;
  let personalPercentEarned = 0;
  let sharedPercentEarned = 0;
  let tipsTotal = 0;

  results.forEach(({ acc, res }) => {
    const code = acc.workplace.code;
    const name = acc.workplace.name || code;

    statsByPoint[code] = res.stats;
    totalEarned += res.stats.totalEarned || 0;
    totalHours += res.stats.totalHours || 0;
    shiftsCount += res.stats.shiftsCount || 0;
    baseEarned += res.stats.baseEarned || 0;
    personalPercentEarned += res.stats.personalPercentEarned || 0;
    sharedPercentEarned += res.stats.sharedPercentEarned || 0;
    tipsTotal += res.stats.tipsTotal || 0;

    res.myShifts.forEach((s) => {
      allMyShifts.push({
        ...s,
        workplace_code: s.workplace_code || code,
        workplace_name: s.workplace_name || name,
      });
    });

    res.plannedShifts.forEach((ps) => {
      const isMe =
        ps.user_id === acc.user.id ||
        (acc.user.username && (ps.user_id === acc.user.username || ps.user_name === acc.user.username)) ||
        (acc.user.name && ps.user_name === acc.user.name);
      if (isMe) {
        allMyPlannedShifts.push({
          ...ps,
          workplace_code: ps.workplace_code || code,
          workplace_name: ps.workplace_name || name,
        });
      }
    });
  });

  allMyShifts.sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time));
  allMyPlannedShifts.sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time));

  return {
    allMyShifts,
    allMyPlannedShifts,
    totalStats: {
      totalEarned,
      totalHours: Math.round(totalHours * 10) / 10,
      shiftsCount,
      baseEarned,
      personalPercentEarned,
      sharedPercentEarned,
      tipsTotal,
    },
    statsByPoint,
  };
}

/**
 * Save or update a planned shift directly in Supabase shifts table
 */
export async function savePlannedShiftToSupabase(params: {
  shift_id?: string;
  point_code: string;
  user_id: string;
  username: string;
  date: string;
  start_time: string;
  end_time: string;
  hourly_rate?: number;
  shift_flat_rate?: number;
  sales_percent?: number;
  shared_sales_percent?: number;
  planned_personal_sales?: number;
  planned_shared_sales?: number;
  rate_type?: RateType;
  planned_earned?: number;
  schedule_type?: ScheduleMode;
  is_day_off?: number;
  comment?: string;
}): Promise<PlannedShift> {
  const {
    shift_id,
    point_code,
    user_id,
    username,
    date,
    start_time,
    end_time,
    hourly_rate = 350,
    shift_flat_rate = 0,
    sales_percent = 0,
    shared_sales_percent = 0,
    planned_personal_sales = 0,
    planned_shared_sales = 0,
    rate_type = 'hourly',
    planned_earned,
    schedule_type = 'weekly',
    is_day_off = 0,
  } = params;

  const effectivePoints = await fetchEffectivePoints();
  const effectivePoint = findEffectivePoint(effectivePoints, point_code);
  const dbPointCode = effectivePoint?.raw_code || point_code;
  const queryCodes = getPointQueryCodes(effectivePoint, point_code);

  const normalizedRateType = normalizeRateType(rate_type);

  if (is_day_off) {
    // If day off, remove existing planned shift by ID (when editing) or by date & user
    if (shift_id && isValidUuid(shift_id)) {
      const { error: delByIdErr } = await supabase
        .from('shifts')
        .delete()
        .eq('id', shift_id);
      if (delByIdErr) {
        throw new Error(formatSupabaseWriteError(getTranslations().errors.actionSaveShift, delByIdErr, undefined, 'shifts'));
      }
    } else {
      const { error: delDayErr } = await supabase
        .from('shifts')
        .delete()
        .in('point_code', queryCodes)
        .eq('shift_date', date)
        .eq('username', username)
        .is('tips', null);

      if (delDayErr) {
        throw new Error(formatSupabaseWriteError(getTranslations().errors.actionSaveShift, delDayErr, undefined, 'shifts'));
      }
    }

    return {
      id: `dayoff-${date}`,
      user_id,
      workplace_id: dbPointCode,
      workplace_code: effectivePoint?.code || point_code,
      workplace_name: effectivePoint?.name || point_code,
      date,
      is_day_off: 1,
      start_time: '12:00',
      end_time: '00:00',
      hours_worked: 0,
      planned_earned: 0,
      swap_status: 'none',
      user_name: username,
      default_rate_type: normalizedRateType,
      hourly_rate: Number(hourly_rate),
      shift_flat_rate: Number(shift_flat_rate),
      sales_percent: Number(sales_percent),
      shared_sales_percent: Number(shared_sales_percent),
      planned_personal_sales: Number(planned_personal_sales),
      planned_shared_sales: Number(planned_shared_sales),
      schedule_type,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
  }

  const hours = calculateHoursWorked(start_time, end_time);
  const formattedStart = formatTimeHHMM(start_time);
  const formattedEnd = formatTimeHHMM(end_time);

  const calculatedPlannedEarned = planned_earned !== undefined
    ? Math.round(planned_earned)
    : calculatePlannedEarned({
        hoursWorked: hours,
        rateType: normalizedRateType,
        hourlyRate: Number(hourly_rate),
        shiftFlatRate: Number(shift_flat_rate),
        salesPercent: Number(sales_percent),
        plannedSales: Number(planned_personal_sales),
        sharedSalesPercent: Number(shared_sales_percent),
        plannedSharedSales: Number(planned_shared_sales),
      });

  // Check if planned shift already exists by exact shift_id (editing/reassigning) or by date+username
  let targetExistingId: string | undefined;
  if (shift_id && isValidUuid(shift_id)) {
    const { data: byId } = await supabase
      .from('shifts')
      .select('id')
      .eq('id', shift_id)
      .maybeSingle();
    if (byId?.id) {
      targetExistingId = byId.id;
    }
  }
  if (!targetExistingId) {
    const { data: existing } = await supabase
      .from('shifts')
      .select('id')
      .in('point_code', queryCodes)
      .eq('shift_date', date)
      .eq('username', username)
      .is('tips', null)
      .maybeSingle();
    targetExistingId = existing?.id;
  }

  let resultRow: any = null;

  if (targetExistingId) {
    const { data: updatedRows, error } = await supabase
      .from('shifts')
      .update({
        point_code: dbPointCode,
        user_id,
        username,
        shift_date: date,
        start_time: formattedStart,
        end_time: formattedEnd,
        hours,
        hourly_rate: Number(hourly_rate),
        tips: null,
        is_fixed: schedule_type === 'fixed',
      })
      .eq('id', targetExistingId)
      .select();

    if (error || !updatedRows || updatedRows.length === 0) {
      throw new Error(
        formatSupabaseWriteError(
          getTranslations().errors.actionSaveShift,
          error,
          updatedRows?.length ?? 0,
          'shifts'
        )
      );
    }
    resultRow = updatedRows[0];
  } else {
    const { data: inserted, error } = await supabase
      .from('shifts')
      .insert({
        point_code: dbPointCode,
        user_id,
        username,
        shift_date: date,
        start_time: formattedStart,
        end_time: formattedEnd,
        hours,
        hourly_rate: Number(hourly_rate),
        tips: null,
        is_fixed: schedule_type === 'fixed',
        on_market: false,
      })
      .select()
      .single();

    if (error || !inserted) {
      throw new Error(formatSupabaseWriteError(getTranslations().errors.actionSaveShift, error, 0, 'shifts'));
    }
    resultRow = inserted;
  }

  return {
    id: resultRow.id,
    user_id: resultRow.user_id || username,
    workplace_id: resultRow.point_code,
    date: resultRow.shift_date,
    is_day_off: 0,
    start_time: formatTimeHHMM(resultRow.start_time),
    end_time: formatTimeHHMM(resultRow.end_time),
    hours_worked: Number(resultRow.hours),
    planned_earned: calculatedPlannedEarned,
    swap_status: resultRow.on_market ? 'seeking_swap' : 'none',
    user_name: resultRow.username,
    default_rate_type: normalizedRateType,
    hourly_rate: Number(hourly_rate),
    shift_flat_rate: Number(shift_flat_rate),
    sales_percent: Number(sales_percent),
    shared_sales_percent: Number(shared_sales_percent),
    planned_personal_sales: Number(planned_personal_sales),
    planned_shared_sales: Number(planned_shared_sales),
    schedule_type,
    created_at: resultRow.created_at,
    updated_at: resultRow.created_at,
  };
}

/**
 * Save or update an actual/factual shift (ФАКТ) in Supabase shifts table
 */
export async function saveActualShiftToSupabase(params: {
  shift_id?: string;
  point_code: string;
  user_id: string;
  username: string;
  date: string;
  start_time: string;
  end_time: string;
  hourly_rate?: number;
  rate_type?: RateType;
  shift_flat_rate?: number;
  sales_percent?: number;
  personal_sales?: number;
  shared_sales_percent?: number;
  shared_sales?: number;
  tips?: number;
  comment?: string;
  is_day_off?: boolean | number;
  currency?: CurrencyCode;
}): Promise<Shift> {
  const {
    shift_id,
    point_code,
    user_id,
    username,
    date,
    start_time,
    end_time,
    hourly_rate = 350,
    rate_type = 'hourly',
    shift_flat_rate = 0,
    sales_percent = 0,
    personal_sales = 0,
    shared_sales_percent = 0,
    shared_sales = 0,
    tips = 0,
    comment = '',
    is_day_off = 0,
    currency = DEFAULT_CURRENCY,
  } = params;

  const effectivePoints = await fetchEffectivePoints();
  const effectivePoint = findEffectivePoint(effectivePoints, point_code);
  const dbPointCode = effectivePoint?.raw_code || point_code;
  const queryCodes = getPointQueryCodes(effectivePoint, point_code);

  if (is_day_off) {
    if (shift_id && isValidUuid(shift_id)) {
      const { error: delByIdErr } = await supabase
        .from('shifts')
        .delete()
        .eq('id', shift_id);
      if (delByIdErr) {
        throw new Error(formatSupabaseWriteError(getTranslations().errors.actionDeleteShift, delByIdErr, undefined, 'shifts'));
      }
    } else {
      // Delete factual shift
      const { error: delFactErr } = await supabase
        .from('shifts')
        .delete()
        .in('point_code', queryCodes)
        .eq('shift_date', date)
        .eq('username', username)
        .not('tips', 'is', null);

      if (delFactErr) {
        throw new Error(formatSupabaseWriteError(getTranslations().errors.actionDeleteShift, delFactErr, undefined, 'shifts'));
      }
    }

    return {
      id: `dayoff-${date}`,
      user_id,
      workplace_id: dbPointCode,
      workplace_code: effectivePoint?.code || point_code,
      workplace_name: effectivePoint?.name || point_code,
      date,
      is_day_off: 1,
      start_time: '12:00',
      end_time: '00:00',
      hours_worked: 0,
      rate_type: 'hourly',
      hourly_rate: Number(hourly_rate),
      shift_flat_rate: 0,
      sales_percent: 0,
      personal_sales: 0,
      shared_sales_percent: 0,
      shared_sales: 0,
      tips: 0,
      total_earned: 0,
      comment: '',
      user_name: username,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
  }

  const hours = calculateHoursWorked(start_time, end_time);
  const formattedStart = formatTimeHHMM(start_time);
  const formattedEnd = formatTimeHHMM(end_time);

  // Check existing actual shift by exact shift_id (when editing/reassigning) or date+username
  let targetExistingId: string | undefined;
  if (shift_id && isValidUuid(shift_id)) {
    const { data: byId } = await supabase
      .from('shifts')
      .select('id')
      .eq('id', shift_id)
      .maybeSingle();
    if (byId?.id) {
      targetExistingId = byId.id;
    }
  }
  if (!targetExistingId) {
    const { data: existing } = await supabase
      .from('shifts')
      .select('id')
      .in('point_code', queryCodes)
      .eq('shift_date', date)
      .eq('username', username)
      .not('tips', 'is', null)
      .maybeSingle();
    targetExistingId = existing?.id;
  }

  let resultRow: any = null;

  if (targetExistingId) {
    const { data: updatedRows, error } = await supabase
      .from('shifts')
      .update({
        point_code: dbPointCode,
        user_id,
        username,
        shift_date: date,
        start_time: formattedStart,
        end_time: formattedEnd,
        hours,
        hourly_rate: Number(hourly_rate),
        tips: Number(tips),
        is_fixed: true,
      })
      .eq('id', targetExistingId)
      .select();

    if (error || !updatedRows || updatedRows.length === 0) {
      throw new Error(
        formatSupabaseWriteError(
          getTranslations().errors.actionSaveShift,
          error,
          updatedRows?.length ?? 0,
          'shifts'
        )
      );
    }
    resultRow = updatedRows[0];
  } else {
    const { data: inserted, error } = await supabase
      .from('shifts')
      .insert({
        point_code: dbPointCode,
        user_id,
        username,
        shift_date: date,
        start_time: formattedStart,
        end_time: formattedEnd,
        hours,
        hourly_rate: Number(hourly_rate),
        tips: Number(tips),
        is_fixed: true,
        on_market: false,
      })
      .select()
      .single();

    if (error || !inserted) {
      throw new Error(formatSupabaseWriteError(getTranslations().errors.actionSaveShift, error, 0, 'shifts'));
    }
    resultRow = inserted;
  }

  const resolvedCurrency = normalizeCurrency(currency);

  const breakdown = calculateShiftBreakdown({
    hoursWorked: hours,
    rateType: rate_type,
    hourlyRate: Number(hourly_rate),
    shiftFlatRate: Number(shift_flat_rate),
    salesPercent: Number(sales_percent),
    personalSales: Number(personal_sales),
    sharedSalesPercent: Number(shared_sales_percent),
    sharedSales: Number(shared_sales),
    tips: Number(tips),
    currency: resolvedCurrency,
  });

  const customMeta = {
    rate_type,
    hourly_rate: Number(hourly_rate),
    shift_flat_rate: Number(shift_flat_rate),
    sales_percent: Number(sales_percent),
    personal_sales: Number(personal_sales),
    shared_sales_percent: Number(shared_sales_percent),
    shared_sales: Number(shared_sales),
    base_earned: breakdown.baseEarned,
    personal_sales_earned: breakdown.personalPercentEarned,
    shared_sales_earned: breakdown.sharedPercentEarned,
    tips: breakdown.tips,
    total_earned: breakdown.totalEarned,
    comment,
  };

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.setItem(`chaspik_shift_meta_${resultRow.id}`, JSON.stringify(customMeta));
      localStorage.setItem(`chaspik_shift_meta_${date}_${user_id}`, JSON.stringify(customMeta));
      localStorage.setItem(`chaspik_shift_meta_${date}_${username}`, JSON.stringify(customMeta));
    }
  } catch (e) {}

  return {
    id: resultRow.id,
    user_id: resultRow.user_id || username,
    workplace_id: resultRow.point_code,
    currency: resolvedCurrency,
    date: resultRow.shift_date,
    is_day_off: 0,
    start_time: formatTimeHHMM(resultRow.start_time),
    end_time: formatTimeHHMM(resultRow.end_time),
    hours_worked: Number(resultRow.hours),
    rate_type: normalizeRateType(rate_type),
    hourly_rate: Number(hourly_rate),
    shift_flat_rate: Number(shift_flat_rate),
    sales_percent: Number(sales_percent),
    personal_sales: Number(personal_sales),
    shared_sales_percent: Number(shared_sales_percent),
    shared_sales: Number(shared_sales),
    base_earned: breakdown.baseEarned,
    personal_sales_earned: breakdown.personalPercentEarned,
    shared_sales_earned: breakdown.sharedPercentEarned,
    tips: breakdown.tips,
    total_earned: breakdown.totalEarned,
    comment,
    user_name: resultRow.username,
    created_at: resultRow.created_at,
    updated_at: resultRow.created_at,
  };
}

/**
 * Delete a shift from Supabase shifts table
 */
export async function deleteShiftInSupabase(shiftId: string): Promise<void> {
  if (!shiftId || shiftId.startsWith('draft-') || shiftId.startsWith('dayoff-') || !isValidUuid(shiftId)) {
    return;
  }

  const { data: existing, error: checkErr } = await supabase
    .from('shifts')
    .select('id')
    .eq('id', shiftId)
    .maybeSingle();

  if (checkErr) {
    throw new Error(formatSupabaseWriteError(getTranslations().errors.dbReadError, checkErr, undefined, 'shifts'));
  }

  // Row was already removed from Supabase (safe for draft retries)
  if (!existing) {
    return;
  }

  const { data: deletedRows, error } = await supabase
    .from('shifts')
    .delete()
    .eq('id', shiftId)
    .select();

  if (error || !deletedRows || deletedRows.length === 0) {
    throw new Error(
      formatSupabaseWriteError(
        getTranslations().errors.actionDeleteShift,
        error,
        deletedRows?.length ?? 0,
        'shifts'
      )
    );
  }
}

/**
 * Handle Shift Swap Exchange ("Биржа подмен")
 */
export async function swapShiftInSupabase(
  shiftId: string,
  action: 'request' | 'cancel' | 'take',
  currentUser: { id: string; username: string }
): Promise<void> {
  const tErr = getTranslations().errors;
  const { data: shift, error: fetchErr } = await supabase
    .from('shifts')
    .select('*')
    .eq('id', shiftId)
    .maybeSingle();

  if (fetchErr) {
    throw new Error(formatSupabaseWriteError(tErr.dbReadError, fetchErr, undefined, 'shifts'));
  }

  if (!shift) {
    throw new Error(tErr.shiftNotFound);
  }

  if (action === 'request') {
    const { data: updatedRows, error: updErr } = await supabase
      .from('shifts')
      .update({ on_market: true })
      .eq('id', shiftId)
      .select();

    if (updErr || !updatedRows || updatedRows.length === 0) {
      throw new Error(
        formatSupabaseWriteError(
          tErr.actionSwapPut,
          updErr,
          updatedRows?.length ?? 0,
          'shifts'
        )
      );
    }
  } else if (action === 'cancel') {
    const { data: updatedRows, error: updErr } = await supabase
      .from('shifts')
      .update({ on_market: false })
      .eq('id', shiftId)
      .select();

    if (updErr || !updatedRows || updatedRows.length === 0) {
      throw new Error(
        formatSupabaseWriteError(
          tErr.actionSwapCancel,
          updErr,
          updatedRows?.length ?? 0,
          'shifts'
        )
      );
    }
  } else if (action === 'take') {
    if (shift.user_id === currentUser.id || shift.username === currentUser.username) {
      throw new Error(tErr.cannotTakeOwnShift);
    }

    const { data: updatedRows, error: updErr } = await supabase
      .from('shifts')
      .update({
        user_id: currentUser.id,
        username: currentUser.username,
        on_market: false,
      })
      .eq('id', shiftId)
      .select();

    if (updErr || !updatedRows || updatedRows.length === 0) {
      throw new Error(
        formatSupabaseWriteError(
          tErr.actionSwapTake,
          updErr,
          updatedRows?.length ?? 0,
          'shifts'
        )
      );
    }
  }
}

/**
 * Generate cyclic pattern shifts (2/2, 3/3, 5/2) directly in Supabase shifts table
 */
export async function generatePatternShiftsInSupabase(params: {
  point_code: string;
  target_user: User;
  pattern: FixedPattern;
  start_date: string;
  day_in_cycle?: number;
  target_month?: string;
  start_time?: string;
  end_time?: string;
}): Promise<number> {
  const {
    point_code,
    target_user,
    pattern = '2/2',
    start_date,
    day_in_cycle = 1,
    target_month,
    start_time = '12:00',
    end_time = '00:00',
  } = params;

  const effectivePoints = await fetchEffectivePoints();
  const effectivePoint = findEffectivePoint(effectivePoints, point_code);
  const dbPointCode = effectivePoint?.raw_code || point_code;
  const queryCodes = getPointQueryCodes(effectivePoint, point_code);

  const [sY, sM, sD] = start_date.split('-').map(Number);
  const startDateObj = new Date(sY, sM - 1, sD, 12, 0, 0);

  let fillYear = sY;
  let fillMonth = sM - 1;
  if (target_month) {
    const [tY, tM] = target_month.split('-').map(Number);
    fillYear = tY;
    fillMonth = tM - 1;
  }

  const lastDayOfFillMonth = new Date(fillYear, fillMonth + 1, 0, 12, 0, 0);
  const hours = calculateHoursWorked(start_time, end_time);

  let workDaysCount = 2;
  let offDaysCount = 2;
  if (pattern === '3/3') {
    workDaysCount = 3;
    offDaysCount = 3;
  } else if (pattern === '5/2') {
    workDaysCount = 5;
    offDaysCount = 2;
  }

  const cycleLength = workDaysCount + offDaysCount;
  const cycleOffset = (Number(day_in_cycle) || 1) - 1;

  const shiftsToInsert: any[] = [];
  const datesToDelete: string[] = [];

  const current = new Date(startDateObj);
  while (current <= lastDayOfFillMonth) {
    const curY = current.getFullYear();
    const curM = String(current.getMonth() + 1).padStart(2, '0');
    const curD = String(current.getDate()).padStart(2, '0');
    const dateStr = `${curY}-${curM}-${curD}`;

    let isWork = false;
    if (pattern === '5/2') {
      const dayOfWeek = current.getDay();
      isWork = dayOfWeek !== 0 && dayOfWeek !== 6;
    } else {
      const diffMs = current.getTime() - startDateObj.getTime();
      const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));
      const cyclePos = (diffDays + cycleOffset) % cycleLength;
      const normalizedCyclePos = (cyclePos + cycleLength) % cycleLength;
      isWork = normalizedCyclePos < workDaysCount;
    }

    if (isWork) {
      shiftsToInsert.push({
        point_code: dbPointCode,
        user_id: target_user.id,
        username: target_user.username,
        shift_date: dateStr,
        start_time: formatTimeHHMM(start_time),
        end_time: formatTimeHHMM(end_time),
        hours,
        hourly_rate: target_user.hourly_rate || 350,
        tips: null, // Pure planned shift (ПЛАН)
        is_fixed: true,
        on_market: false,
      });
    } else {
      datesToDelete.push(dateStr);
    }

    current.setDate(current.getDate() + 1);
  }

  // Delete off-days for this user's PLANNED schedule in date range
  if (datesToDelete.length > 0) {
    const { error: delOffErr } = await supabase
      .from('shifts')
      .delete()
      .in('point_code', queryCodes)
      .eq('username', target_user.username)
      .is('tips', null)
      .in('shift_date', datesToDelete);

    if (delOffErr) {
      throw new Error(formatSupabaseWriteError(getTranslations().errors.actionSaveShift, delOffErr, undefined, 'shifts'));
    }
  }

  // Insert/upsert generated work shifts into PLANNED schedule
  for (const s of shiftsToInsert) {
    // Delete existing PLANNED shift on that date to prevent duplicates
    const { error: delExistingErr } = await supabase
      .from('shifts')
      .delete()
      .in('point_code', queryCodes)
      .eq('username', target_user.username)
      .eq('shift_date', s.shift_date)
      .is('tips', null);

    if (delExistingErr) {
      throw new Error(formatSupabaseWriteError(getTranslations().errors.actionSaveShift, delExistingErr, undefined, 'shifts'));
    }

    const { error: insErr } = await supabase.from('shifts').insert(s);
    if (insErr) {
      throw new Error(formatSupabaseWriteError(getTranslations().errors.actionSaveShift, insErr, undefined, 'shifts'));
    }
  }

  return shiftsToInsert.length;
}

/**
 * Reset / clear planned shifts for month in Supabase
 */
export async function resetPlannedShiftsInSupabase(params: {
  point_code: string;
  month: string;
  target_user_id?: string;
  target_username?: string;
}): Promise<void> {
  const { point_code, month, target_user_id, target_username } = params;

  const effectivePoints = await fetchEffectivePoints();
  const effectivePoint = findEffectivePoint(effectivePoints, point_code);
  const queryCodes = getPointQueryCodes(effectivePoint, point_code);

  const [yearStr, monthStr] = month.split('-');
  const year = parseInt(yearStr, 10);
  const monthNum = parseInt(monthStr, 10);
  const lastDay = new Date(year, monthNum, 0).getDate();
  const endDate = `${month}-${String(lastDay).padStart(2, '0')}`;

  const { data: existingShifts, error: fetchErr } = await supabase
    .from('shifts')
    .select('id, user_id, username')
    .in('point_code', queryCodes)
    .is('tips', null)
    .gte('shift_date', `${month}-01`)
    .lte('shift_date', endDate);

  if (fetchErr) {
    throw new Error(formatSupabaseWriteError(getTranslations().errors.dbReadError, fetchErr, undefined, 'shifts'));
  }

  const matchingIds = (existingShifts || [])
    .filter((s) => {
      if (!target_user_id && !target_username) return true;
      return (
        (target_user_id && (s.user_id === target_user_id || s.username === target_user_id)) ||
        (target_username && (s.username === target_username || s.user_id === target_username))
      );
    })
    .map((s) => s.id);

  if (matchingIds.length === 0) {
    return;
  }

  const { data: deletedRows, error: delErr } = await supabase
    .from('shifts')
    .delete()
    .in('id', matchingIds)
    .select();

  if (delErr || !deletedRows || deletedRows.length === 0) {
    throw new Error(
      formatSupabaseWriteError(
        getTranslations().errors.actionResetSchedule,
        delErr,
        deletedRows?.length ?? 0,
        'shifts'
      )
    );
  }
}

/**
 * Superadmin service: Load all points from Supabase along with statistics and PIN
 */
export async function fetchAllPointsForSuperadmin(): Promise<Array<{
  id: string;
  raw_code: string;
  code: string;
  name: string;
  pin: string;
  created_at: string;
  users_count: number;
  shifts_count: number;
}>> {
  const [{ data: points, error: pointsErr }, { data: allUsers }, { data: shifts }] = await Promise.all([
    supabase.from('points').select('*').order('created_at', { ascending: false }),
    supabase.from('users').select('*').order('created_at', { ascending: true }),
    supabase.from('shifts').select('id, point_code, hours'),
  ]);

  if (pointsErr) {
    console.error('Error fetching points for superadmin:', pointsErr);
    throw new Error(getTranslations().errors.dbReadError);
  }

  const effectivePoints = resolveEffectivePoints(points || [], allUsers || []);
  const effectiveUsers = resolveEffectiveUsers(allUsers || []).filter(
    (u) => !isSuperadminAccountRow(u)
  );

  const usersCountMap = new Map<string, number>();
  effectiveUsers.forEach((u) => {
    if (u.point_code) {
      const ep = findEffectivePoint(effectivePoints, u.point_code);
      const key = ep?.id || u.point_code;
      usersCountMap.set(key, (usersCountMap.get(key) || 0) + 1);
    }
  });

  const shiftsCountMap = new Map<string, number>();
  (shifts || []).forEach((s) => {
    if (s.point_code && Number(s.hours ?? 1) > 0) {
      const ep = findEffectivePoint(effectivePoints, s.point_code);
      const key = ep?.id || s.point_code;
      shiftsCountMap.set(key, (shiftsCountMap.get(key) || 0) + 1);
    }
  });

  return effectivePoints.map((p) => ({
    id: p.id,
    raw_code: p.raw_code,
    code: p.code,
    name: p.name,
    pin: p.pin,
    created_at: p.created_at,
    users_count: usersCountMap.get(p.id) || 0,
    shifts_count: shiftsCountMap.get(p.id) || 0,
  }));
}

/**
 * Superadmin service: Update point name, unique code, and 4-digit PIN
 * Preserves point.id and all linked employees/shifts cleanly
 */
export async function updatePointBySuperadmin(params: {
  pointId: string;
  name: string;
  code: string;
  pin: string;
}): Promise<EffectivePoint> {
  const cleanName = String(params.name || '').trim();
  const cleanCode = String(params.code || '').trim().toUpperCase();
  const cleanPin = String(params.pin || '').trim();
  const tErr = getTranslations().errors;

  if (!cleanName) {
    throw new Error(tErr.enterPointName);
  }
  if (!cleanCode || !/^[A-Z0-9_-]{2,20}$/.test(cleanCode)) {
    throw new Error(tErr.invalidPointCodeFormat);
  }
  if (!/^\d{4}$/.test(cleanPin)) {
    throw new Error(tErr.invalidPinFormat);
  }

  const effectivePoints = await fetchEffectivePoints();
  const targetPoint = effectivePoints.find((p) => p.id === params.pointId);
  if (!targetPoint) {
    throw new Error(tErr.pointNotFoundInDb);
  }

  // Uniqueness validation across all points
  const duplicate = effectivePoints.find(
    (p) =>
      p.id !== params.pointId &&
      (p.code.toUpperCase() === cleanCode || p.raw_code.toUpperCase() === cleanCode)
  );
  if (duplicate) {
    throw new Error(`${tErr.duplicatePointCode} ${cleanCode} (${duplicate.name})`);
  }

  // 1. Direct UPDATE on real `points` table (name, code, pin)
  const { data: updatedPointRows, error: updErr } = await supabase
    .from('points')
    .update({ name: cleanName, code: cleanCode, pin: cleanPin })
    .eq('id', params.pointId)
    .select();

  if (updErr) {
    throw new Error(formatSupabaseWriteError(tErr.actionSavePoint, updErr, 0, 'points'));
  }

  if (!updatedPointRows || updatedPointRows.length === 0) {
    throw new Error(formatSupabaseWriteError(tErr.actionSavePoint, null, 0, 'points'));
  }

  const savedPoint = updatedPointRows[0];
  const savedCode = String(savedPoint.code || cleanCode).trim().toUpperCase();

  // 2. Sync point_pin metadata on real users of this point so join-by-PIN works seamlessly everywhere
  const queryCodes = Array.from(new Set([savedCode, targetPoint.raw_code, cleanCode].filter(Boolean)));
  const { data: pointUsers, error: fetchPointUsersErr } = await supabase
    .from('users')
    .select('*')
    .in('point_code', queryCodes);

  if (fetchPointUsersErr) {
    throw new Error(
      formatSupabaseWriteError(tErr.actionSavePoint, fetchPointUsersErr, undefined, 'users')
    );
  }

  const realUsers = (pointUsers || []).filter((u) => !isSystemMetaRow(u) && !isSuperadminAccountRow(u));
  for (const u of realUsers) {
    const meta = parseUserMetadata(u);
    const { data: uRows, error: uErr } = await supabase
      .from('users')
      .update({ position: JSON.stringify({ ...meta, point_pin: cleanPin }) })
      .eq('id', u.id)
      .select();

    if (uErr || !uRows || uRows.length === 0) {
      throw new Error(
        formatSupabaseWriteError(
          tErr.actionSavePoint,
          uErr,
          uRows?.length ?? 0,
          'users'
        )
      );
    }
  }

  // 3. Best-effort cleanup of any legacy synthetic __ptmeta_* rows so DB stays clean
  try {
    await supabase
      .from('users')
      .delete()
      .in('point_code', queryCodes)
      .like('username', '__ptmeta_%');
  } catch {
    // Non-blocking cleanup
  }

  clearLegacyUserLocalCaches();

  return {
    id: savedPoint.id,
    raw_code: savedPoint.code,
    code: savedCode,
    name: String(savedPoint.name || cleanName).trim(),
    pin: String(savedPoint.pin || cleanPin).trim(),
    created_at: savedPoint.created_at,
  };
}

/**
 * Superadmin service: Permanently delete a point along with its shifts and non-superadmin users
 */
export async function deletePointBySuperadmin(
  pointId: string
): Promise<{ id: string; code: string; name: string }> {
  const tErr = getTranslations().errors;
  const effectivePoints = await fetchEffectivePoints();
  const targetPoint = findEffectivePoint(effectivePoints, pointId);

  if (!targetPoint) {
    throw new Error(tErr.pointNotFoundInDb);
  }

  const queryCodes = getPointQueryCodes(targetPoint);

  // 1. Collect all non-superadmin user rows associated with this point
  let nonSuperadminUserIds: string[] = [];
  if (queryCodes.length > 0) {
    const { data: pointUsers, error: fetchUsersErr } = await supabase
      .from('users')
      .select('id, username, role')
      .in('point_code', queryCodes);

    if (fetchUsersErr) {
      throw new Error(
        formatSupabaseWriteError(tErr.actionDeletePoint, fetchUsersErr, undefined, 'users')
      );
    }

    nonSuperadminUserIds = (pointUsers || [])
      .filter((u) => !isSuperadminAccountRow(u))
      .map((u) => u.id)
      .filter(Boolean);
  }

  // 2. Delete shifts linked by point_code
  if (queryCodes.length > 0) {
    const { error: delShiftsByPointErr } = await supabase
      .from('shifts')
      .delete()
      .in('point_code', queryCodes);

    if (delShiftsByPointErr) {
      throw new Error(
        formatSupabaseWriteError(tErr.actionDeletePoint, delShiftsByPointErr, undefined, 'shifts')
      );
    }
  }

  // 3. Also delete shifts linked via user_id FK for those employees (handles case/legacy mismatches)
  if (nonSuperadminUserIds.length > 0) {
    const { error: delShiftsByUserErr } = await supabase
      .from('shifts')
      .delete()
      .in('user_id', nonSuperadminUserIds);

    if (delShiftsByUserErr) {
      throw new Error(
        formatSupabaseWriteError(tErr.actionDeletePoint, delShiftsByUserErr, undefined, 'shifts')
      );
    }

    // 4. Delete non-superadmin users of this point
    const { error: delUsersErr } = await supabase
      .from('users')
      .delete()
      .in('id', nonSuperadminUserIds);

    if (delUsersErr) {
      throw new Error(
        formatSupabaseWriteError(tErr.actionDeletePoint, delUsersErr, undefined, 'users')
      );
    }
  }

  // 5. Best-effort cleanup of any residual __ptmeta_* rows
  if (queryCodes.length > 0) {
    try {
      await supabase
        .from('users')
        .delete()
        .in('point_code', queryCodes)
        .like('username', '__ptmeta_%');
    } catch {
      // Non-blocking cleanup
    }
  }

  // 6. Delete the point row itself
  const { data: deletedPoints, error: delPointErr } = await supabase
    .from('points')
    .delete()
    .eq('id', targetPoint.id)
    .select();

  if (delPointErr || !deletedPoints || deletedPoints.length === 0) {
    throw new Error(
      formatSupabaseWriteError(
        tErr.actionDeletePoint,
        delPointErr,
        deletedPoints?.length ?? 0,
        'points'
      )
    );
  }

  clearLegacyUserLocalCaches();

  return {
    id: targetPoint.id,
    code: targetPoint.code,
    name: targetPoint.name,
  };
}

/**
 * Superadmin service: Fetch all employees/users across all points or filtered by point ID/code
 */
export async function fetchAllUsersForSuperadmin(pointFilterIdOrCode?: string): Promise<User[]> {
  const [{ data: points, error: pointsErr }, { data: allUsers, error: usersErr }] = await Promise.all([
    supabase.from('points').select('*').order('created_at', { ascending: false }),
    supabase.from('users').select('*').order('created_at', { ascending: true }),
  ]);

  if (pointsErr || usersErr) {
    throw new Error(getTranslations().errors.dbReadError);
  }

  const effectivePoints = resolveEffectivePoints(points || [], allUsers || []);
  const effectiveUsers = resolveEffectiveUsers(allUsers || []).filter(
    (u) => !isSuperadminAccountRow(u)
  );

  const filterPoint =
    pointFilterIdOrCode && pointFilterIdOrCode !== 'ALL'
      ? findEffectivePoint(effectivePoints, pointFilterIdOrCode)
      : undefined;

  const filterCodes = filterPoint ? getPointQueryCodes(filterPoint) : null;

  return effectiveUsers
    .filter((u) => {
      if (!filterCodes) return true;
      return Boolean(u.point_code && filterCodes.includes(String(u.point_code)));
    })
    .map((u) => {
      const point = findEffectivePoint(effectivePoints, u.point_code);
      return mapSupabaseUser(u, point);
    });
}

/**
 * Superadmin service: Update user display name, unique login, optional password, role & rate settings
 */
export async function updateUserBySuperadmin(params: {
  userId: string;
  name: string;
  username: string;
  newPassword?: string;
  role_title: string;
  currency?: CurrencyCode;
  default_rate_type?: RateType;
  hourly_rate: number;
  shift_flat_rate?: number;
  sales_percent?: number;
  shared_sales_percent?: number;
}): Promise<User> {
  const t = getTranslations();
  const tErr = t.errors;
  const cleanName = String(params.name || '').trim();
  const cleanUsername = String(params.username || '').trim();
  const cleanRoleTitle = String(params.role_title || '').trim() || t.common.employee;
  const cleanNewPassword = String(params.newPassword || '').trim();

  if (!cleanName) {
    throw new Error(tErr.enterEmployeeName);
  }
  if (!cleanUsername || !/^[a-zA-Z0-9_@.-]{2,40}$/.test(cleanUsername)) {
    throw new Error(tErr.invalidUsernameFormat);
  }
  if (cleanUsername.toLowerCase() === 'admin') {
    throw new Error(tErr.adminReserved);
  }

  let newPasswordHash: string | undefined;
  if (cleanNewPassword) {
    const passCheck = validatePasswordStrength(cleanNewPassword);
    if (!passCheck.isValid) {
      throw new Error(passCheck.message);
    }
    newPasswordHash = hashPassword(cleanNewPassword);
  }

  const [{ data: points }, { data: allUsers, error: usersErr }] = await Promise.all([
    supabase.from('points').select('*'),
    supabase.from('users').select('*').order('created_at', { ascending: true }),
  ]);

  if (usersErr || !allUsers) {
    throw new Error(tErr.dbReadError);
  }

  const effectivePoints = resolveEffectivePoints(points || [], allUsers);
  const effectiveUsers = resolveEffectiveUsers(allUsers);
  const targetUser = effectiveUsers.find((u) => u.id === params.userId);

  if (!targetUser || isSuperadminAccountRow(targetUser)) {
    throw new Error(tErr.userNotFound);
  }

  // Uniqueness check on username across all real users
  const duplicate = effectiveUsers.find((u) => {
    if (u.id === targetUser.id) return false;
    const um = parseUserMetadata(u);
    return (
      (u.username && u.username.toLowerCase() === cleanUsername.toLowerCase()) ||
      (um.login_alias && um.login_alias.toLowerCase() === cleanUsername.toLowerCase())
    );
  });
  if (duplicate) {
    throw new Error(`${tErr.duplicateLoginOtherUser} ${cleanUsername}`);
  }

  const existingMeta = parseUserMetadata(targetUser);
  const normalizedRateType = normalizeRateType(params.default_rate_type || existingMeta.default_rate_type);
  const nextHourlyRate = Number.isFinite(Number(params.hourly_rate)) ? Number(params.hourly_rate) : existingMeta.hourly_rate;
  const nextFlatRate =
    params.shift_flat_rate !== undefined && Number.isFinite(Number(params.shift_flat_rate))
      ? Number(params.shift_flat_rate)
      : existingMeta.shift_flat_rate;
  const nextSalesPercent =
    params.sales_percent !== undefined && Number.isFinite(Number(params.sales_percent))
      ? Number(params.sales_percent)
      : existingMeta.sales_percent;
  const nextSharedPercent =
    params.shared_sales_percent !== undefined && Number.isFinite(Number(params.shared_sales_percent))
      ? Number(params.shared_sales_percent)
      : existingMeta.shared_sales_percent || 0;
  const nowIso = new Date().toISOString();

  const nextCurrency = params.currency
    ? normalizeCurrency(params.currency)
    : normalizeCurrency(existingMeta.currency);

  const updatedMeta: any = {
    ...existingMeta,
    name: cleanName,
    role_title: cleanRoleTitle,
    currency: nextCurrency,
    default_rate_type: normalizedRateType,
    payment_type: normalizedRateType,
    hourly_rate: nextHourlyRate,
    shift_flat_rate: nextFlatRate,
    fixed_rate: nextFlatRate,
    sales_percent: nextSalesPercent,
    shared_sales_percent: nextSharedPercent,
    ...(existingMeta.login_alias ? { login_alias: cleanUsername } : {}),
    updated_at: nowIso,
  };

  const updatePayload: any = {
    username: cleanUsername,
    position: JSON.stringify(updatedMeta),
  };
  if (newPasswordHash) {
    updatePayload.password_hash = newPasswordHash;
  }

  const { data: updatedRows, error: updErr } = await supabase
    .from('users')
    .update(updatePayload)
    .eq('id', targetUser.id)
    .select();

  if (updErr) {
    if (isDuplicateUsernameError(updErr)) {
      throw new Error(`${tErr.duplicateLoginOtherUser} ${cleanUsername}`);
    }
    throw new Error(formatSupabaseWriteError(tErr.actionSaveUser, updErr, 0, 'users'));
  }

  if (!updatedRows || updatedRows.length === 0) {
    throw new Error(formatSupabaseWriteError(tErr.actionSaveUser, null, 0, 'users'));
  }

  const updatedRow = updatedRows[0];

  // Sync username on existing shifts for this user so shift ownership & search remain consistent
  if (cleanUsername !== targetUser.username) {
    const { error: shiftUpdErr } = await supabase
      .from('shifts')
      .update({ username: cleanUsername })
      .eq('user_id', targetUser.id);

    if (shiftUpdErr) {
      throw new Error(
        formatSupabaseWriteError(
          tErr.actionSaveUser,
          shiftUpdErr,
          undefined,
          'shifts'
        )
      );
    }
  }

  // Best-effort cleanup of any legacy __usrmeta_* rows for this user
  try {
    await supabase
      .from('users')
      .delete()
      .like('username', `__usrmeta_${String(targetUser.id).slice(0, 8)}_%`);
  } catch {
    // Non-blocking cleanup
  }

  clearLegacyUserLocalCaches(targetUser.id);

  const point = findEffectivePoint(effectivePoints, updatedRow.point_code);
  return mapSupabaseUser(updatedRow, point);
}

/**
 * Superadmin service: Fetch all employees' shifts (actual & planned) across all points or filtered by point
 */
export async function fetchAllShiftsForSuperadmin(params: {
  month?: string;
  pointFilterIdOrCode?: string;
}): Promise<SuperadminShiftEntry[]> {
  const { month, pointFilterIdOrCode } = params;

  const [{ data: points, error: pointsErr }, { data: allUsers, error: usersErr }] = await Promise.all([
    supabase.from('points').select('*').order('created_at', { ascending: false }),
    supabase.from('users').select('*').order('created_at', { ascending: true }),
  ]);

  if (pointsErr || usersErr) {
    throw new Error(getTranslations().errors.dbReadError);
  }

  const effectivePoints = resolveEffectivePoints(points || [], allUsers || []);
  const effectiveUsers = resolveEffectiveUsers(allUsers || []).filter(
    (u) => !isSuperadminAccountRow(u)
  );

  const filterPoint =
    pointFilterIdOrCode && pointFilterIdOrCode !== 'ALL'
      ? findEffectivePoint(effectivePoints, pointFilterIdOrCode)
      : undefined;
  const filterCodes = filterPoint ? getPointQueryCodes(filterPoint) : null;

  let shiftsQuery = supabase.from('shifts').select('*');
  if (filterCodes && filterCodes.length > 0) {
    shiftsQuery = shiftsQuery.in('point_code', filterCodes);
  }
  if (month && /^\d{4}-\d{2}$/.test(month)) {
    const [y, m] = month.split('-').map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    shiftsQuery = shiftsQuery
      .gte('shift_date', `${month}-01`)
      .lte('shift_date', `${month}-${String(lastDay).padStart(2, '0')}`);
  }

  const { data: rawShifts, error: shiftsErr } = await shiftsQuery
    .order('shift_date', { ascending: false })
    .order('created_at', { ascending: false });

  if (shiftsErr || !rawShifts) {
    throw new Error(getTranslations().errors.dbReadError);
  }

  // Index users by id, username, and previous_usernames
  const userByIdMap = new Map<string, any>();
  const userByUsernameMap = new Map<string, any>();
  effectiveUsers.forEach((u) => {
    userByIdMap.set(u.id, u);
    if (u.username) {
      userByUsernameMap.set(String(u.username).toLowerCase(), u);
    }
    if (Array.isArray(u._previous_usernames)) {
      u._previous_usernames.forEach((prev: string) => {
        userByUsernameMap.set(String(prev).toLowerCase(), u);
      });
    }
  });

  const tCommon = getTranslations().common;

  return rawShifts
    .filter((row) => Number(row.hours ?? 1) > 0)
    .map((row) => {
      const point = findEffectivePoint(effectivePoints, row.point_code);
      const pointId = point?.id || row.point_code;
      const pointCode = point?.code || row.point_code;
      const pointName = point?.name || pointCode;

      const userRow =
        (row.user_id && userByIdMap.get(row.user_id)) ||
        (row.username && userByUsernameMap.get(String(row.username).toLowerCase())) ||
        undefined;
      const userMeta = userRow ? parseUserMetadata(userRow) : undefined;
      const employeeName = userMeta?.name || row.username || tCommon.employee;
      const username = userRow?.username || row.username || '';
      const roleTitle = userMeta?.role_title || tCommon.employee;
      const currency = normalizeCurrency(userMeta?.currency);

      const startTime = formatTimeHHMM(row.start_time);
      const endTime = formatTimeHHMM(row.end_time);
      const hours =
        row.hours !== null && row.hours !== undefined
          ? Number(row.hours)
          : calculateHoursWorked(startTime, endTime);
      const hourlyRate = Number(row.hourly_rate || userMeta?.hourly_rate || 350);
      const isActual = row.tips !== null && row.tips !== undefined;

      if (isActual) {
        const tips = Number(row.tips || 0);
        let savedShiftMeta: any = null;
        try {
          if (typeof window !== 'undefined' && window.localStorage) {
            const cached =
              localStorage.getItem(`chaspik_shift_meta_${row.id}`) ||
              localStorage.getItem(`chaspik_shift_meta_${row.shift_date}_${row.user_id}`) ||
              localStorage.getItem(`chaspik_shift_meta_${row.shift_date}_${row.username}`);
            if (cached) savedShiftMeta = JSON.parse(cached);
          }
        } catch {}

        const rateType = normalizeRateType(savedShiftMeta?.rate_type || userMeta?.default_rate_type);
        const shiftFlatRate = savedShiftMeta?.shift_flat_rate ?? userMeta?.shift_flat_rate ?? 0;
        const salesPercent = savedShiftMeta?.sales_percent ?? userMeta?.sales_percent ?? 0;
        const sharedSalesPercent = savedShiftMeta?.shared_sales_percent ?? userMeta?.shared_sales_percent ?? 0;
        const personalSales = savedShiftMeta?.personal_sales ?? 0;
        const sharedSales = savedShiftMeta?.shared_sales ?? 0;

        const breakdown = calculateShiftBreakdown({
          hoursWorked: hours,
          rateType,
          hourlyRate,
          shiftFlatRate,
          salesPercent,
          personalSales,
          sharedSalesPercent,
          sharedSales,
          tips,
          currency,
        });

        const actualShift: Shift = {
          id: row.id,
          user_id: userRow?.id || row.user_id || username,
          workplace_id: pointId,
          workplace_code: pointCode,
          workplace_name: pointName,
          currency,
          date: row.shift_date,
          is_day_off: 0,
          start_time: startTime,
          end_time: endTime,
          hours_worked: hours,
          rate_type: rateType,
          hourly_rate: hourlyRate,
          shift_flat_rate: shiftFlatRate,
          sales_percent: salesPercent,
          personal_sales: personalSales,
          shared_sales_percent: sharedSalesPercent,
          shared_sales: sharedSales,
          base_earned: breakdown.baseEarned,
          personal_sales_earned: breakdown.personalPercentEarned,
          shared_sales_earned: breakdown.sharedPercentEarned,
          tips,
          total_earned: breakdown.totalEarned,
          comment: savedShiftMeta?.comment || '',
          user_name: employeeName,
          role_title: roleTitle,
          created_at: row.created_at,
          updated_at: row.created_at,
        };

        return {
          id: row.id,
          kind: 'actual' as const,
          point_id: pointId,
          point_code: pointCode,
          point_name: pointName,
          user_id: actualShift.user_id,
          username,
          employee_name: employeeName,
          role_title: roleTitle,
          date: row.shift_date,
          start_time: startTime,
          end_time: endTime,
          hours_worked: hours,
          earned: breakdown.totalEarned,
          tips,
          currency,
          on_market: Boolean(row.on_market),
          is_fixed: Boolean(row.is_fixed),
          actualShift,
        };
      }

      const rateType = normalizeRateType(userMeta?.default_rate_type);
      const shiftFlatRate = userMeta?.shift_flat_rate ?? 0;
      const salesPercent = userMeta?.sales_percent ?? 0;
      const sharedSalesPercent = userMeta?.shared_sales_percent ?? 0;

      const plannedEarned = calculatePlannedEarned({
        hoursWorked: hours,
        rateType,
        hourlyRate,
        shiftFlatRate,
        salesPercent,
        plannedSales: 0,
        sharedSalesPercent,
        plannedSharedSales: 0,
      });

      const plannedShift: PlannedShift = {
        id: row.id,
        user_id: userRow?.id || row.user_id || username,
        workplace_id: pointId,
        workplace_code: pointCode,
        workplace_name: pointName,
        currency,
        date: row.shift_date,
        is_day_off: 0,
        start_time: startTime,
        end_time: endTime,
        hours_worked: hours,
        planned_earned: plannedEarned,
        swap_status: row.on_market ? 'seeking_swap' : 'none',
        swap_note: row.on_market ? getTranslations().calendar.seekingSwapShort : undefined,
        comment: '',
        user_name: employeeName,
        role_title: roleTitle,
        default_rate_type: rateType,
        rate_type: rateType,
        hourly_rate: hourlyRate,
        shift_flat_rate: shiftFlatRate,
        sales_percent: salesPercent,
        shared_sales_percent: sharedSalesPercent,
        schedule_type: row.is_fixed ? 'fixed' : 'weekly',
        created_at: row.created_at,
        updated_at: row.created_at,
      };

      return {
        id: row.id,
        kind: 'planned' as const,
        point_id: pointId,
        point_code: pointCode,
        point_name: pointName,
        user_id: plannedShift.user_id,
        username,
        employee_name: employeeName,
        role_title: roleTitle,
        date: row.shift_date,
        start_time: startTime,
        end_time: endTime,
        hours_worked: hours,
        earned: plannedEarned,
        tips: 0,
        currency,
        on_market: Boolean(row.on_market),
        is_fixed: Boolean(row.is_fixed),
        plannedShift,
      };
    });
}

