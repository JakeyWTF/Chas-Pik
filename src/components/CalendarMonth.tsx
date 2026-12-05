import React from 'react';
import { ChevronLeft, ChevronRight, Plus, Check } from 'lucide-react';
import { Shift, PlannedShift, User, LinkedPointAccount } from '../types';
import { triggerHaptic } from '../lib/telegram';
import { getPointColorTheme } from '../lib/pointColors';
import { getCurrencySymbol } from '../lib/currency';
import { useLanguage } from '../contexts/LanguageContext';

interface CalendarMonthProps {
  currentDate: Date;
  selectedDate: string; // YYYY-MM-DD
  shifts: Shift[]; // Fact
  plannedShifts?: PlannedShift[]; // Plan
  currentUser?: User | null;
  linkedAccounts?: LinkedPointAccount[];
  selectedPointFilter?: string;
  isSuperadmin?: boolean;
  onSelectDate: (dateStr: string) => void;
  onOpenShiftModal: (dateStr: string, prefillFromPlan?: PlannedShift, existingShift?: Shift) => void;
  onConfirmPlan?: (dateStr: string, plannedShift?: PlannedShift) => Promise<void>;
  onChangeMonth: (delta: number) => void;
}

export const CalendarMonth: React.FC<CalendarMonthProps> = ({
  currentDate,
  selectedDate,
  shifts,
  plannedShifts = [],
  currentUser,
  linkedAccounts = [],
  selectedPointFilter = 'ALL',
  isSuperadmin = false,
  onSelectDate,
  onOpenShiftModal,
  onConfirmPlan,
  onChangeMonth,
}) => {
  const { lang, locale, t } = useLanguage();
  const MONTH_NAMES = t.dates.monthsNominative;
  const WEEKDAYS = t.dates.weekdaysMonFirst;
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const firstDay = new Date(year, month, 1);
  const startDayOfWeek = (firstDay.getDay() + 6) % 7; // Monday=0, Sunday=6
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevMonthDays = new Date(year, month, 0).getDate();

  // Collect all valid IDs / usernames belonging to the current user across all linked points
  const myIdentifiers = new Set<string>();
  if (currentUser?.id) myIdentifiers.add(currentUser.id);
  if (currentUser?.username) myIdentifiers.add(currentUser.username.toLowerCase());
  if (currentUser?.name) myIdentifiers.add(currentUser.name.toLowerCase());
  linkedAccounts.forEach((acc) => {
    if (acc.user.id) myIdentifiers.add(acc.user.id);
    if (acc.user.username) myIdentifiers.add(acc.user.username.toLowerCase());
    if (acc.user.name) myIdentifiers.add(acc.user.name.toLowerCase());
  });

  // Group ACTUAL shifts by date (supports multiple points on the same date)
  const actualShiftsByDate = new Map<string, Shift[]>();
  shifts.forEach((s) => {
    const arr = actualShiftsByDate.get(s.date) || [];
    arr.push(s);
    actualShiftsByDate.set(s.date, arr);
  });

  // Group user's (or all point employees' in superadmin mode) PLANNED shifts by date
  const plannedShiftsByDate = new Map<string, PlannedShift[]>();
  plannedShifts.forEach((ps) => {
    if (ps.is_confirmed_fact) return;
    if (isSuperadmin) {
      const arr = plannedShiftsByDate.get(ps.date) || [];
      arr.push(ps);
      plannedShiftsByDate.set(ps.date, arr);
      return;
    }
    const isMine =
      myIdentifiers.has(ps.user_id) ||
      (ps.user_id && myIdentifiers.has(ps.user_id.toLowerCase())) ||
      (ps.user_name && myIdentifiers.has(ps.user_name.toLowerCase()));
    if (isMine) {
      const arr = plannedShiftsByDate.get(ps.date) || [];
      arr.push(ps);
      plannedShiftsByDate.set(ps.date, arr);
    }
  });

  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  interface DayCell {
    dayNum: number;
    isCurrentMonth: boolean;
    dateStr: string;
    actualShifts: Shift[];
    plannedShifts: PlannedShift[];
  }

  const cells: DayCell[] = [];

  const toLocalDateStr = (y: number, m: number, d: number) => {
    const target = new Date(y, m, d);
    const targetY = target.getFullYear();
    const targetM = String(target.getMonth() + 1).padStart(2, '0');
    const targetD = String(target.getDate()).padStart(2, '0');
    return `${targetY}-${targetM}-${targetD}`;
  };

  for (let i = startDayOfWeek - 1; i >= 0; i--) {
    const dayNum = prevMonthDays - i;
    const dateStr = toLocalDateStr(year, month - 1, dayNum);
    cells.push({
      dayNum,
      isCurrentMonth: false,
      dateStr,
      actualShifts: actualShiftsByDate.get(dateStr) || [],
      plannedShifts: plannedShiftsByDate.get(dateStr) || [],
    });
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = toLocalDateStr(year, month, d);
    cells.push({
      dayNum: d,
      isCurrentMonth: true,
      dateStr,
      actualShifts: actualShiftsByDate.get(dateStr) || [],
      plannedShifts: plannedShiftsByDate.get(dateStr) || [],
    });
  }

  const remainingCells = 7 - (cells.length % 7);
  if (remainingCells < 7) {
    for (let d = 1; d <= remainingCells; d++) {
      const dateStr = toLocalDateStr(year, month + 1, d);
      cells.push({
        dayNum: d,
        isCurrentMonth: false,
        dateStr,
        actualShifts: actualShiftsByDate.get(dateStr) || [],
        plannedShifts: plannedShiftsByDate.get(dateStr) || [],
      });
    }
  }

  const handleDayClick = (cell: DayCell) => {
    triggerHaptic('light');
    onSelectDate(cell.dateStr);
  };

  const formatSelectedDateTitle = (dStr: string) => {
    if (!dStr) return '';
    const [, m, d] = dStr.split('-').map(Number);
    const mArr = t.dates.monthsGenitive;
    const mRaw = mArr[(m || 1) - 1] || '';
    const mName = lang === 'ru' ? mRaw.toLowerCase() : mRaw;
    return `${d} ${mName}`;
  };

  const getShiftPointCode = (item: { workplace_code?: string; workplace_id?: string }) => {
    return item.workplace_code || item.workplace_id || currentUser?.workplace_code || '';
  };

  const getShiftPointName = (item: { workplace_name?: string; workplace_code?: string; workplace_id?: string }) => {
    if (item.workplace_name) return item.workplace_name;
    const code = getShiftPointCode(item);
    const matched = linkedAccounts.find((a) => a.workplace.code === code);
    return matched?.workplace.name || code || t.common.point;
  };

  const selectedActualShiftsAll = actualShiftsByDate.get(selectedDate) || [];
  const selectedActualWorkShifts = selectedActualShiftsAll.filter((s) => !s.is_day_off);
  const selectedActualDayOffShifts = selectedActualShiftsAll.filter((s) => s.is_day_off);
  const confirmedPointCodesOnSelectedDate = new Set(
    selectedActualWorkShifts.map((s) =>
      isSuperadmin
        ? `${(s.user_id || s.user_name || '').toLowerCase()}___${getShiftPointCode(s).toUpperCase()}`
        : getShiftPointCode(s).toUpperCase()
    )
  );

  // Unconfirmed planned shifts on selected date (not yet turned into actual shifts on the same point/user)
  const selectedPlannedWorkShifts = (plannedShiftsByDate.get(selectedDate) || []).filter((ps) => {
    if (ps.is_day_off || ps.is_confirmed_fact) return false;
    const pCode = getShiftPointCode(ps).toUpperCase();
    const key = isSuperadmin
      ? `${(ps.user_id || ps.user_name || '').toLowerCase()}___${pCode}`
      : pCode;
    return !confirmedPointCodesOnSelectedDate.has(key);
  });

  const hasMultiplePoints = linkedAccounts.length > 1;

  return (
    <div className="px-4 py-3">
      {/* Title & Month Navigation */}
      <div className="flex items-center justify-between mb-2.5">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-bold text-gray-900 dark:text-gray-100 font-sans">
            {t.calendar.title}
          </h2>
          <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
            {t.calendar.factBadge}
          </span>
        </div>

        <div className="flex items-center gap-1 bg-gray-100 dark:bg-neutral-800 rounded-lg p-0.5">
          <button
            onClick={() => {
              triggerHaptic('light');
              onChangeMonth(-1);
            }}
            className="p-1 text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white rounded"
            aria-label={t.calendar.prevMonthAria}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-xs font-semibold px-2 text-gray-800 dark:text-gray-200">
            {MONTH_NAMES[month]} {year}
          </span>
          <button
            onClick={() => {
              triggerHaptic('light');
              onChangeMonth(1);
            }}
            className="p-1 text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white rounded"
            aria-label={t.calendar.nextMonthAria}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Multi-point Color Legend */}
      {hasMultiplePoints && (
        <div className="mb-2.5 flex items-center gap-2 flex-wrap px-1">
          {linkedAccounts
            .filter((acc) => selectedPointFilter === 'ALL' || acc.workplace.code === selectedPointFilter)
            .map((acc) => {
              const theme = getPointColorTheme(acc.workplace.code, linkedAccounts);
              return (
                <div
                  key={`legend-${acc.workplace.code}-${acc.user.id}`}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-gray-600 dark:text-gray-300 bg-gray-100/80 dark:bg-neutral-800/80 px-2 py-0.5 rounded-md border border-gray-200/70 dark:border-neutral-700/60"
                >
                  <span className={`w-2 h-2 rounded-full ${theme.dot}`} />
                  <span className="truncate max-w-[115px]">{acc.workplace.name || acc.workplace.code}</span>
                  <span className="text-[9px] font-mono text-gray-400">{acc.workplace.code}</span>
                </div>
              );
            })}
        </div>
      )}

      {/* Calendar container */}
      <div className="relative bg-white dark:bg-neutral-900 rounded-2xl p-3 border border-gray-100 dark:border-neutral-800 shadow-sm">
        {/* Weekday headers */}
        <div className="grid grid-cols-7 gap-1 text-center mb-2">
          {WEEKDAYS.map((w, idx) => (
            <div
              key={w}
              className={`text-xs font-semibold ${
                idx >= 5 ? 'text-rose-500/80 dark:text-rose-400/80' : 'text-gray-400 dark:text-gray-500'
              }`}
            >
              {w}
            </div>
          ))}
        </div>

        {/* Days Grid */}
        <div className="grid grid-cols-7 gap-1">
          {cells.map((cell, idx) => {
            const isSelected = cell.dateStr === selectedDate;
            const isToday = cell.dateStr === todayStr;

            const actualWork = cell.actualShifts.filter((s) => !s.is_day_off);
            const confirmedCodes = new Set(
              actualWork.map((s) =>
                isSuperadmin
                  ? `${(s.user_id || s.user_name || '').toLowerCase()}___${getShiftPointCode(s).toUpperCase()}`
                  : getShiftPointCode(s).toUpperCase()
              )
            );
            const unconfirmedPlanned = cell.plannedShifts.filter((ps) => {
              if (ps.is_day_off || ps.is_confirmed_fact) return false;
              const pCode = getShiftPointCode(ps).toUpperCase();
              const key = isSuperadmin
                ? `${(ps.user_id || ps.user_name || '').toLowerCase()}___${pCode}`
                : pCode;
              return !confirmedCodes.has(key);
            });
            const isDayOffOnly = actualWork.length === 0 && cell.actualShifts.some((s) => s.is_day_off);

            const totalDayHours = Math.round(
              actualWork.reduce((sum, s) => sum + (Number(s.hours_worked) || 0), 0) * 10
            ) / 10;

            return (
              <button
                key={`grid-cell-${cell.dateStr}-${cell.isCurrentMonth ? 'curr' : 'tail'}-${idx}`}
                onClick={() => handleDayClick(cell)}
                className={`relative h-12 flex flex-col items-center justify-start pt-1.5 rounded-xl transition-all ${
                  isSelected
                    ? 'bg-[#1E88E5] text-white shadow-md shadow-blue-500/25 scale-[1.03] z-10'
                    : isToday
                    ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 font-bold'
                    : cell.isCurrentMonth
                    ? 'text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-neutral-800'
                    : 'text-gray-300 dark:text-neutral-600'
                }`}
              >
                {/* Day Number */}
                <span className={`text-xs leading-none font-semibold ${isSelected ? 'text-white' : ''}`}>
                  {cell.dayNum}
                </span>

                {/* Multi-point Status Dots */}
                <div className="mt-1 flex items-center justify-center gap-0.5 flex-wrap max-w-full px-0.5">
                  {actualWork.map((s) => {
                    const pCode = getShiftPointCode(s);
                    const theme = getPointColorTheme(pCode, linkedAccounts);
                    return (
                      <div
                        key={`dot-fact-${s.id}`}
                        className={`w-2 h-2 rounded-full transition-transform ${
                          isSelected
                            ? `${hasMultiplePoints ? theme.dot : 'bg-white'} ring-1 ring-white`
                            : `${theme.dot} shadow-xs`
                        }`}
                      />
                    );
                  })}

                  {unconfirmedPlanned.map((ps) => {
                    const pCode = getShiftPointCode(ps);
                    const theme = getPointColorTheme(pCode, linkedAccounts);
                    return (
                      <div
                        key={`dot-plan-${ps.id}`}
                        className={`w-2 h-2 rounded-full border-2 transition-transform ${
                          isSelected
                            ? 'border-white bg-white/40'
                            : hasMultiplePoints
                            ? `${theme.dot} opacity-55 border-blue-600 animate-pulse`
                            : 'border-blue-500 bg-blue-100 animate-pulse'
                        }`}
                      />
                    );
                  })}

                  {isDayOffOnly && (
                    <div className="w-1.5 h-1.5 rounded-full bg-gray-400/60 dark:bg-neutral-600" />
                  )}
                </div>

                {/* Mini hours / plan badge */}
                {actualWork.length > 0 && (
                  <span
                    className={`text-[9px] font-bold mt-0.5 leading-none ${
                      isSelected ? 'text-blue-100' : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {totalDayHours}{t.common.hoursShort}
                  </span>
                )}

                {actualWork.length === 0 && unconfirmedPlanned.length > 0 && (
                  <span
                    className={`text-[8px] font-extrabold mt-0.5 leading-none uppercase ${
                      isSelected ? 'text-blue-100' : 'text-blue-500 dark:text-blue-400'
                    }`}
                  >
                    {t.calendar.planBadge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Floating Add Fact Action Button (+) */}
        <div className="absolute -bottom-4 right-4 z-20">
          <button
            onClick={() => {
              triggerHaptic('medium');
              onOpenShiftModal(selectedDate || todayStr, selectedPlannedWorkShifts[0]);
            }}
            className="w-12 h-12 rounded-full bg-emerald-500 hover:bg-emerald-600 active:scale-95 text-white flex items-center justify-center shadow-lg shadow-emerald-500/40 transition-transform"
            title={t.calendar.addFactFabTitle}
            aria-label={t.calendar.addFactFabTitle}
          >
            <Plus className="w-6 h-6 stroke-[2.5]" />
          </button>
        </div>
      </div>

      {/* Selected day summary bar(s) below calendar */}
      {selectedDate && (
        <div className="mt-4 pt-1 space-y-2.5">
          {/* ACTUAL SHIFTS FOR SELECTED DAY (across all visible points) */}
          {selectedActualWorkShifts.map((shift) => {
            const pCode = getShiftPointCode(shift);
            const pName = getShiftPointName(shift);
            const theme = getPointColorTheme(pCode, linkedAccounts);
            const shiftCurrencySymbol = getCurrencySymbol(
              shift.currency || linkedAccounts.find((a) => a.workplace.code === pCode)?.user.currency || currentUser?.currency
            );

            return (
              <div
                key={`summary-actual-${shift.id}`}
                onClick={() => onOpenShiftModal(selectedDate, undefined, shift)}
                className={`p-3.5 rounded-2xl border flex items-center justify-between cursor-pointer hover:brightness-98 transition ${
                  hasMultiplePoints
                    ? `${theme.cardBg} ${theme.cardBorder}`
                    : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/40 hover:border-emerald-400'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`px-1.5 min-w-[36px] h-8 rounded-xl text-white flex items-center justify-center flex-shrink-0 font-bold text-[10px] ${
                      hasMultiplePoints ? theme.dot : 'bg-emerald-500'
                    }`}
                  >
                    {t.calendar.factBadge}
                  </div>
                  <div className="min-w-0">
                    {/* Point marker badge */}
                    <div className="flex items-center gap-1.5 mb-0.5 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded border ${theme.badge}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${theme.dot}`} />
                        <span className="truncate max-w-[140px]">{pName}</span>
                        {pCode && <span className="font-mono opacity-80">({pCode})</span>}
                      </span>
                    </div>

                    <div className="text-xs font-bold text-gray-900 dark:text-gray-100 flex items-center gap-1.5 flex-wrap">
                      {isSuperadmin && shift.user_name && (
                        <span className="text-indigo-600 dark:text-indigo-400">{shift.user_name} •</span>
                      )}
                      <span>
                        {formatSelectedDateTitle(selectedDate)}: {shift.start_time} – {shift.end_time} ({shift.hours_worked}{t.common.hoursShort})
                      </span>
                    </div>
                    <div className="text-[11px] text-gray-600 dark:text-gray-300 mt-0.5">
                      {shift.rate_type === 'hourly' && `${t.calendar.hourlySchemePrefix} (${shift.hourly_rate} ${shiftCurrencySymbol}${t.common.perHourShort})`}
                      {shift.rate_type === 'percent' &&
                        `${t.calendar.personalSchemePrefix} ${shift.sales_percent}%${
                          (shift.shared_sales_percent ?? 0) > 0 ? ` ${t.calendar.fromPointPrefix} ${shift.shared_sales_percent}%` : ''
                        }`}
                      {shift.rate_type === 'fixed_shift' && `${t.calendar.flatSchemePrefix} (${shift.shift_flat_rate} ${shiftCurrencySymbol})`}
                      {shift.rate_type === 'combined' && (
                        <span>
                          {t.calendar.combinedSchemeLabel}
                          {(shift.personal_sales_earned ?? 0) > 0
                            ? ` (+${(shift.personal_sales_earned ?? 0).toLocaleString(locale)} ${shiftCurrencySymbol} ${t.calendar.personalPctShort})`
                            : ''}
                          {(shift.shared_sales_earned ?? 0) > 0
                            ? ` (+${(shift.shared_sales_earned ?? 0).toLocaleString(locale)} ${shiftCurrencySymbol} ${t.calendar.sharedPctShort})`
                            : ''}
                        </span>
                      )}
                      {shift.tips > 0 && ` ${t.calendar.tipsPrefix} ${shift.tips} ${shiftCurrencySymbol}`}
                    </div>
                  </div>
                </div>

                <div className="text-right flex-shrink-0 pl-2">
                  <span className={`text-sm font-extrabold font-mono block ${hasMultiplePoints ? theme.accentText : 'text-emerald-700 dark:text-emerald-300'}`}>
                    +{shift.total_earned.toLocaleString(locale)} {shiftCurrencySymbol}
                  </span>
                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">
                    {t.calendar.inPayroll}
                  </span>
                </div>
              </div>
            );
          })}

          {/* UNCONFIRMED PLANNED SHIFTS FOR SELECTED DAY */}
          {selectedPlannedWorkShifts.map((plannedShift) => {
            const pCode = getShiftPointCode(plannedShift);
            const pName = getShiftPointName(plannedShift);
            const theme = getPointColorTheme(pCode, linkedAccounts);
            const matchedAcc = linkedAccounts.find((a) => a.workplace.code === pCode);
            const fallbackRate = matchedAcc?.user.hourly_rate || currentUser?.hourly_rate || 350;
            const planCurrencySymbol = getCurrencySymbol(
              plannedShift.currency || matchedAcc?.user.currency || currentUser?.currency
            );

            return (
              <div
                key={`summary-planned-${plannedShift.id}`}
                className="p-3.5 rounded-2xl bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/50 flex flex-col gap-2.5"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="px-1.5 min-w-[32px] h-7 rounded-lg bg-blue-500 text-white flex items-center justify-center font-bold text-[10px] flex-shrink-0">
                      {t.calendar.planBadge}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 mb-0.5 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded border ${theme.badge}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${theme.dot}`} />
                          <span className="truncate max-w-[140px]">{pName}</span>
                          {pCode && <span className="font-mono opacity-80">({pCode})</span>}
                        </span>
                      </div>
                      <div className="text-xs font-bold text-blue-900 dark:text-blue-200">
                        {isSuperadmin && plannedShift.user_name ? `${plannedShift.user_name} • ` : ''}
                        {formatSelectedDateTitle(selectedDate)}: {plannedShift.start_time} – {plannedShift.end_time} ({plannedShift.hours_worked}{t.common.hoursShort})
                      </div>
                      <div className="text-[11px] text-blue-700 dark:text-blue-300">
                        {t.calendar.plannedPayPrefix}{' '}
                        <b className="font-mono">
                          {(
                            plannedShift.planned_earned ||
                            Math.round((plannedShift.hours_worked || 0) * fallbackRate)
                          ).toLocaleString(locale)}{' '}
                          {planCurrencySymbol}
                        </b>{' '}
                        ({t.calendar.notIncludedInPayroll})
                      </div>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={async () => {
                    triggerHaptic('medium');
                    if (onConfirmPlan) {
                      await onConfirmPlan(selectedDate, plannedShift);
                    } else {
                      onOpenShiftModal(selectedDate, plannedShift);
                    }
                  }}
                  className="w-full py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>{t.calendar.confirmAsWorkedBtn}</span>
                </button>
              </div>
            );
          })}

          {/* DAY OFF ONLY */}
          {selectedActualWorkShifts.length === 0 &&
            selectedPlannedWorkShifts.length === 0 &&
            selectedActualDayOffShifts.length > 0 && (
              <div
                key={`summary-off-${selectedDate}`}
                onClick={() => onOpenShiftModal(selectedDate, undefined, selectedActualDayOffShifts[0])}
                className="p-3 rounded-xl bg-gray-50 dark:bg-neutral-800/60 border border-gray-200 dark:border-neutral-700 flex items-center justify-between cursor-pointer"
              >
                <div className="text-xs text-gray-500 font-medium">
                  📅 {formatSelectedDateTitle(selectedDate)} — {t.calendar.markedAsDayOff}
                </div>
                <span className="text-xs text-blue-600 font-semibold">{t.calendar.editShort}</span>
              </div>
            )}

          {/* EMPTY DAY / ADD ADDITIONAL SHIFT BUTTON WHEN WORKING MULTIPLE POINTS */}
          {selectedActualWorkShifts.length === 0 &&
          selectedPlannedWorkShifts.length === 0 &&
          selectedActualDayOffShifts.length === 0 ? (
            <div
              key={`summary-none-${selectedDate}`}
              onClick={() => onOpenShiftModal(selectedDate)}
              className="p-3 rounded-xl border border-dashed border-gray-200 dark:border-neutral-700 flex items-center justify-between cursor-pointer hover:bg-gray-50 dark:hover:bg-neutral-800/40 transition"
            >
              <div className="text-xs text-gray-500">
                📅 {formatSelectedDateTitle(selectedDate)}: {t.calendar.noActualShiftOnDate}
              </div>
              <span className="text-xs text-emerald-600 font-semibold flex items-center gap-1">
                <Plus className="w-3.5 h-3.5" /> {t.calendar.logFactShort}
              </span>
            </div>
          ) : (
            hasMultiplePoints &&
            selectedActualWorkShifts.length < linkedAccounts.length ? (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onOpenShiftModal(selectedDate);
                }}
                className="w-full py-2.5 px-3 rounded-xl border border-dashed border-gray-200 dark:border-neutral-700 text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/20 flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t.calendar.addShiftOtherPointFor} {formatSelectedDateTitle(selectedDate)}</span>
              </button>
            ) : isSuperadmin ? (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onOpenShiftModal(selectedDate);
                }}
                className="w-full py-2.5 px-3 rounded-xl border border-dashed border-purple-300 dark:border-purple-700/70 text-xs font-semibold text-purple-700 dark:text-purple-300 hover:bg-purple-50/50 dark:hover:bg-purple-950/25 flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t.calendar.addEmployeeShiftFor} {formatSelectedDateTitle(selectedDate)}</span>
              </button>
            ) : null
          )}
        </div>
      )}
    </div>
  );
};

