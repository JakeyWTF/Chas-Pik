import React, { useState, useEffect } from 'react';
import { X, ChevronDown, ChevronUp, Plus, Minus, DollarSign, Repeat, Trash2, CheckCircle2, Percent, Sparkles, Building2, User as UserIcon, Calendar } from 'lucide-react';
import { Shift, RateType, User, LinkedPointAccount, PlannedShift } from '../types';
import { triggerHaptic } from '../lib/telegram';
import confetti from 'canvas-confetti';
import { calculateShiftBreakdown } from '../services/supabaseService';
import { getPointColorTheme } from '../lib/pointColors';
import { getCurrencySymbol, getCurrencyCode } from '../lib/currency';
import { useLanguage } from '../contexts/LanguageContext';

interface ShiftModalProps {
  isOpen: boolean;
  dateStr: string; // YYYY-MM-DD
  existingShift?: Shift;
  prefillFromPlan?: PlannedShift;
  currentUser: User | null;
  teamMembers?: User[];
  isSuperadmin?: boolean;
  initialUserId?: string;
  allowDateChange?: boolean;
  linkedAccounts?: LinkedPointAccount[];
  defaultPointCode?: string;
  onClose: () => void;
  onSave: (shiftData: any) => Promise<void>;
  onDelete: (shiftId: string) => Promise<void>;
  onSwapAction: (shiftId: string, action: 'request' | 'cancel', note?: string) => Promise<void>;
}

export const ShiftModal: React.FC<ShiftModalProps> = ({
  isOpen,
  dateStr,
  existingShift,
  prefillFromPlan,
  currentUser,
  teamMembers = [],
  isSuperadmin = false,
  initialUserId,
  allowDateChange = false,
  linkedAccounts = [],
  defaultPointCode,
  onClose,
  onSave,
  onDelete,
  onSwapAction,
}) => {
  const { lang, locale, t } = useLanguage();
  const selectableMembers = teamMembers.filter(
    (m) => !m.is_superadmin && m.username?.toLowerCase() !== 'admin'
  );

  const findMemberMatch = (uid?: string, uname?: string): User | undefined => {
    if (!selectableMembers.length) return undefined;
    if (uid) {
      const byId = selectableMembers.find(
        (m) => m.id === uid || (m.username && m.username.toLowerCase() === uid.toLowerCase())
      );
      if (byId) return byId;
    }
    if (uname) {
      const lower = uname.toLowerCase();
      const byName = selectableMembers.find(
        (m) =>
          (m.username && m.username.toLowerCase() === lower) ||
          (m.name && m.name.toLowerCase() === lower)
      );
      if (byName) return byName;
    }
    return undefined;
  };

  const initialPointCode =
    existingShift?.workplace_code ||
    existingShift?.workplace_id ||
    prefillFromPlan?.workplace_code ||
    prefillFromPlan?.workplace_id ||
    defaultPointCode ||
    currentUser?.workplace_code ||
    '';

  const initialMatchedMember = existingShift
    ? findMemberMatch(existingShift.user_id, existingShift.user_name)
    : prefillFromPlan
    ? findMemberMatch(prefillFromPlan.user_id, prefillFromPlan.user_name)
    : initialUserId
    ? findMemberMatch(initialUserId)
    : isSuperadmin
    ? selectableMembers[0]
    : undefined;

  const [activeDateStr, setActiveDateStr] = useState<string>(dateStr);
  const [selectedPointCode, setSelectedPointCode] = useState<string>(initialPointCode);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>(
    initialMatchedMember?.id || existingShift?.user_id || ''
  );

  const selectedAccount = linkedAccounts.find((a) => a.workplace.code === selectedPointCode);
  const selectedEmployee = selectableMembers.find((m) => m.id === selectedEmployeeId);
  const effectiveUser =
    isSuperadmin && selectedEmployee ? selectedEmployee : selectedAccount?.user || currentUser;
  const activeCurrency = getCurrencyCode(
    isSuperadmin && selectedEmployee
      ? selectedEmployee.currency
      : existingShift?.currency || effectiveUser?.currency
  );
  const currencySymbol = getCurrencySymbol(activeCurrency);

  const [isDayOff, setIsDayOff] = useState(existingShift?.is_day_off === 1 || false);
  const [startTime, setStartTime] = useState(existingShift?.start_time || prefillFromPlan?.start_time || '12:00');
  const [endTime, setEndTime] = useState(existingShift?.end_time || prefillFromPlan?.end_time || '00:00');
  const [rateType, setRateType] = useState<RateType>(
    existingShift?.rate_type || prefillFromPlan?.rate_type || prefillFromPlan?.default_rate_type || effectiveUser?.default_rate_type || 'hourly'
  );
  const [hourlyRate, setHourlyRate] = useState<number>(
    existingShift?.hourly_rate ?? prefillFromPlan?.hourly_rate ?? effectiveUser?.hourly_rate ?? 350
  );
  const [shiftFlatRate, setShiftFlatRate] = useState<number>(
    existingShift?.shift_flat_rate ?? prefillFromPlan?.shift_flat_rate ?? effectiveUser?.shift_flat_rate ?? 3000
  );
  const [salesPercent, setSalesPercent] = useState<number>(
    existingShift?.sales_percent ?? prefillFromPlan?.sales_percent ?? effectiveUser?.sales_percent ?? 3
  );
  const [personalSales, setPersonalSales] = useState<number>(existingShift?.personal_sales || prefillFromPlan?.planned_personal_sales || 0);
  const [sharedSalesPercent, setSharedSalesPercent] = useState<number>(
    existingShift?.shared_sales_percent ?? prefillFromPlan?.shared_sales_percent ?? effectiveUser?.shared_sales_percent ?? 0
  );
  const [sharedSales, setSharedSales] = useState<number>(existingShift?.shared_sales || prefillFromPlan?.planned_shared_sales || 0);
  const [tips, setTips] = useState<number>(existingShift?.tips || 0);
  const [comment, setComment] = useState<string>(existingShift?.comment || '');

  const [rateSettingsOpen, setRateSettingsOpen] = useState(false);
  const [showCustomTips, setShowCustomTips] = useState(false);
  const [showSwapPrompt, setShowSwapPrompt] = useState(false);
  const [swapNote, setSwapNote] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  // Sync state whenever existingShift, prefillFromPlan, defaultPointCode, teamMembers or date changes
  useEffect(() => {
    setSaveError('');
    setActiveDateStr(dateStr);
    const nextCode =
      existingShift?.workplace_code ||
      existingShift?.workplace_id ||
      prefillFromPlan?.workplace_code ||
      prefillFromPlan?.workplace_id ||
      defaultPointCode ||
      currentUser?.workplace_code ||
      '';
    setSelectedPointCode(nextCode);

    const matchedEmp = existingShift
      ? findMemberMatch(existingShift.user_id, existingShift.user_name)
      : prefillFromPlan
      ? findMemberMatch(prefillFromPlan.user_id, prefillFromPlan.user_name)
      : initialUserId
      ? findMemberMatch(initialUserId)
      : isSuperadmin
      ? selectableMembers[0]
      : undefined;

    if (matchedEmp?.id) {
      setSelectedEmployeeId(matchedEmp.id);
    } else if (existingShift?.user_id) {
      setSelectedEmployeeId(existingShift.user_id);
    } else {
      setSelectedEmployeeId('');
    }

    const targetAccUser =
      (isSuperadmin && matchedEmp) ||
      linkedAccounts.find((a) => a.workplace.code === nextCode)?.user ||
      currentUser;

    if (existingShift) {
      setIsDayOff(existingShift.is_day_off === 1);
      setStartTime(existingShift.start_time || '12:00');
      setEndTime(existingShift.end_time || '00:00');
      setRateType(existingShift.rate_type || 'hourly');
      setHourlyRate(existingShift.hourly_rate ?? 350);
      setShiftFlatRate(existingShift.shift_flat_rate ?? 3000);
      setSalesPercent(existingShift.sales_percent ?? 3);
      setPersonalSales(existingShift.personal_sales ?? 0);
      setSharedSalesPercent(existingShift.shared_sales_percent ?? targetAccUser?.shared_sales_percent ?? 0);
      setSharedSales(existingShift.shared_sales ?? 0);
      setTips(existingShift.tips ?? 0);
      setComment(existingShift.comment ?? '');
      setSwapNote('');
    } else {
      setIsDayOff(false);
      setStartTime(prefillFromPlan?.start_time || '12:00');
      setEndTime(prefillFromPlan?.end_time || '00:00');
      setRateType(prefillFromPlan?.rate_type || prefillFromPlan?.default_rate_type || targetAccUser?.default_rate_type || 'hourly');
      setHourlyRate(prefillFromPlan?.hourly_rate ?? targetAccUser?.hourly_rate ?? 350);
      setShiftFlatRate(prefillFromPlan?.shift_flat_rate ?? targetAccUser?.shift_flat_rate ?? 3000);
      setSalesPercent(prefillFromPlan?.sales_percent ?? targetAccUser?.sales_percent ?? 3);
      setPersonalSales(prefillFromPlan?.planned_personal_sales ?? 0);
      setSharedSalesPercent(prefillFromPlan?.shared_sales_percent ?? targetAccUser?.shared_sales_percent ?? 0);
      setSharedSales(prefillFromPlan?.planned_shared_sales ?? 0);
      setTips(0);
      setComment('');
      setSwapNote('');
    }
  }, [existingShift, prefillFromPlan, defaultPointCode, dateStr, currentUser, linkedAccounts, isSuperadmin, initialUserId, teamMembers.length]);

  const handleSelectPointCode = (nextCode: string) => {
    triggerHaptic('light');
    setSelectedPointCode(nextCode);
    if (!existingShift && !isSuperadmin) {
      const nextUser = linkedAccounts.find((a) => a.workplace.code === nextCode)?.user;
      if (nextUser) {
        setRateType(nextUser.default_rate_type || 'hourly');
        setHourlyRate(nextUser.hourly_rate ?? 350);
        setShiftFlatRate(nextUser.shift_flat_rate ?? 3000);
        setSalesPercent(nextUser.sales_percent ?? 3);
        setSharedSalesPercent(nextUser.shared_sales_percent ?? 0);
      }
    }
  };

  const handleSelectEmployee = (nextEmployeeId: string) => {
    triggerHaptic('light');
    setSelectedEmployeeId(nextEmployeeId);
    const nextMember = selectableMembers.find((m) => m.id === nextEmployeeId);
    if (!existingShift && nextMember) {
      setRateType(nextMember.default_rate_type || 'hourly');
      setHourlyRate(nextMember.hourly_rate ?? 350);
      setShiftFlatRate(nextMember.shift_flat_rate ?? 3000);
      setSalesPercent(nextMember.sales_percent ?? 3);
      setSharedSalesPercent(nextMember.shared_sales_percent ?? 0);
    }
  };

  // Format date
  const [sY, sM, sD] = (activeDateStr || dateStr).split('-').map(Number);
  const dayNumber = sD || 1;
  const monthName = t.dates.monthsGenitive[(sM || 1) - 1] || '';

  // Calculate hours worked
  const calculateDuration = (start: string, end: string): number => {
    const [sH, sM] = start.split(':').map(Number);
    const [eH, eM] = end.split(':').map(Number);
    let sMin = sH * 60 + (sM || 0);
    let eMin = eH * 60 + (eM || 0);
    if (eMin <= sMin) {
      eMin += 24 * 60; // Overnight
    }
    return Number(((eMin - sMin) / 60).toFixed(1));
  };

  const hoursWorked = isDayOff ? 0 : calculateDuration(startTime, endTime);

  // Authoritative live salary breakdown using complex scheme
  const breakdown = calculateShiftBreakdown({
    hoursWorked: isDayOff ? 0 : hoursWorked,
    rateType,
    hourlyRate,
    shiftFlatRate: isDayOff ? 0 : shiftFlatRate,
    salesPercent,
    personalSales: isDayOff ? 0 : personalSales,
    sharedSalesPercent,
    sharedSales: isDayOff ? 0 : sharedSales,
    tips: isDayOff ? 0 : tips,
    currency: activeCurrency,
    lang,
  });

  // Adjust time by 30 mins step
  const adjustTime = (current: string, deltaMinutes: number): string => {
    const [h, m] = current.split(':').map(Number);
    let totalMinutes = h * 60 + (m || 0) + deltaMinutes;
    if (totalMinutes < 0) totalMinutes += 24 * 60;
    totalMinutes = totalMinutes % (24 * 60);
    const newH = Math.floor(totalMinutes / 60);
    const newM = totalMinutes % 60;
    return `${String(newH).padStart(2, '0')}:${String(newM).padStart(2, '0')}`;
  };

  const handleSave = async () => {
    setSaveError('');
    if (isSuperadmin && !selectedEmployee && !existingShift) {
      setSaveError(t.shiftModal.noEmployeesOnPoint);
      triggerHaptic('error');
      return;
    }

    try {
      setIsSaving(true);
      triggerHaptic('medium');

      const resolvedTargetUserId = isSuperadmin
        ? selectedEmployee?.id || existingShift?.user_id
        : existingShift?.user_id || effectiveUser?.id;
      const resolvedTargetUsername = isSuperadmin
        ? selectedEmployee?.username || selectedEmployee?.name || existingShift?.user_name
        : existingShift?.user_name || effectiveUser?.username || effectiveUser?.name;

      await onSave({
        shift_id: existingShift?.id,
        date: activeDateStr || dateStr,
        point_code: selectedPointCode || currentUser?.workplace_code,
        target_user_id: resolvedTargetUserId,
        target_username: resolvedTargetUsername,
        is_day_off: isDayOff ? 1 : 0,
        start_time: startTime,
        end_time: endTime,
        rate_type: rateType,
        hourly_rate: hourlyRate,
        shift_flat_rate: shiftFlatRate,
        sales_percent: salesPercent,
        personal_sales: personalSales,
        shared_sales_percent: sharedSalesPercent,
        shared_sales: sharedSales,
        tips: tips,
        comment: comment,
        currency: activeCurrency,
      });

      confetti({
        particleCount: 25,
        spread: 60,
        origin: { y: 0.8 },
      });

      onClose();
    } catch (err: any) {
      console.error(err);
      triggerHaptic('error');
      setSaveError(err?.message || t.shiftModal.errorSaving);
    } finally {
      setIsSaving(false);
    }
  };

  const isSeekingSwap = false;

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs transition-opacity animate-in fade-in duration-200">
      {/* Click outside to close */}
      <div className="fixed inset-0" onClick={onClose} />

      {/* Modal / BottomSheet Sheet matching Screen 2 mockup */}
      <div className="relative w-full max-w-md max-h-[92vh] overflow-y-auto bg-neutral-900 text-gray-100 rounded-t-3xl p-5 shadow-2xl border-t border-neutral-800 z-10 animate-in slide-in-from-bottom duration-250">
        {/* Drag handle */}
        <div className="w-12 h-1.5 bg-neutral-700 rounded-full mx-auto mb-4" />

        {/* Modal Header */}
        <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
          <div>
            <h3 className="text-xl font-extrabold text-white font-sans">
              {existingShift ? t.shiftModal.editShiftTitle : t.shiftModal.newShiftTitle}
            </h3>
            <div className="flex items-center gap-2 mt-0.5 flex-wrap">
              <span className="text-sm font-semibold text-emerald-400">
                {dayNumber} {monthName}
              </span>
              {selectedPointCode && (
                <span
                  className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                    getPointColorTheme(selectedPointCode, linkedAccounts).badgeDark
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      getPointColorTheme(selectedPointCode, linkedAccounts).dot
                    }`}
                  />
                  <span>
                    {selectedAccount?.workplace.name ||
                      existingShift?.workplace_name ||
                      currentUser?.workplace_name ||
                      selectedPointCode}
                  </span>
                  <span className="font-mono opacity-80">({selectedPointCode})</span>
                </span>
              )}
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-neutral-800 text-neutral-300 border border-neutral-700">
                {activeCurrency} ({currencySymbol})
              </span>
            </div>
          </div>

          <button
            onClick={() => {
              triggerHaptic('light');
              onClose();
            }}
            className="p-1.5 rounded-full text-neutral-400 hover:text-white hover:bg-neutral-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Superadmin Employee Selector & Optional Date Picker */}
        {isSuperadmin && (
          <div className="mt-3 p-3 rounded-2xl bg-indigo-950/35 border border-indigo-700/40 space-y-2.5">
            <div>
              <label className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-300 mb-1.5">
                <UserIcon className="w-3.5 h-3.5 text-indigo-400" />
                <span>{t.shiftModal.employeeLabel}</span>
              </label>
              {selectableMembers.length > 0 ? (
                <div className="relative">
                  <select
                    value={selectedEmployeeId}
                    onChange={(e) => handleSelectEmployee(e.target.value)}
                    className="w-full bg-neutral-800 text-white text-xs font-bold p-2.5 pr-8 rounded-xl border border-indigo-600/40 appearance-none focus:outline-none focus:border-emerald-500 cursor-pointer"
                  >
                    {selectableMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.role_title || t.common.employee}) • {getCurrencySymbol(m.currency)}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-neutral-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              ) : (
                <div className="text-xs text-amber-300 bg-amber-950/40 border border-amber-700/40 rounded-xl p-2.5">
                  {existingShift?.user_name ? (
                    <span className="font-bold">{existingShift.user_name}</span>
                  ) : (
                    t.shiftModal.noEmployeesOnPoint
                  )}
                </div>
              )}
            </div>

            {allowDateChange && (
              <div>
                <label className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-300 mb-1">
                  <Calendar className="w-3.5 h-3.5 text-indigo-400" />
                  <span>{t.shiftModal.dateInputLabel}</span>
                </label>
                <input
                  type="date"
                  value={activeDateStr}
                  onChange={(e) => {
                    if (e.target.value) setActiveDateStr(e.target.value);
                  }}
                  className="w-full bg-neutral-800 text-white text-xs font-mono font-bold p-2 rounded-xl border border-indigo-600/40 focus:outline-none focus:border-emerald-500"
                />
              </div>
            )}
          </div>
        )}

        {/* Multi-point selector when adding a new shift */}
        {!existingShift && linkedAccounts.length > 1 && (
          <div className="mt-3 p-3 rounded-2xl bg-neutral-800/70 border border-neutral-700/60 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-neutral-300">
              <Building2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>{t.shiftModal.pointForShiftLabel}</span>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {linkedAccounts.map((acc) => {
                const theme = getPointColorTheme(acc.workplace.code, linkedAccounts);
                const isActive = acc.workplace.code === selectedPointCode;
                return (
                  <button
                    key={`shift-modal-pt-${acc.workplace.code}-${acc.user.id}`}
                    type="button"
                    onClick={() => handleSelectPointCode(acc.workplace.code)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      isActive
                        ? `${theme.pillActive} shadow-sm`
                        : 'bg-neutral-900/70 text-neutral-300 border-neutral-700 hover:border-neutral-500'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${isActive ? 'bg-white' : theme.dot}`} />
                    <span>{acc.workplace.name || acc.workplace.code}</span>
                    <span className="text-[10px] font-mono opacity-80">{acc.workplace.code}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Day off vs Worked toggle */}
        <div className="mt-4 flex bg-neutral-800 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setIsDayOff(false);
            }}
            className={`flex-1 py-2 text-xs font-bold rounded-lg transition ${
              !isDayOff
                ? 'bg-emerald-600 text-white shadow'
                : 'text-neutral-400 hover:text-white'
            }`}
          >
            {t.shiftModal.statusWorked}
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setIsDayOff(true);
            }}
            className={`flex-1 py-2 text-xs font-bold rounded-lg transition ${
              isDayOff
                ? 'bg-neutral-700 text-white shadow'
                : 'text-neutral-400 hover:text-white'
            }`}
          >
            {t.shiftModal.statusDayOff}
          </button>
        </div>

        {!isDayOff ? (
          <div className="mt-5 space-y-4">
            {/* Arrival & Departure Steppers */}
            <div className="grid grid-cols-2 gap-3">
              {/* Приход */}
              <div className="bg-neutral-800/80 p-3 rounded-2xl border border-neutral-700/60">
                <span className="text-xs text-neutral-400 font-semibold block mb-2 text-center">
                  {t.shiftModal.arrivalLabel}
                </span>
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setStartTime((prev) => adjustTime(prev, -30));
                    }}
                    className="w-8 h-8 rounded-lg bg-neutral-700 hover:bg-neutral-600 flex items-center justify-center text-neutral-200 active:scale-95 transition"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="text-lg font-bold font-mono tracking-tight text-white">
                    {startTime}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setStartTime((prev) => adjustTime(prev, 30));
                    }}
                    className="w-8 h-8 rounded-lg bg-neutral-700 hover:bg-neutral-600 flex items-center justify-center text-neutral-200 active:scale-95 transition"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Уход */}
              <div className="bg-neutral-800/80 p-3 rounded-2xl border border-neutral-700/60">
                <span className="text-xs text-neutral-400 font-semibold block mb-2 text-center">
                  {t.shiftModal.departureLabel}
                </span>
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setEndTime((prev) => adjustTime(prev, -30));
                    }}
                    className="w-8 h-8 rounded-lg bg-neutral-700 hover:bg-neutral-600 flex items-center justify-center text-neutral-200 active:scale-95 transition"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="text-lg font-bold font-mono tracking-tight text-white">
                    {endTime}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setEndTime((prev) => adjustTime(prev, 30));
                    }}
                    className="w-8 h-8 rounded-lg bg-neutral-700 hover:bg-neutral-600 flex items-center justify-center text-neutral-200 active:scale-95 transition"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Duration pill */}
            <div className="text-center text-xs text-neutral-400">
              {t.shiftModal.durationLabel}{' '}
              <span className="font-bold text-white">
                {hoursWorked} {t.common.hoursShort}
              </span>
              {startTime >= '18:00' || endTime <= '06:00' ? (
                <span className="text-amber-400 ml-1 font-semibold">{t.shiftModal.nightShiftBadge}</span>
              ) : null}
            </div>

            {/* Rate Settings Collapsible */}
            <div className="bg-neutral-800/60 rounded-2xl border border-neutral-700/60 overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setRateSettingsOpen(!rateSettingsOpen);
                }}
                className="w-full p-3.5 flex items-center justify-between text-left text-xs font-bold text-neutral-200 hover:bg-neutral-800 transition"
              >
                <span>{t.shiftModal.rateTitle}</span>
                <div className="flex items-center gap-1 text-emerald-400">
                  <span className="text-[11px] font-semibold">
                    {rateType === 'hourly' && `${t.rates.hourlyLabel} (${hourlyRate} ${currencySymbol}${t.common.perHourShort})`}
                    {rateType === 'percent' && `${t.rates.percentLabel} (${salesPercent}%)`}
                    {rateType === 'fixed_shift' && `${t.rates.flatShort} (${shiftFlatRate} ${currencySymbol})`}
                    {rateType === 'combined' && t.rates.combinedLabel}
                  </span>
                  {rateSettingsOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </div>
              </button>

              {rateSettingsOpen && (
                <div className="p-3.5 pt-0 space-y-3 border-t border-neutral-700/40">
                  {/* Rate formula buttons matching Screen 2 */}
                  <div className="grid grid-cols-2 gap-2 mt-2">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setRateType('hourly');
                      }}
                      className={`py-2 px-2.5 text-xs font-semibold rounded-xl border text-center transition ${
                        rateType === 'hourly'
                          ? 'bg-neutral-700 text-white border-emerald-500'
                          : 'bg-neutral-900/50 text-neutral-400 border-neutral-700 hover:text-white'
                      }`}
                    >
                      {t.rates.hourlyLabel} ({hourlyRate} {currencySymbol}{t.common.perHourShort})
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setRateType('percent');
                      }}
                      className={`py-2 px-2.5 text-xs font-semibold rounded-xl border text-center transition ${
                        rateType === 'percent'
                          ? 'bg-neutral-700 text-white border-emerald-500'
                          : 'bg-neutral-900/50 text-neutral-400 border-neutral-700 hover:text-white'
                      }`}
                    >
                      {t.rates.percentLabel} ({salesPercent}%)
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setRateType('fixed_shift');
                      }}
                      className={`py-2 px-2.5 text-xs font-semibold rounded-xl border text-center transition ${
                        rateType === 'fixed_shift'
                          ? 'bg-neutral-700 text-white border-emerald-500'
                          : 'bg-neutral-900/50 text-neutral-400 border-neutral-700 hover:text-white'
                      }`}
                    >
                      {t.rates.fixedShiftLabel}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setRateType('combined');
                      }}
                      className={`py-2 px-2.5 text-xs font-semibold rounded-xl border text-center transition ${
                        rateType === 'combined'
                          ? 'bg-neutral-700 text-white border-emerald-500'
                          : 'bg-neutral-900/50 text-neutral-400 border-neutral-700 hover:text-white'
                      }`}
                    >
                      {t.rates.combinedLabel}
                    </button>
                  </div>

                  {/* Form inputs depending on rateType */}
                  <div className="space-y-2 pt-2">
                    {(rateType === 'hourly' || rateType === 'combined') && (
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-neutral-400">
                          {t.shiftModal.hourlyRateLabel} ({currencySymbol}{t.common.perHourShort}):
                        </span>
                        <input
                          type="number"
                          value={hourlyRate}
                          onChange={(e) => setHourlyRate(Number(e.target.value))}
                          className="w-24 bg-neutral-900 text-white px-2.5 py-1 rounded-lg border border-neutral-700 text-right font-mono"
                        />
                      </div>
                    )}

                    {(rateType === 'percent' || rateType === 'combined') && (
                      <>
                        <div className="pt-1 pb-0.5 border-t border-neutral-700/30">
                          <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider block">
                            {t.shiftModal.personalPercentSection}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-neutral-400">{t.shiftModal.personalPercentLabel}</span>
                          <input
                            type="number"
                            step="0.5"
                            value={salesPercent}
                            onChange={(e) => setSalesPercent(Number(e.target.value))}
                            className="w-24 bg-neutral-900 text-white px-2.5 py-1 rounded-lg border border-neutral-700 text-right font-mono"
                          />
                        </div>
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-neutral-400">
                            {t.shiftModal.personalSalesLabel} ({currencySymbol}):
                          </span>
                          <input
                            type="number"
                            placeholder="0"
                            value={personalSales || ''}
                            onChange={(e) => setPersonalSales(Number(e.target.value))}
                            className="w-32 bg-neutral-900 text-white px-2.5 py-1 rounded-lg border border-neutral-700 text-right font-mono"
                          />
                        </div>

                        <div className="pt-2 pb-0.5 border-t border-neutral-700/30">
                          <span className="text-[10px] font-bold text-blue-400 uppercase tracking-wider block">
                            {t.shiftModal.sharedPercentSection}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-neutral-400">{t.shiftModal.sharedPercentLabel}</span>
                          <input
                            type="number"
                            step="0.5"
                            value={sharedSalesPercent}
                            onChange={(e) => setSharedSalesPercent(Number(e.target.value))}
                            className="w-24 bg-neutral-900 text-white px-2.5 py-1 rounded-lg border border-neutral-700 text-right font-mono"
                          />
                        </div>
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-neutral-400">
                            {t.shiftModal.sharedSalesLabel} ({currencySymbol}):
                          </span>
                          <input
                            type="number"
                            placeholder="0"
                            value={sharedSales || ''}
                            onChange={(e) => setSharedSales(Number(e.target.value))}
                            className="w-32 bg-neutral-900 text-white px-2.5 py-1 rounded-lg border border-neutral-700 text-right font-mono"
                          />
                        </div>
                      </>
                    )}

                    {(rateType === 'fixed_shift' || rateType === 'combined') && (
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-neutral-400">
                          {t.shiftModal.flatRateLabel} ({currencySymbol}):
                        </span>
                        <input
                          type="number"
                          value={shiftFlatRate}
                          onChange={(e) => setShiftFlatRate(Number(e.target.value))}
                          className="w-28 bg-neutral-900 text-white px-2.5 py-1 rounded-lg border border-neutral-700 text-right font-mono"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Personal Tips Section matching Screen 2 */}
            <div className="bg-neutral-800/80 p-3.5 rounded-2xl border border-neutral-700/60">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs text-neutral-300 font-bold">
                  {t.shiftModal.tipsLabel} ({currencySymbol}):
                </span>
                {tips > 0 && (
                  <span className="text-xs font-mono font-bold text-emerald-400">
                    +{tips.toLocaleString(locale)} {currencySymbol}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setTips((prev) => prev + 500);
                  }}
                  className="py-2 rounded-xl bg-neutral-700 hover:bg-neutral-600 text-xs font-bold text-white transition active:scale-95"
                >
                  +500
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setTips((prev) => prev + 1000);
                  }}
                  className="py-2 rounded-xl bg-neutral-700 hover:bg-neutral-600 text-xs font-bold text-white transition active:scale-95"
                >
                  +1000
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setShowCustomTips(!showCustomTips);
                  }}
                  className={`py-2 rounded-xl text-xs font-bold transition active:scale-95 ${
                    showCustomTips || (tips > 0 && tips !== 500 && tips !== 1000)
                      ? 'bg-emerald-600 text-white'
                      : 'bg-neutral-700 hover:bg-neutral-600 text-neutral-200'
                  }`}
                >
                  {t.shiftModal.tipsManualBtn}
                </button>
              </div>

              {showCustomTips && (
                <div className="mt-2.5 flex items-center gap-2">
                  <input
                    type="number"
                    placeholder={t.shiftModal.tipsInputPlaceholder}
                    value={tips || ''}
                    onChange={(e) => setTips(Number(e.target.value))}
                    className="flex-1 bg-neutral-900 border border-neutral-700 text-white rounded-xl px-3 py-2 text-xs font-mono"
                  />
                  {tips > 0 && (
                    <button
                      type="button"
                      onClick={() => setTips(0)}
                      className="px-2.5 py-2 text-xs text-rose-400 hover:text-rose-300 font-semibold"
                    >
                      {t.shiftModal.tipsResetBtn}
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Calculated earnings preview with detailed breakdown */}
            <div className="p-3.5 bg-emerald-950/40 rounded-2xl border border-emerald-800/40 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-1.5 text-emerald-300 font-semibold">
                  <DollarSign className="w-4 h-4" />
                  <span>{t.shiftModal.breakdownTitle}</span>
                </div>
                <span className="text-lg font-extrabold text-emerald-400 font-mono">
                  {breakdown.totalEarned.toLocaleString(locale)} {currencySymbol}
                </span>
              </div>

              {/* Component breakdown list */}
              <div className="bg-neutral-900/60 p-2.5 rounded-xl border border-emerald-900/40 space-y-1 text-[11px] font-mono">
                {breakdown.baseEarned > 0 && (
                  <div className="flex items-center justify-between text-neutral-300">
                    <span>
                      {rateType === 'hourly' &&
                        `${t.shiftModal.basePrefix} (${hoursWorked}${t.common.hoursShort} × ${hourlyRate}${currencySymbol}):`}
                      {rateType === 'fixed_shift' && t.shiftModal.flatPrefix}
                      {rateType === 'combined' && t.shiftModal.combinedPrefix}
                    </span>
                    <span className="text-white font-semibold">
                      {breakdown.baseEarned.toLocaleString(locale)} {currencySymbol}
                    </span>
                  </div>
                )}

                {breakdown.personalPercentEarned > 0 && (
                  <div className="flex items-center justify-between text-emerald-300">
                    <span>
                      {t.shiftModal.personalPctLinePrefix} ({salesPercent}% {t.rates.ofWord}{' '}
                      {personalSales.toLocaleString(locale)}
                      {currencySymbol}):
                    </span>
                    <span className="font-semibold">
                      +{breakdown.personalPercentEarned.toLocaleString(locale)} {currencySymbol}
                    </span>
                  </div>
                )}

                {breakdown.sharedPercentEarned > 0 && (
                  <div className="flex items-center justify-between text-blue-300">
                    <span>
                      {t.shiftModal.sharedPctLinePrefix} ({sharedSalesPercent}% {t.rates.ofWord}{' '}
                      {sharedSales.toLocaleString(locale)}
                      {currencySymbol}):
                    </span>
                    <span className="font-semibold">
                      +{breakdown.sharedPercentEarned.toLocaleString(locale)} {currencySymbol}
                    </span>
                  </div>
                )}

                {tips > 0 && (
                  <div className="flex items-center justify-between text-amber-300">
                    <span>{t.shiftModal.tipsLabel}:</span>
                    <span className="font-semibold">
                      +{tips.toLocaleString(locale)} {currencySymbol}
                    </span>
                  </div>
                )}

                <div className="pt-1 mt-1 border-t border-neutral-700/50 text-[10px] text-neutral-400 font-sans">
                  <span className="font-semibold text-neutral-300">{t.shiftModal.formulaLabel} </span>
                  {breakdown.formulaText}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="my-8 text-center p-6 bg-neutral-800/40 rounded-2xl border border-neutral-700/40">
            <div className="text-3xl mb-2">🏖</div>
            <div className="text-sm font-bold text-neutral-200">{t.shiftModal.dayOffTitle}</div>
            <div className="text-xs text-neutral-400 mt-1 max-w-xs mx-auto">
              {t.shiftModal.dayOffHint}
            </div>
          </div>
        )}

        {/* Shift Swap Action if shift exists */}
        {existingShift && !isDayOff && (
          <div className="mt-4 pt-3 border-t border-neutral-800">
            {!isSeekingSwap ? (
              <div>
                {!showSwapPrompt ? (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setShowSwapPrompt(true);
                    }}
                    className="w-full py-2 px-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-300 hover:bg-amber-500/25 text-xs font-bold flex items-center justify-center gap-2 transition"
                  >
                    <Repeat className="w-4 h-4 text-amber-400" />
                    <span>{t.shiftModal.swapRequestBtn}</span>
                  </button>
                ) : (
                  <div className="p-3 rounded-xl bg-amber-950/40 border border-amber-600/50 space-y-2">
                    <span className="text-xs text-amber-300 font-semibold block">
                      {t.shiftModal.swapReasonLabel}
                    </span>
                    <input
                      type="text"
                      placeholder={t.shiftModal.swapReasonPlaceholder}
                      value={swapNote}
                      onChange={(e) => setSwapNote(e.target.value)}
                      className="w-full bg-neutral-900 border border-amber-600/40 text-white rounded-lg p-2 text-xs"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          setSaveError('');
                          try {
                            await onSwapAction(existingShift.id, 'request', swapNote);
                            setShowSwapPrompt(false);
                            onClose();
                          } catch (err: any) {
                            triggerHaptic('error');
                            setSaveError(err?.message || t.shiftModal.errorSwapping);
                          }
                        }}
                        className="flex-1 py-1.5 bg-amber-500 text-black font-bold text-xs rounded-lg hover:bg-amber-400 transition"
                      >
                        {t.shiftModal.putOnSwapBtn}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowSwapPrompt(false)}
                        className="px-3 py-1.5 text-xs text-neutral-400 hover:text-white"
                      >
                        {t.common.cancel}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-amber-950/50 border border-amber-500/60 flex items-center justify-between">
                <div className="text-xs text-amber-300">
                  <span className="font-bold">{t.shiftModal.swapOnMarketTitle}</span>
                  <div className="text-[11px] text-amber-400/80">{t.shiftModal.swapOnMarketStatus}</div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    setSaveError('');
                    try {
                      await onSwapAction(existingShift.id, 'cancel');
                      onClose();
                    } catch (err: any) {
                      triggerHaptic('error');
                      setSaveError(err?.message || t.shiftModal.errorCancelSwap);
                    }
                  }}
                  className="px-3 py-1.5 bg-neutral-800 text-amber-300 text-xs font-semibold rounded-lg hover:bg-neutral-700 transition"
                >
                  {t.shiftModal.cancelSwapBtn}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Primary Action Button */}
        <div className="mt-5 space-y-2">
          {saveError && (
            <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-500/50 text-rose-200 text-xs font-semibold whitespace-pre-line break-words">
              {saveError}
            </div>
          )}

          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving || (isSuperadmin && !selectedEmployee && !existingShift)}
            className="w-full py-3.5 rounded-2xl bg-[#10B981] hover:bg-emerald-600 disabled:opacity-50 active:scale-[0.99] text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/30 transition cursor-pointer"
          >
            <CheckCircle2 className="w-5 h-5" />
            <span>{isSaving ? t.common.saving : t.shiftModal.saveBtn}</span>
          </button>

          {existingShift && (
            <button
              type="button"
              onClick={async () => {
                setSaveError('');
                try {
                  triggerHaptic('warning');
                  await onDelete(existingShift.id);
                  onClose();
                } catch (err: any) {
                  triggerHaptic('error');
                  setSaveError(err?.message || t.shiftModal.errorDeleting);
                }
              }}
              className="w-full py-2 text-xs font-semibold text-rose-400 hover:text-rose-300 flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> {t.shiftModal.deleteBtn}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
