export type CurrencyCode =
  | 'RUB'
  | 'USD'
  | 'VND'
  | 'AMD'
  | 'THB'
  | 'RSD'
  | 'ARS'
  | 'GEL'
  | 'BYN'
  | 'KZT';

export type Language = 'ru' | 'en';

export type RateType = 'hourly' | 'percent' | 'fixed_shift' | 'combined';

export type ScheduleMode = 'weekly' | 'fixed';

export type FixedPattern = '2/2' | '3/3' | '5/2';

export interface User {
  id: string;
  tg_id: string;
  telegram_id?: string;
  tg_username?: string;
  tg_name?: string;
  login_alias?: string;
  profile_group_id?: string;
  username?: string;
  workplace_id?: string;
  name: string;
  role_title: string;
  role?: string;
  currency?: CurrencyCode;
  language?: Language;
  default_rate_type: RateType;
  payment_type?: RateType;
  hourly_rate: number;
  shift_flat_rate: number;
  fixed_rate?: number;
  sales_percent: number;
  shared_sales_percent?: number; // % от общих показателей точки/заведения
  workplace_name?: string;
  workplace_code?: string;
  raw_point_code?: string;
  previous_usernames?: string[];
  schedule_mode?: ScheduleMode;
  fixed_pattern?: FixedPattern;
  created_at: string;
  is_superadmin?: boolean;
}

export interface PointOverview {
  id: string;
  raw_code?: string;
  code: string;
  name: string;
  pin?: string;
  created_at: string;
  users_count: number;
  shifts_count: number;
}

export interface LinkedPointAccount {
  user: User;
  workplace: {
    id: string;
    code: string;
    name: string;
  };
}

export interface Workplace {
  id: string;
  code: string;
  name: string;
  pin_code: string;
  schedule_mode: ScheduleMode;
  fixed_pattern: FixedPattern;
  created_at: string;
}

/**
 * Actual/Factual Shift (ФАКТ)
 * Used strictly for personal timesheet, money control, and actual salary calculation.
 */
export interface Shift {
  id: string;
  user_id: string;
  workplace_id: string;
  workplace_code?: string;
  workplace_name?: string;
  currency?: CurrencyCode;
  date: string; // YYYY-MM-DD
  is_day_off: number; // 0 or 1
  start_time: string; // "12:00"
  end_time: string; // "00:00"
  hours_worked: number;
  rate_type: RateType;
  hourly_rate: number;
  shift_flat_rate: number;
  sales_percent: number; // Личный %
  personal_sales: number; // Личная выручка
  shared_sales_percent?: number; // % от общей кассы заведения
  shared_sales?: number; // Общая выручка точки/заведения за смену
  base_earned?: number; // Часы или оклад
  personal_sales_earned?: number; // Личный процент в деньгах
  shared_sales_earned?: number; // Процент от общей кассы в деньгах
  tips: number;
  total_earned: number;
  comment?: string;
  user_name?: string;
  role_title?: string;
  created_at: string;
  updated_at: string;
}

/**
 * Planned Shift (ПЛАН)
 * Used for team schedule, weekly/monthly planning, planned earnings calculation, and shift exchange (биржа подмен).
 */
export interface PlannedShift {
  id: string;
  user_id: string;
  workplace_id: string;
  workplace_code?: string;
  workplace_name?: string;
  currency?: CurrencyCode;
  date: string; // YYYY-MM-DD
  is_day_off: number; // 0 or 1
  start_time: string; // "12:00"
  end_time: string; // "00:00"
  hours_worked: number;
  planned_earned: number;
  swap_status: 'none' | 'seeking_swap' | 'swapped';
  swap_note?: string;
  comment?: string;
  user_name?: string;
  role_title?: string;
  default_rate_type?: RateType;
  rate_type?: RateType;
  hourly_rate?: number;
  shift_flat_rate?: number;
  sales_percent?: number;
  shared_sales_percent?: number;
  planned_personal_sales?: number;
  planned_shared_sales?: number;
  schedule_type?: ScheduleMode;
  is_confirmed_fact?: boolean;
  created_at: string;
  updated_at: string;
}

export interface MonthStats {
  totalEarned: number;
  totalHours: number;
  shiftsCount: number;
  baseEarned?: number;
  personalPercentEarned?: number;
  sharedPercentEarned?: number;
  tipsTotal?: number;
}

export interface PlanStats {
  plannedTotalEarned: number;
  plannedTotalHours: number;
  plannedShiftsCount: number;
}

export interface OnlinePresenceUser {
  user_id: string;
  username: string;
  role: string;
  name?: string;
  workplace_code?: string;
  online_at?: string;
}

export interface SuperadminShiftEntry {
  id: string;
  kind: 'actual' | 'planned';
  point_id: string;
  point_code: string;
  point_name: string;
  user_id: string;
  username: string;
  employee_name: string;
  role_title: string;
  date: string;
  start_time: string;
  end_time: string;
  hours_worked: number;
  earned: number;
  tips: number;
  currency: CurrencyCode;
  on_market: boolean;
  is_fixed: boolean;
  actualShift?: Shift;
  plannedShift?: PlannedShift;
}

