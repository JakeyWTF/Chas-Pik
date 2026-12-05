import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  Building2,
  Users,
  CalendarDays,
  Search,
  RefreshCw,
  Copy,
  Check,
  ArrowRight,
  LogOut,
  Clock,
  Pencil,
  KeyRound,
  Lock,
  UserCog,
  X,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Wallet,
  Plus,
  Trash2,
} from 'lucide-react';
import { triggerHaptic } from '../lib/telegram';
import { CurrencyCode, PlannedShift, PointOverview, RateType, Shift, SuperadminShiftEntry, User } from '../types';
import {
  fetchAllPointsForSuperadmin,
  updatePointBySuperadmin,
  deletePointBySuperadmin,
  fetchAllUsersForSuperadmin,
  updateUserBySuperadmin,
  fetchAllShiftsForSuperadmin,
  saveActualShiftToSupabase,
  savePlannedShiftToSupabase,
  deleteShiftInSupabase,
  swapShiftInSupabase,
} from '../services/supabaseService';
import {
  SUPPORTED_CURRENCIES,
  normalizeCurrency,
  getCurrencySymbol,
  getCurrencySelectLabel,
} from '../lib/currency';
import { useLanguage } from '../contexts/LanguageContext';
import { pluralize } from '../lib/i18n';
import { ShiftModal } from './ShiftModal';
import { PlannedShiftModal } from './PlannedShiftModal';
import { PlannedShiftSavePayload } from './TeamScheduleTab';

export type { PointOverview };

interface SuperadminPanelProps {
  onSelectPoint: (point: { id: string; code: string; name: string }) => void;
  onPointUpdated?: (point: { id: string; code: string; name: string }) => void;
  onPointDeleted?: (point: { id: string; code: string; name: string }) => void;
  onUserUpdated?: (user: User) => void;
  onShiftsUpdated?: () => void;
  onLogout: () => void;
  currentPointCode?: string;
  onClose?: () => void;
}

export const SuperadminPanel: React.FC<SuperadminPanelProps> = ({
  onSelectPoint,
  onPointUpdated,
  onPointDeleted,
  onUserUpdated,
  onShiftsUpdated,
  onLogout,
  currentPointCode,
  onClose,
}) => {
  const { lang, locale, t } = useLanguage();
  const [activeSection, setActiveSection] = useState<'points' | 'users' | 'shifts'>('points');

  const getRateTypeLabels = (symbol: string): Record<RateType, string> => ({
    hourly: `${t.superadmin.rateTypeHourlyPrefix} (${symbol}${t.common.perHourShort})`,
    fixed_shift: t.superadmin.rateTypeFixedLabel,
    percent: t.superadmin.rateTypePercentLabel,
    combined: t.superadmin.rateTypeCombinedLabel,
  });

  // Points state
  const [points, setPoints] = useState<PointOverview[]>([]);
  const [isLoadingPoints, setIsLoadingPoints] = useState(true);
  const [pointSearchQuery, setPointSearchQuery] = useState('');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Users state
  const [users, setUsers] = useState<User[]>([]);
  const [isLoadingUsers, setIsLoadingUsers] = useState(true);
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [selectedPointFilter, setSelectedPointFilter] = useState<string>('ALL');

  // Shifts state
  const nowDate = new Date();
  const defaultMonthStr = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}`;
  const defaultTodayStr = `${defaultMonthStr}-${String(nowDate.getDate()).padStart(2, '0')}`;
  const [shiftMonth, setShiftMonth] = useState<string>(defaultMonthStr);
  const [shifts, setShifts] = useState<SuperadminShiftEntry[]>([]);
  const [isLoadingShifts, setIsLoadingShifts] = useState(false);
  const [shiftPointFilter, setShiftPointFilter] = useState<string>('ALL');
  const [shiftUserFilter, setShiftUserFilter] = useState<string>('ALL');
  const [shiftTypeFilter, setShiftTypeFilter] = useState<'ALL' | 'actual' | 'planned'>('ALL');
  const [shiftSearchQuery, setShiftSearchQuery] = useState<string>('');
  const [deletingShiftId, setDeletingShiftId] = useState<string | null>(null);

  // Shift editor modals state inside Superadmin panel
  const [actualModalState, setActualModalState] = useState<{
    open: boolean;
    pointCode: string;
    dateStr: string;
    existingShift?: Shift;
    initialUserId?: string;
  }>({ open: false, pointCode: '', dateStr: defaultTodayStr });

  const [plannedModalState, setPlannedModalState] = useState<{
    open: boolean;
    pointCode: string;
    dateStr: string;
    existingPlannedShift?: PlannedShift;
    initialUserId?: string;
  }>({ open: false, pointCode: '', dateStr: defaultTodayStr });

  // General error & toast
  const [error, setError] = useState('');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Edit Point Modal state
  const [editingPoint, setEditingPoint] = useState<PointOverview | null>(null);
  const [editPointName, setEditPointName] = useState('');
  const [editPointCode, setEditPointCode] = useState('');
  const [editPointPin, setEditPointPin] = useState('');
  const [editPointError, setEditPointError] = useState('');
  const [isSavingPoint, setIsSavingPoint] = useState(false);

  // Delete Point Confirmation Modal state
  const [deletingPoint, setDeletingPoint] = useState<PointOverview | null>(null);
  const [isDeletingPoint, setIsDeletingPoint] = useState(false);
  const [deletePointError, setDeletePointError] = useState('');

  // Edit User Modal state
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [editUserName, setEditUserName] = useState('');
  const [editUserLogin, setEditUserLogin] = useState('');
  const [editUserNewPassword, setEditUserNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [editUserRoleTitle, setEditUserRoleTitle] = useState('');
  const [editUserCurrency, setEditUserCurrency] = useState<CurrencyCode>('RUB');
  const [editUserRateType, setEditUserRateType] = useState<RateType>('hourly');
  const [editUserHourlyRate, setEditUserHourlyRate] = useState<string>('350');
  const [editUserFlatRate, setEditUserFlatRate] = useState<string>('0');
  const [editUserSalesPercent, setEditUserSalesPercent] = useState<string>('0');
  const [editUserSharedPercent, setEditUserSharedPercent] = useState<string>('0');
  const [editUserError, setEditUserError] = useState('');
  const [isSavingUser, setIsSavingUser] = useState(false);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3800);
  }, []);

  const loadPoints = useCallback(async () => {
    setIsLoadingPoints(true);
    setError('');
    try {
      const data = await fetchAllPointsForSuperadmin();
      setPoints(data);
    } catch (err: any) {
      console.error(err);
      setError(err.message || t.superadmin.loadPointsError);
      triggerHaptic('error');
    } finally {
      setIsLoadingPoints(false);
    }
  }, [t]);

  const loadUsers = useCallback(async () => {
    setIsLoadingUsers(true);
    setError('');
    try {
      const data = await fetchAllUsersForSuperadmin('ALL');
      setUsers(data);
    } catch (err: any) {
      console.error(err);
      setError(err.message || t.superadmin.loadUsersError);
      triggerHaptic('error');
    } finally {
      setIsLoadingUsers(false);
    }
  }, [t]);

  const loadShifts = useCallback(
    async (monthOverride?: string) => {
      setIsLoadingShifts(true);
      setError('');
      try {
        const data = await fetchAllShiftsForSuperadmin({
          month: monthOverride ?? shiftMonth,
        });
        setShifts(data);
      } catch (err: any) {
        console.error(err);
        setError(err.message || t.superadmin.loadShiftsError);
        triggerHaptic('error');
      } finally {
        setIsLoadingShifts(false);
      }
    },
    [shiftMonth, t]
  );

  useEffect(() => {
    loadPoints();
    loadUsers();
  }, [loadPoints, loadUsers]);

  useEffect(() => {
    loadShifts(shiftMonth);
  }, [shiftMonth, loadShifts]);

  const handleCopyCode = (code: string, e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    triggerHaptic('light');
    showToast('success', `${t.superadmin.codeCopiedToastPrefix} ${code} ${t.superadmin.codeCopiedToastSuffix}`);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const handlePointClick = (point: PointOverview) => {
    triggerHaptic('medium');
    localStorage.setItem('point_id', point.id);
    onSelectPoint({
      id: point.id,
      code: point.code,
      name: point.name,
    });
  };

  const openEditPointModal = (point: PointOverview, e: React.MouseEvent) => {
    e.stopPropagation();
    triggerHaptic('light');
    setEditingPoint(point);
    setEditPointName(point.name);
    setEditPointCode(point.code);
    setEditPointPin(point.pin || '');
    setEditPointError('');
  };

  const handleSavePointEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPoint) return;
    setEditPointError('');
    setIsSavingPoint(true);
    triggerHaptic('medium');

    try {
      const updated = await updatePointBySuperadmin({
        pointId: editingPoint.id,
        name: editPointName,
        code: editPointCode,
        pin: editPointPin,
      });

      triggerHaptic('success');
      setEditingPoint(null);
      await Promise.all([loadPoints(), loadUsers()]);
      if (onPointUpdated) {
        onPointUpdated({ id: updated.id, code: updated.code, name: updated.name });
      }
      showToast(
        'success',
        `${t.superadmin.pointUpdatedToastPrefix} «${updated.name}» (${updated.code}) ${t.superadmin.pointUpdatedToastSuffix}`
      );
    } catch (err: any) {
      triggerHaptic('error');
      setEditPointError(err.message || t.superadmin.savePointError);
    } finally {
      setIsSavingPoint(false);
    }
  };

  const openDeletePointModal = (point: PointOverview, e?: React.MouseEvent) => {
    e?.stopPropagation();
    triggerHaptic('light');
    setDeletePointError('');
    setDeletingPoint(point);
  };

  const handleConfirmDeletePoint = async () => {
    if (!deletingPoint || isDeletingPoint) return;
    setDeletePointError('');
    setIsDeletingPoint(true);
    triggerHaptic('medium');

    try {
      const deleted = await deletePointBySuperadmin(deletingPoint.id);
      triggerHaptic('success');
      setDeletingPoint(null);
      if (editingPoint?.id === deleted.id) {
        setEditingPoint(null);
      }
      if (selectedPointFilter.toUpperCase() === deleted.code.toUpperCase()) {
        setSelectedPointFilter('ALL');
      }
      if (shiftPointFilter.toUpperCase() === deleted.code.toUpperCase()) {
        setShiftPointFilter('ALL');
        setShiftUserFilter('ALL');
      }
      await Promise.all([loadPoints(), loadUsers(), loadShifts(shiftMonth)]);
      if (onPointDeleted) {
        onPointDeleted(deleted);
      }
      showToast(
        'success',
        `${t.superadmin.pointDeletedToastPrefix} «${deleted.name}» (${deleted.code}) ${t.superadmin.pointDeletedToastSuffix}`
      );
    } catch (err: any) {
      triggerHaptic('error');
      setDeletePointError(err?.message || t.superadmin.deletePointError);
    } finally {
      setIsDeletingPoint(false);
    }
  };

  const openPointEmployeesTab = (point: PointOverview, e: React.MouseEvent) => {
    e.stopPropagation();
    triggerHaptic('light');
    setSelectedPointFilter(point.code);
    setActiveSection('users');
  };

  const openPointShiftsTab = (point: PointOverview, e: React.MouseEvent) => {
    e.stopPropagation();
    triggerHaptic('light');
    setShiftPointFilter(point.code);
    setShiftUserFilter('ALL');
    setActiveSection('shifts');
  };

  const getEmployeesForPointCode = useCallback(
    (pointCode: string): User[] => {
      if (!pointCode || pointCode === 'ALL') return users;
      const upper = pointCode.toUpperCase();
      return users.filter(
        (u) =>
          (u.workplace_code || '').toUpperCase() === upper ||
          (u.raw_point_code || '').toUpperCase() === upper
      );
    },
    [users]
  );

  const buildVirtualSuperUserForPoint = useCallback(
    (pointCode: string): User => {
      const pt =
        points.find(
          (p) =>
            p.code.toUpperCase() === pointCode.toUpperCase() ||
            (p.raw_code || '').toUpperCase() === pointCode.toUpperCase()
        ) || points[0];
      return {
        id: `superadmin-${pt?.id || pointCode}`,
        tg_id: 'superadmin',
        username: 'Admin',
        name: t.auth.superadminTitle,
        role: 'superadmin',
        role_title: t.auth.superadminRole,
        workplace_id: pt?.id || pointCode,
        workplace_code: pt?.code || pointCode,
        workplace_name: pt?.name || pointCode,
        default_rate_type: 'hourly',
        hourly_rate: 0,
        shift_flat_rate: 0,
        sales_percent: 0,
        schedule_mode: 'weekly',
        fixed_pattern: '2/2',
        created_at: new Date().toISOString(),
        is_superadmin: true,
      };
    },
    [points, t.auth.superadminRole, t.auth.superadminTitle]
  );

  const resolveDefaultDateForShiftMonth = useCallback(() => {
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
    return todayStr.startsWith(shiftMonth) ? todayStr : `${shiftMonth}-01`;
  }, [shiftMonth]);

  const openQuickAddShiftForUser = (user: User) => {
    triggerHaptic('light');
    const pointCode = user.workplace_code || points[0]?.code || '';
    if (!pointCode) {
      showToast('error', t.superadmin.pickPointFirstHint);
      return;
    }
    setActualModalState({
      open: true,
      pointCode,
      dateStr: resolveDefaultDateForShiftMonth(),
      existingShift: undefined,
      initialUserId: user.id,
    });
  };

  const openUserShiftsTab = (user: User) => {
    triggerHaptic('light');
    setShiftPointFilter(user.workplace_code || 'ALL');
    setShiftUserFilter(user.id);
    setActiveSection('shifts');
  };

  const openCreateShiftFromTab = (kind: 'actual' | 'planned') => {
    triggerHaptic('light');
    const selectedUserObj =
      shiftUserFilter !== 'ALL' ? users.find((u) => u.id === shiftUserFilter) : undefined;
    const candidatePointCode =
      (shiftPointFilter !== 'ALL' ? shiftPointFilter : '') ||
      selectedUserObj?.workplace_code ||
      points.find((p) => getEmployeesForPointCode(p.code).length > 0)?.code ||
      points[0]?.code ||
      '';

    if (!candidatePointCode) {
      showToast('error', t.superadmin.pickPointFirstHint);
      return;
    }

    const pointEmployees = getEmployeesForPointCode(candidatePointCode);
    if (pointEmployees.length === 0) {
      showToast('error', t.superadmin.noEmployeesInPointHint);
      return;
    }

    const targetDate = resolveDefaultDateForShiftMonth();
    const initialUser =
      shiftUserFilter !== 'ALL' && pointEmployees.some((e) => e.id === shiftUserFilter)
        ? shiftUserFilter
        : pointEmployees[0]?.id;

    if (kind === 'actual') {
      setActualModalState({
        open: true,
        pointCode: candidatePointCode,
        dateStr: targetDate,
        existingShift: undefined,
        initialUserId: initialUser,
      });
    } else {
      setPlannedModalState({
        open: true,
        pointCode: candidatePointCode,
        dateStr: targetDate,
        existingPlannedShift: undefined,
        initialUserId: initialUser,
      });
    }
  };

  const openEditShiftEntry = (entry: SuperadminShiftEntry) => {
    triggerHaptic('light');
    if (entry.kind === 'actual' && entry.actualShift) {
      setActualModalState({
        open: true,
        pointCode: entry.point_code,
        dateStr: entry.date,
        existingShift: entry.actualShift,
        initialUserId: entry.user_id,
      });
    } else if (entry.kind === 'planned' && entry.plannedShift) {
      setPlannedModalState({
        open: true,
        pointCode: entry.point_code,
        dateStr: entry.date,
        existingPlannedShift: entry.plannedShift,
        initialUserId: entry.user_id,
      });
    }
  };

  const handleSaveSuperadminActualShift = async (shiftData: any) => {
    const pointCode = shiftData.point_code || actualModalState.pointCode;
    const pointEmployees = getEmployeesForPointCode(pointCode);
    const targetMember =
      pointEmployees.find(
        (m) =>
          (shiftData.target_user_id && m.id === shiftData.target_user_id) ||
          (shiftData.target_username &&
            m.username?.toLowerCase() === String(shiftData.target_username).toLowerCase())
      ) ||
      users.find(
        (m) =>
          (shiftData.target_user_id && m.id === shiftData.target_user_id) ||
          (shiftData.target_username &&
            m.username?.toLowerCase() === String(shiftData.target_username).toLowerCase())
      );

    if (!targetMember && !shiftData.target_username) {
      throw new Error(t.errors.userNotFound);
    }

    await saveActualShiftToSupabase({
      shift_id: shiftData.shift_id,
      point_code: pointCode,
      user_id: targetMember?.id || shiftData.target_user_id || '',
      username: targetMember?.username || shiftData.target_username || '',
      date: shiftData.date,
      start_time: shiftData.start_time || '12:00',
      end_time: shiftData.end_time || '00:00',
      rate_type: shiftData.rate_type || targetMember?.default_rate_type || 'hourly',
      hourly_rate:
        shiftData.hourly_rate !== undefined && shiftData.hourly_rate !== null
          ? Number(shiftData.hourly_rate)
          : targetMember?.hourly_rate ?? 350,
      shift_flat_rate: Number(shiftData.shift_flat_rate) ?? targetMember?.shift_flat_rate ?? 0,
      sales_percent: Number(shiftData.sales_percent) ?? targetMember?.sales_percent ?? 0,
      personal_sales: Number(shiftData.personal_sales) || 0,
      shared_sales_percent:
        Number(shiftData.shared_sales_percent) ?? targetMember?.shared_sales_percent ?? 0,
      shared_sales: Number(shiftData.shared_sales) || 0,
      tips: Number(shiftData.tips) || 0,
      comment: shiftData.comment,
      is_day_off: shiftData.is_day_off ? 1 : 0,
      currency: shiftData.currency || targetMember?.currency,
    });

    await Promise.all([loadShifts(shiftMonth), loadPoints()]);
    onShiftsUpdated?.();
    showToast('success', t.superadmin.shiftSavedToast);
  };

  const handleSaveSuperadminPlannedShift = async (planData: PlannedShiftSavePayload) => {
    const pointCode = plannedModalState.pointCode;
    const pointEmployees = getEmployeesForPointCode(pointCode);
    const targetMember =
      pointEmployees.find(
        (m) => m.id === planData.target_user_id || m.username === planData.target_user_id
      ) ||
      users.find(
        (m) => m.id === planData.target_user_id || m.username === planData.target_user_id
      );

    if (!targetMember) {
      throw new Error(t.errors.userNotFound);
    }

    await savePlannedShiftToSupabase({
      shift_id: planData.shift_id,
      point_code: pointCode,
      user_id: targetMember.id,
      username: targetMember.username || targetMember.name,
      date: planData.date,
      start_time: planData.start_time || '12:00',
      end_time: planData.end_time || '00:00',
      hourly_rate: planData.hourly_rate ?? targetMember.hourly_rate ?? 350,
      shift_flat_rate: planData.shift_flat_rate ?? targetMember.shift_flat_rate ?? 0,
      sales_percent: planData.sales_percent ?? targetMember.sales_percent ?? 0,
      shared_sales_percent:
        planData.shared_sales_percent ?? targetMember.shared_sales_percent ?? 0,
      rate_type: planData.rate_type ?? targetMember.default_rate_type ?? 'hourly',
      planned_earned: planData.planned_earned,
      schedule_type: planData.schedule_type || 'weekly',
      is_day_off: planData.is_day_off,
      comment: planData.comment,
    });

    await Promise.all([loadShifts(shiftMonth), loadPoints()]);
    onShiftsUpdated?.();
    showToast('success', t.superadmin.shiftSavedToast);
  };

  const handleDeleteSuperadminShift = async (shiftId: string) => {
    setDeletingShiftId(shiftId);
    try {
      await deleteShiftInSupabase(shiftId);
      triggerHaptic('success');
      await Promise.all([loadShifts(shiftMonth), loadPoints()]);
      onShiftsUpdated?.();
      showToast('success', t.superadmin.shiftDeletedToast);
    } catch (err: any) {
      triggerHaptic('error');
      showToast('error', err.message || t.errors.actionDeleteShift);
      throw err;
    } finally {
      setDeletingShiftId(null);
    }
  };

  const handleSuperadminSwapAction = async (
    shiftId: string,
    action: 'request' | 'cancel'
  ) => {
    await swapShiftInSupabase(shiftId, action, {
      id: 'superadmin',
      username: 'Admin',
    });
    await Promise.all([loadShifts(shiftMonth), loadPoints()]);
    onShiftsUpdated?.();
  };

  const openEditUserModal = (user: User) => {
    triggerHaptic('light');
    setEditingUser(user);
    setEditUserName(user.name || '');
    setEditUserLogin(user.username || '');
    setEditUserNewPassword('');
    setShowNewPassword(false);
    setEditUserRoleTitle(user.role_title || t.common.employee);
    setEditUserCurrency(normalizeCurrency(user.currency));
    setEditUserRateType(user.default_rate_type || 'hourly');
    setEditUserHourlyRate(String(user.hourly_rate ?? 350));
    setEditUserFlatRate(String(user.shift_flat_rate ?? 0));
    setEditUserSalesPercent(String(user.sales_percent ?? 0));
    setEditUserSharedPercent(String(user.shared_sales_percent ?? 0));
    setEditUserError('');
  };

  const handleSaveUserEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setEditUserError('');
    setIsSavingUser(true);
    triggerHaptic('medium');

    try {
      const updated = await updateUserBySuperadmin({
        userId: editingUser.id,
        name: editUserName,
        username: editUserLogin,
        newPassword: editUserNewPassword.trim() || undefined,
        role_title: editUserRoleTitle,
        currency: editUserCurrency,
        default_rate_type: editUserRateType,
        hourly_rate: Number(editUserHourlyRate) || 0,
        shift_flat_rate: Number(editUserFlatRate) || 0,
        sales_percent: Number(editUserSalesPercent) || 0,
        shared_sales_percent: Number(editUserSharedPercent) || 0,
      });

      triggerHaptic('success');
      setEditingUser(null);
      await Promise.all([loadUsers(), loadPoints()]);
      if (onUserUpdated) {
        onUserUpdated(updated);
      }
      showToast(
        'success',
        editUserNewPassword.trim()
          ? `${t.superadmin.userSavedWithPasswordPrefix} «${updated.name}» ${t.superadmin.userSavedWithPasswordSuffix}`
          : `${t.superadmin.userSavedPrefix} «${updated.name}» ${t.superadmin.userSavedSuffix}`
      );
    } catch (err: any) {
      triggerHaptic('error');
      const msg = err.message || t.superadmin.saveUserError;
      setEditUserError(msg);
      showToast('error', msg);
    } finally {
      setIsSavingUser(false);
    }
  };

  const filteredPoints = points.filter((p) => {
    const q = pointSearchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.code.toLowerCase().includes(q) ||
      (p.pin || '').toLowerCase().includes(q) ||
      p.id.toLowerCase().includes(q)
    );
  });

  const filteredUsers = users.filter((u) => {
    const matchesPoint =
      selectedPointFilter === 'ALL' ||
      u.workplace_code === selectedPointFilter ||
      u.raw_point_code === selectedPointFilter;
    if (!matchesPoint) return false;

    const q = userSearchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      (u.name || '').toLowerCase().includes(q) ||
      (u.username || '').toLowerCase().includes(q) ||
      (u.role_title || '').toLowerCase().includes(q) ||
      (u.workplace_name || '').toLowerCase().includes(q) ||
      (u.workplace_code || '').toLowerCase().includes(q)
    );
  });

  const shiftPointFilterMembers = getEmployeesForPointCode(shiftPointFilter);

  const filteredShifts = shifts.filter((entry) => {
    if (shiftPointFilter !== 'ALL') {
      const upper = shiftPointFilter.toUpperCase();
      if (entry.point_code.toUpperCase() !== upper && entry.point_id.toUpperCase() !== upper) {
        return false;
      }
    }
    if (shiftUserFilter !== 'ALL') {
      const selectedU = users.find((u) => u.id === shiftUserFilter);
      const matchesSelectedUser =
        entry.user_id === shiftUserFilter ||
        (selectedU?.username &&
          entry.username.toLowerCase() === selectedU.username.toLowerCase());
      if (!matchesSelectedUser) return false;
    }
    if (shiftTypeFilter !== 'ALL' && entry.kind !== shiftTypeFilter) {
      return false;
    }
    const q = shiftSearchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      entry.employee_name.toLowerCase().includes(q) ||
      entry.username.toLowerCase().includes(q) ||
      entry.point_name.toLowerCase().includes(q) ||
      entry.point_code.toLowerCase().includes(q) ||
      entry.date.includes(q)
    );
  });

  const totalFilteredShiftHours = Number(
    filteredShifts.reduce((acc, s) => acc + (s.hours_worked || 0), 0).toFixed(1)
  );

  const formatDate = (dateStr: string) => {
    if (!dateStr) return '';
    try {
      const d = new Date(dateStr);
      return d.toLocaleDateString(locale, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return dateStr.slice(0, 10);
    }
  };

  const formatRateSummary = (u: User) => {
    const sym = getCurrencySymbol(u.currency);
    const rt = u.default_rate_type || 'hourly';
    if (rt === 'hourly') return `${u.hourly_rate} ${sym}${t.common.perHourShort}`;
    if (rt === 'fixed_shift') return `${t.rates.flatShort} ${u.shift_flat_rate} ${sym}`;
    if (rt === 'percent') {
      const parts: string[] = [];
      if (u.sales_percent) parts.push(`${u.sales_percent}% ${t.rates.fromSalesWord}`);
      if (u.shared_sales_percent) parts.push(`${u.shared_sales_percent}% ${t.rates.fromSharedWord}`);
      return parts.length > 0 ? parts.join(' + ') : t.superadmin.ratePercentFallback;
    }
    const parts: string[] = [];
    if (u.hourly_rate) parts.push(`${u.hourly_rate} ${sym}${t.common.perHourShort}`);
    if (u.shift_flat_rate) parts.push(`${t.rates.flatShort} ${u.shift_flat_rate} ${sym}`);
    if (u.sales_percent) parts.push(`${u.sales_percent}%`);
    if (u.shared_sales_percent) parts.push(`${u.shared_sales_percent}% ${t.superadmin.rateSharedShort}`);
    return parts.join(' + ') || t.superadmin.rateComboFallback;
  };

  const editUserCurrencySymbol = getCurrencySymbol(editUserCurrency);
  const rateTypeLabels = getRateTypeLabels(editUserCurrencySymbol);

  return (
    <div className="min-h-screen w-full max-w-full box-border overflow-x-hidden bg-slate-50 dark:bg-neutral-950 text-slate-900 dark:text-neutral-100 flex flex-col font-sans transition-colors selection:bg-purple-500 selection:text-white">
      {/* Top Superadmin Control Bar */}
      <header className="sticky top-0 z-30 w-full max-w-full box-border overflow-hidden bg-gradient-to-r from-purple-950 via-indigo-950 to-slate-900 text-white shadow-xl border-b border-purple-500/30">
        <div className="w-full max-w-4xl mx-auto px-3.5 py-3 sm:px-6 sm:py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 box-border">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-tr from-amber-400 to-purple-400 text-purple-950 flex items-center justify-center shadow-lg shadow-purple-500/20 font-extrabold flex-shrink-0">
              <ShieldCheck className="w-5 h-5 sm:w-6 sm:h-6 text-purple-950" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-sm sm:text-base font-extrabold tracking-tight font-sans truncate">
                  {t.superadmin.panelTitle}
                </h1>
                <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 font-mono font-black text-[9px] uppercase tracking-wider flex-shrink-0">
                  ADMIN • SUPERADMIN
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-purple-200/80 truncate">
                {t.superadmin.panelSubtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end flex-shrink-0 flex-wrap">
            {currentPointCode && onClose && (
              <button
                type="button"
                onClick={onClose}
                className="flex-1 sm:flex-initial px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 active:scale-95 text-xs font-bold text-white transition flex items-center justify-center gap-1.5 cursor-pointer border border-white/10 touch-manipulation"
              >
                <span>{t.superadmin.toCurrentPointBtn}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                triggerHaptic('medium');
                onLogout();
              }}
              className="px-3.5 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/30 text-rose-200 text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 touch-manipulation"
              title={t.superadmin.logoutTitle}
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{t.superadmin.logoutBtn}</span>
            </button>
          </div>
        </div>

        {/* Section Switch Tabs: Points vs Users vs Shifts */}
        <div className="w-full max-w-4xl mx-auto px-3.5 sm:px-6 pb-2.5 flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setActiveSection('points');
            }}
            className={`flex-1 sm:flex-initial px-3 py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition cursor-pointer ${
              activeSection === 'points'
                ? 'bg-white text-purple-950 shadow-md'
                : 'bg-white/10 text-purple-100 hover:bg-white/15 border border-white/10'
            }`}
          >
            <Building2 className="w-3.5 h-3.5 flex-shrink-0" />
            <span className="truncate">
              {t.superadmin.tabPoints} ({points.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setActiveSection('users');
            }}
            className={`flex-1 sm:flex-initial px-3 py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition cursor-pointer ${
              activeSection === 'users'
                ? 'bg-white text-purple-950 shadow-md'
                : 'bg-white/10 text-purple-100 hover:bg-white/15 border border-white/10'
            }`}
          >
            <UserCog className="w-3.5 h-3.5 flex-shrink-0" />
            <span className="truncate">
              {t.superadmin.tabUsers} ({users.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setActiveSection('shifts');
            }}
            className={`flex-1 sm:flex-initial px-3 py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition cursor-pointer ${
              activeSection === 'shifts'
                ? 'bg-white text-purple-950 shadow-md'
                : 'bg-white/10 text-purple-100 hover:bg-white/15 border border-white/10'
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5 flex-shrink-0" />
            <span className="truncate">
              {t.superadmin.tabShifts} ({shifts.length})
            </span>
          </button>
        </div>
      </header>

      {/* Main Scrollable Container */}
      <main className="w-full max-w-4xl mx-auto flex-1 p-3.5 sm:p-6 pb-24 space-y-4 box-border overflow-x-hidden">
        {error && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 text-xs text-center font-semibold">
            {error}
          </div>
        )}

        {activeSection === 'points' ? (
          <>
            {/* Points Overview Header & Search */}
            <div className="p-3.5 sm:p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-purple-100 dark:border-purple-950/60 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 box-border">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-purple-100 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400 flex items-center justify-center flex-shrink-0">
                  <Building2 className="w-5 h-5 sm:w-6 sm:h-6" />
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-purple-600 dark:text-purple-400">
                    {t.superadmin.pointsSectionTitle}
                  </div>
                  <div className="text-xl sm:text-2xl font-extrabold font-sans text-gray-900 dark:text-white flex items-center gap-2 flex-wrap">
                    <span>
                      {points.length}{' '}
                      {pluralize(lang, points.length, {
                        ruOne: t.plurals.pointOne,
                        ruFew: t.plurals.pointFew,
                        ruMany: t.plurals.pointMany,
                        enOne: t.plurals.pointOne,
                        enMany: t.plurals.pointMany,
                      })}
                    </span>
                    <span className="text-[10px] sm:text-xs font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800 flex-shrink-0">
                      Supabase Sync
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <div className="relative flex-1 sm:w-64 min-w-0">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    placeholder={t.superadmin.searchPointsPlaceholder}
                    value={pointSearchQuery}
                    onChange={(e) => setPointSearchQuery(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-gray-200 dark:border-neutral-800 bg-gray-50 dark:bg-neutral-800/80 text-xs font-medium text-gray-900 dark:text-white focus:ring-2 focus:ring-purple-500 outline-none box-border"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    loadPoints();
                    loadUsers();
                  }}
                  disabled={isLoadingPoints}
                  className="p-2 rounded-xl border border-gray-200 dark:border-neutral-800 bg-white dark:bg-neutral-800 text-gray-600 dark:text-gray-300 hover:text-purple-600 dark:hover:text-purple-400 transition cursor-pointer flex-shrink-0 active:scale-95"
                  title={t.superadmin.refreshBtn}
                >
                  <RefreshCw className={`w-4 h-4 ${isLoadingPoints ? 'animate-spin text-purple-500' : ''}`} />
                </button>
              </div>
            </div>

            {isLoadingPoints && points.length === 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 py-6">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-gray-100 dark:border-neutral-800 animate-pulse space-y-3"
                  >
                    <div className="h-5 bg-gray-200 dark:bg-neutral-800 rounded-lg w-2/3" />
                    <div className="h-4 bg-gray-100 dark:bg-neutral-800/50 rounded w-1/3" />
                    <div className="h-8 bg-gray-100 dark:bg-neutral-800/40 rounded-xl" />
                  </div>
                ))}
              </div>
            ) : filteredPoints.length === 0 ? (
              <div className="p-8 sm:p-12 text-center bg-white dark:bg-neutral-900 rounded-2xl border border-gray-100 dark:border-neutral-800 space-y-3">
                <Building2 className="w-12 h-12 text-gray-300 dark:text-neutral-700 mx-auto" />
                <h3 className="text-base font-bold text-gray-800 dark:text-gray-200">
                  {pointSearchQuery ? t.superadmin.nothingFoundTitle : t.superadmin.noPointsCreatedTitle}
                </h3>
                <p className="text-xs text-gray-400 max-w-sm mx-auto">
                  {pointSearchQuery
                    ? `${t.superadmin.nothingFoundDescPrefix} «${pointSearchQuery}» ${t.superadmin.nothingFoundDescSuffix}`
                    : t.superadmin.noPointsInDbDesc}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 w-full box-border">
                {filteredPoints.map((point) => {
                  const isCurrent = currentPointCode === point.code;
                  return (
                    <div
                      key={point.id}
                      onClick={() => handlePointClick(point)}
                      className={`p-3.5 sm:p-5 rounded-2xl bg-white dark:bg-neutral-900 border ${
                        isCurrent
                          ? 'border-purple-500 ring-2 ring-purple-500/20'
                          : 'border-gray-200/80 dark:border-neutral-800 hover:border-purple-400 dark:hover:border-purple-600'
                      } transition-all duration-150 shadow-sm hover:shadow-md cursor-pointer group flex flex-col justify-between relative overflow-hidden box-border`}
                    >
                      {isCurrent && (
                        <div className="absolute top-0 right-0 bg-purple-600 text-white text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-bl-xl shadow z-10">
                          {t.superadmin.activePointRibbon}
                        </div>
                      )}

                      <div className="w-full min-w-0">
                        <div className="flex items-start justify-between gap-2 mb-2 pr-10">
                          <div className="min-w-0 flex-1">
                            <h3 className="text-sm sm:text-base font-extrabold text-gray-900 dark:text-white group-hover:text-purple-600 dark:group-hover:text-purple-400 transition font-sans flex items-center gap-1.5 min-w-0">
                              <Building2 className="w-4 h-4 text-purple-500 flex-shrink-0" />
                              <span className="truncate">{point.name}</span>
                            </h3>
                            <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                              <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-md bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200/60 dark:border-purple-800/40">
                                {point.code}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => handleCopyCode(point.code, e)}
                                className="text-gray-400 hover:text-purple-600 dark:hover:text-purple-400 transition p-1 cursor-pointer"
                                title={t.superadmin.copyCodeTitle}
                              >
                                {copiedCode === point.code ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/50 flex items-center gap-1">
                                <KeyRound className="w-3 h-3" />
                                <span>
                                  {t.superadmin.pointPinPrefix} {point.pin || '—'}
                                </span>
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 my-3">
                          <div className="p-2 sm:p-2.5 rounded-xl bg-gray-50 dark:bg-neutral-800/70 border border-gray-100 dark:border-neutral-800 flex items-center gap-2 min-w-0">
                            <Users className="w-4 h-4 text-blue-500 flex-shrink-0" />
                            <div className="min-w-0">
                              <div className="text-[10px] font-medium text-gray-400 uppercase truncate">
                                {t.superadmin.usersCardLabel}
                              </div>
                              <div className="text-xs font-bold text-gray-800 dark:text-gray-200 truncate">
                                {point.users_count}{' '}
                                {pluralize(lang, point.users_count, {
                                  ruOne: t.plurals.personOne,
                                  ruFew: t.plurals.personFew,
                                  ruMany: t.plurals.personMany,
                                  enOne: t.plurals.personOne,
                                  enMany: t.plurals.personMany,
                                })}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => openPointShiftsTab(point, e)}
                            className="p-2 sm:p-2.5 rounded-xl bg-gray-50 dark:bg-neutral-800/70 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 border border-gray-100 dark:border-neutral-800 hover:border-emerald-200 dark:hover:border-emerald-800 flex items-center gap-2 min-w-0 text-left transition cursor-pointer"
                            title={t.superadmin.shiftsSectionTitle}
                          >
                            <CalendarDays className="w-4 h-4 text-emerald-500 flex-shrink-0" />
                            <div className="min-w-0">
                              <div className="text-[10px] font-medium text-gray-400 uppercase truncate">
                                {t.superadmin.shiftsCardLabel}
                              </div>
                              <div className="text-xs font-bold text-gray-800 dark:text-gray-200 truncate">
                                {point.shifts_count}{' '}
                                {pluralize(lang, point.shifts_count, {
                                  ruOne: t.plurals.shiftOne,
                                  ruFew: t.plurals.shiftFew,
                                  ruMany: t.plurals.shiftMany,
                                  enOne: t.plurals.shiftOne,
                                  enMany: t.plurals.shiftMany,
                                })}
                              </div>
                            </div>
                          </button>
                        </div>
                      </div>

                      {/* Card Footer Actions */}
                      <div className="pt-2.5 border-t border-gray-100 dark:border-neutral-800/80 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] sm:text-[11px] text-gray-400 flex items-center gap-1 font-mono truncate">
                            <Clock className="w-3 h-3 text-gray-400 flex-shrink-0" />
                            {formatDate(point.created_at)}
                          </span>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => openEditPointModal(point, e)}
                              className="px-2.5 py-1.5 rounded-xl border border-purple-200 dark:border-purple-800/70 bg-purple-50 dark:bg-purple-950/50 hover:bg-purple-100 dark:hover:bg-purple-900/50 text-purple-700 dark:text-purple-300 text-[11px] font-bold flex items-center gap-1 transition cursor-pointer active:scale-95"
                              title={t.superadmin.editPointTitleAttr}
                            >
                              <Pencil className="w-3 h-3" />
                              <span>{t.superadmin.editPointShortBtn}</span>
                            </button>

                            <button
                              type="button"
                              onClick={(e) => openPointEmployeesTab(point, e)}
                              className="px-2.5 py-1.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 hover:bg-gray-100 dark:hover:bg-neutral-700 text-gray-700 dark:text-gray-200 text-[11px] font-bold flex items-center gap-1 transition cursor-pointer active:scale-95"
                              title={t.superadmin.editPointUsersTitleAttr}
                            >
                              <Users className="w-3 h-3" />
                              <span>{t.superadmin.peopleBtn}</span>
                            </button>

                            <button
                              type="button"
                              onClick={(e) => openDeletePointModal(point, e)}
                              className="p-1.5 rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-400 transition cursor-pointer active:scale-95"
                              title={t.superadmin.deletePointTitleAttr}
                              aria-label={t.superadmin.deletePointTitleAttr}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePointClick(point);
                          }}
                          className="w-full py-2 rounded-xl bg-purple-600 hover:bg-purple-700 active:scale-[0.98] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 transition shadow-md shadow-purple-600/20 cursor-pointer touch-manipulation"
                        >
                          <span>{t.superadmin.enterPointBtn}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        ) : activeSection === 'users' ? (
          /* Employees & Passwords Management Section */
          <>
            <div className="p-3.5 sm:p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-purple-100 dark:border-purple-950/60 shadow-sm space-y-3 box-border">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center flex-shrink-0">
                    <UserCog className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                      {t.superadmin.usersSectionTitle}
                    </div>
                    <div className="text-lg sm:text-xl font-extrabold text-gray-900 dark:text-white">
                      {filteredUsers.length}{' '}
                      {filteredUsers.length === 1 ? t.superadmin.employeeSingular : t.superadmin.employeePlural}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <select
                    value={selectedPointFilter}
                    onChange={(e) => {
                      triggerHaptic('light');
                      setSelectedPointFilter(e.target.value);
                    }}
                    className="flex-1 sm:w-52 px-3 py-2 rounded-xl border border-gray-200 dark:border-neutral-800 bg-gray-50 dark:bg-neutral-800 text-xs font-bold text-gray-900 dark:text-white focus:ring-2 focus:ring-purple-500 outline-none"
                  >
                    <option value="ALL">
                      {t.superadmin.filterAllPoints} ({users.length})
                    </option>
                    {points.map((pt) => (
                      <option key={pt.id} value={pt.code}>
                        {pt.name} ({pt.code})
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      loadUsers();
                    }}
                    disabled={isLoadingUsers}
                    className="p-2 rounded-xl border border-gray-200 dark:border-neutral-800 bg-white dark:bg-neutral-800 text-gray-600 dark:text-gray-300 hover:text-purple-600 transition cursor-pointer flex-shrink-0 active:scale-95"
                    title={t.superadmin.refreshUsersTitle}
                  >
                    <RefreshCw className={`w-4 h-4 ${isLoadingUsers ? 'animate-spin text-purple-500' : ''}`} />
                  </button>
                </div>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  placeholder={t.superadmin.searchUsersPlaceholder}
                  value={userSearchQuery}
                  onChange={(e) => setUserSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-gray-200 dark:border-neutral-800 bg-gray-50 dark:bg-neutral-800/80 text-xs font-medium text-gray-900 dark:text-white focus:ring-2 focus:ring-purple-500 outline-none box-border"
                />
              </div>
            </div>

            {isLoadingUsers && users.length === 0 ? (
              <div className="space-y-2.5">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-gray-100 dark:border-neutral-800 animate-pulse space-y-2"
                  >
                    <div className="h-4 bg-gray-200 dark:bg-neutral-800 rounded w-1/3" />
                    <div className="h-3 bg-gray-100 dark:bg-neutral-800/60 rounded w-1/2" />
                  </div>
                ))}
              </div>
            ) : filteredUsers.length === 0 ? (
              <div className="p-8 text-center bg-white dark:bg-neutral-900 rounded-2xl border border-gray-100 dark:border-neutral-800 space-y-2">
                <Users className="w-10 h-10 text-gray-300 dark:text-neutral-700 mx-auto" />
                <div className="text-sm font-bold text-gray-700 dark:text-gray-300">
                  {t.superadmin.noUsersFound}
                </div>
                <p className="text-xs text-gray-400">
                  {t.superadmin.noUsersFilterHint}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filteredUsers.map((u) => (
                  <div
                    key={u.id}
                    className="p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-gray-200/80 dark:border-neutral-800 shadow-sm flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-extrabold text-gray-900 dark:text-white truncate">
                            {u.name || u.username}
                          </div>
                          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                            <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-neutral-800 text-slate-700 dark:text-slate-300">
                              @{u.username}
                            </span>
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300">
                              {u.role_title || t.common.employee}
                            </span>
                            {u.role === 'admin' && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
                                {t.superadmin.pointAdminBadge}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px] text-gray-500 dark:text-gray-400 pt-1">
                        <span className="inline-flex items-center gap-1 truncate font-medium text-purple-700 dark:text-purple-300">
                          <Building2 className="w-3.5 h-3.5 flex-shrink-0" />
                          <span className="truncate">
                            {u.workplace_name} ({u.workplace_code})
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono font-semibold text-emerald-600 dark:text-emerald-400 flex-shrink-0">
                          <Wallet className="w-3 h-3" />
                          {formatRateSummary(u)}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => openQuickAddShiftForUser(u)}
                          className="py-2 px-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold flex items-center justify-center gap-1 transition cursor-pointer active:scale-[0.98]"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{t.superadmin.addShiftShortBtn.replace(/^\+\s*/, '')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openUserShiftsTab(u)}
                          className="py-2 px-2.5 rounded-xl bg-gray-50 dark:bg-neutral-800 hover:bg-gray-100 dark:hover:bg-neutral-700 border border-gray-200 dark:border-neutral-700 text-gray-700 dark:text-gray-200 text-xs font-extrabold flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
                        >
                          <CalendarDays className="w-3.5 h-3.5" />
                          <span>{t.superadmin.viewUserShiftsBtn}</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => openEditUserModal(u)}
                        className="w-full py-2 px-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 border border-indigo-200 dark:border-indigo-800/70 text-indigo-700 dark:text-indigo-300 text-xs font-extrabold flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-[0.98]"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>{t.superadmin.editUserProfilePasswordBtn}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          /* Shifts Management Section */
          <>
            <div className="p-3.5 sm:p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-purple-100 dark:border-purple-950/60 shadow-sm space-y-3.5 box-border">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center flex-shrink-0">
                    <CalendarDays className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                      {t.superadmin.shiftsSectionTitle}
                    </div>
                    <div className="text-lg sm:text-xl font-extrabold text-gray-900 dark:text-white flex items-center gap-2 flex-wrap">
                      <span>
                        {filteredShifts.length}{' '}
                        {pluralize(lang, filteredShifts.length, {
                          ruOne: t.plurals.shiftOne,
                          ruFew: t.plurals.shiftFew,
                          ruMany: t.plurals.shiftMany,
                          enOne: t.plurals.shiftOne,
                          enMany: t.plurals.shiftMany,
                        })}
                      </span>
                      <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-neutral-800 text-slate-600 dark:text-slate-300">
                        {t.superadmin.totalHoursShortLabel} {totalFilteredShiftHours} {t.common.hoursShort}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <label className="flex-1 sm:flex-initial flex items-center gap-2 px-3 py-1.5 rounded-xl border border-gray-200 dark:border-neutral-800 bg-gray-50 dark:bg-neutral-800 text-xs font-bold text-gray-700 dark:text-gray-200">
                    <span className="text-[11px] text-gray-400 uppercase">{t.superadmin.shiftMonthLabel}</span>
                    <input
                      type="month"
                      value={shiftMonth}
                      onChange={(e) => {
                        if (e.target.value) {
                          triggerHaptic('light');
                          setShiftMonth(e.target.value);
                        }
                      }}
                      className="bg-transparent text-xs font-mono font-bold text-gray-900 dark:text-white outline-none"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      void loadShifts(shiftMonth);
                    }}
                    disabled={isLoadingShifts}
                    className="p-2 rounded-xl border border-gray-200 dark:border-neutral-800 bg-white dark:bg-neutral-800 text-gray-600 dark:text-gray-300 hover:text-purple-600 transition cursor-pointer flex-shrink-0 active:scale-95"
                    title={t.superadmin.refreshBtn}
                  >
                    <RefreshCw className={`w-4 h-4 ${isLoadingShifts ? 'animate-spin text-purple-500' : ''}`} />
                  </button>
                </div>
              </div>

              {/* Action Buttons to add Factual or Planned shift */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => openCreateShiftFromTab('actual')}
                  className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm shadow-emerald-600/20 transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t.superadmin.addActualShiftBtn.replace(/^\+\s*/, '')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => openCreateShiftFromTab('planned')}
                  className="py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm shadow-indigo-600/20 transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t.superadmin.addPlannedShiftBtn.replace(/^\+\s*/, '')}</span>
                </button>
              </div>

              {/* Filters */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={shiftPointFilter}
                  onChange={(e) => {
                    const nextCode = e.target.value;
                    triggerHaptic('light');
                    setShiftPointFilter(nextCode);
                    if (nextCode !== 'ALL' && shiftUserFilter !== 'ALL') {
                      const nextEmployees = getEmployeesForPointCode(nextCode);
                      if (!nextEmployees.some((u) => u.id === shiftUserFilter)) {
                        setShiftUserFilter('ALL');
                      }
                    }
                  }}
                  className="px-3 py-2 rounded-xl border border-gray-200 dark:border-neutral-800 bg-gray-50 dark:bg-neutral-800 text-xs font-bold text-gray-900 dark:text-white focus:ring-2 focus:ring-purple-500 outline-none"
                >
                  <option value="ALL">{t.superadmin.filterAllPoints}</option>
                  {points.map((pt) => (
                    <option key={pt.id} value={pt.code}>
                      {pt.name} ({pt.code})
                    </option>
                  ))}
                </select>

                <select
                  value={shiftUserFilter}
                  onChange={(e) => {
                    triggerHaptic('light');
                    setShiftUserFilter(e.target.value);
                  }}
                  className="px-3 py-2 rounded-xl border border-gray-200 dark:border-neutral-800 bg-gray-50 dark:bg-neutral-800 text-xs font-bold text-gray-900 dark:text-white focus:ring-2 focus:ring-purple-500 outline-none"
                >
                  <option value="ALL">
                    {t.superadmin.filterAllEmployees} ({shiftPointFilterMembers.length})
                  </option>
                  {shiftPointFilterMembers.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name || emp.username} (@{emp.username})
                    </option>
                  ))}
                </select>

                <select
                  value={shiftTypeFilter}
                  onChange={(e) => {
                    triggerHaptic('light');
                    setShiftTypeFilter(e.target.value as 'ALL' | 'actual' | 'planned');
                  }}
                  className="px-3 py-2 rounded-xl border border-gray-200 dark:border-neutral-800 bg-gray-50 dark:bg-neutral-800 text-xs font-bold text-gray-900 dark:text-white focus:ring-2 focus:ring-purple-500 outline-none"
                >
                  <option value="ALL">{t.superadmin.filterAllTypes}</option>
                  <option value="actual">{t.superadmin.filterActualOnly}</option>
                  <option value="planned">{t.superadmin.filterPlannedOnly}</option>
                </select>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  placeholder={t.superadmin.searchUsersPlaceholder}
                  value={shiftSearchQuery}
                  onChange={(e) => setShiftSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-gray-200 dark:border-neutral-800 bg-gray-50 dark:bg-neutral-800/80 text-xs font-medium text-gray-900 dark:text-white focus:ring-2 focus:ring-purple-500 outline-none box-border"
                />
              </div>
            </div>

            {isLoadingShifts && shifts.length === 0 ? (
              <div className="space-y-2.5">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-gray-100 dark:border-neutral-800 animate-pulse space-y-2"
                  >
                    <div className="h-4 bg-gray-200 dark:bg-neutral-800 rounded w-1/3" />
                    <div className="h-3 bg-gray-100 dark:bg-neutral-800/60 rounded w-1/2" />
                  </div>
                ))}
              </div>
            ) : filteredShifts.length === 0 ? (
              <div className="p-8 text-center bg-white dark:bg-neutral-900 rounded-2xl border border-gray-100 dark:border-neutral-800 space-y-2">
                <CalendarDays className="w-10 h-10 text-gray-300 dark:text-neutral-700 mx-auto" />
                <div className="text-sm font-bold text-gray-700 dark:text-gray-300">
                  {t.superadmin.noShiftsFound}
                </div>
                <p className="text-xs text-gray-400 max-w-sm mx-auto">
                  {t.superadmin.noShiftsHint}
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredShifts.map((entry) => {
                  const sym = getCurrencySymbol(entry.currency);
                  const isDeleting = deletingShiftId === entry.id;
                  const weekdayShort = (() => {
                    try {
                      return new Date(`${entry.date}T00:00:00`).toLocaleDateString(locale, {
                        weekday: 'short',
                        day: 'numeric',
                        month: 'short',
                      });
                    } catch {
                      return entry.date;
                    }
                  })();

                  return (
                    <div
                      key={entry.id}
                      onClick={() => openEditShiftEntry(entry)}
                      className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-gray-200/80 dark:border-neutral-800 hover:border-purple-400 dark:hover:border-purple-600 shadow-sm hover:shadow-md transition cursor-pointer flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-extrabold text-gray-900 dark:text-white">
                            {weekdayShort}
                          </span>
                          <span className="text-[10px] font-mono text-gray-400">
                            {entry.date}
                          </span>
                          {entry.kind === 'actual' ? (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold">
                              {t.calendar.factBadge}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[10px] font-extrabold">
                              {t.calendar.planBadge}
                            </span>
                          )}
                          {entry.on_market && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 text-[10px] font-extrabold">
                              {t.calendar.seekingSwapShort}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-extrabold text-gray-900 dark:text-white truncate">
                            {entry.employee_name}
                          </span>
                          <span className="text-[11px] font-mono text-gray-500 dark:text-gray-400">
                            @{entry.username}
                          </span>
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 border border-purple-200/60 dark:border-purple-800/40">
                            {entry.point_name} ({entry.point_code})
                          </span>
                        </div>

                        <div className="flex items-center gap-3 text-xs text-gray-500 dark:text-gray-400 flex-wrap">
                          <span className="inline-flex items-center gap-1 font-mono font-semibold text-gray-700 dark:text-gray-300">
                            <Clock className="w-3.5 h-3.5 text-gray-400" />
                            {entry.start_time}–{entry.end_time} ({entry.hours_worked} {t.common.hoursShort})
                          </span>
                          <span className="font-extrabold text-emerald-600 dark:text-emerald-400">
                            +{Math.round(entry.earned).toLocaleString(locale)} {sym}
                          </span>
                          {entry.tips > 0 && (
                            <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                              +{Math.round(entry.tips).toLocaleString(locale)} {sym} ({t.report.tipsShort})
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openEditShiftEntry(entry);
                          }}
                          className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-600 dark:text-indigo-300 transition cursor-pointer"
                          title={t.common.edit}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteSuperadminShift(entry.id);
                          }}
                          className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-400 transition cursor-pointer disabled:opacity-50"
                          title={t.common.delete}
                        >
                          {isDeleting ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Trash2 className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>

      {/* MODAL: Edit Point (Name, Unique Code, 4-digit PIN) */}
      {editingPoint && (
        <div
          className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto overscroll-contain"
          onClick={() => !isSavingPoint && setEditingPoint(null)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-neutral-900 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-gray-100 dark:border-neutral-800 max-h-[90dvh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-gray-100 dark:border-neutral-800 flex items-center justify-between flex-shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-purple-100 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400 flex items-center justify-center flex-shrink-0">
                  <Building2 className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-extrabold text-gray-900 dark:text-white truncate">
                    {t.superadmin.editPointModalTitle}
                  </h2>
                  <p className="text-[11px] text-gray-400 font-mono truncate">
                    ID: {editingPoint.id.slice(0, 8)}... {t.superadmin.pointLinksSavedSuffix}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isSavingPoint}
                onClick={() => setEditingPoint(null)}
                className="p-2 rounded-xl text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-neutral-800 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleSavePointEdit}
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch] p-5 pb-8 space-y-4"
            >
              {editPointError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 text-xs font-semibold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <span className="whitespace-pre-line break-words">{editPointError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                  {t.superadmin.pointNameField}
                </label>
                <input
                  type="text"
                  value={editPointName}
                  onChange={(e) => setEditPointName(e.target.value)}
                  placeholder={t.superadmin.pointNamePlaceholder}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm font-semibold text-gray-900 dark:text-white focus:ring-2 focus:ring-purple-500 outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                  {t.superadmin.pointCodeField}
                </label>
                <input
                  type="text"
                  value={editPointCode}
                  onChange={(e) => setEditPointCode(e.target.value.toUpperCase())}
                  placeholder={t.superadmin.pointCodePlaceholder}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm font-mono font-bold text-gray-900 dark:text-white focus:ring-2 focus:ring-purple-500 outline-none uppercase"
                  required
                />
                <p className="text-[11px] text-gray-400 mt-1">
                  {t.superadmin.pointCodeKeepHint}
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                  {t.superadmin.pointPinField}
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-amber-500" />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    value={editPointPin}
                    onChange={(e) => setEditPointPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder={t.superadmin.pointPinPlaceholder}
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm font-mono font-extrabold tracking-widest text-gray-900 dark:text-white focus:ring-2 focus:ring-purple-500 outline-none"
                    required
                  />
                </div>
                <p className="text-[11px] text-gray-400 mt-1">
                  {t.superadmin.pointPinUsageHint}
                </p>
              </div>

              <div className="pt-2 pb-1 space-y-2.5">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={isSavingPoint}
                    onClick={() => setEditingPoint(null)}
                    className="flex-1 py-3 rounded-xl border border-gray-200 dark:border-neutral-700 text-xs font-bold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-neutral-800 transition cursor-pointer"
                  >
                    {t.common.cancel}
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingPoint}
                    className="flex-[2] py-3 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white text-xs font-extrabold shadow-lg shadow-purple-600/20 flex items-center justify-center gap-2 transition cursor-pointer"
                  >
                    {isSavingPoint ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{t.common.saving}</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4" />
                        <span>{t.superadmin.savePointBtn}</span>
                      </>
                    )}
                  </button>
                </div>

                <button
                  type="button"
                  disabled={isSavingPoint}
                  onClick={() => {
                    const target = editingPoint;
                    setEditingPoint(null);
                    if (target) openDeletePointModal(target);
                  }}
                  className="w-full py-2.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-900/40 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t.superadmin.deletePointBtn}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Confirm Delete Point */}
      {deletingPoint && (
        <div
          className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto overscroll-contain"
          onClick={() => !isDeletingPoint && setDeletingPoint(null)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-neutral-900 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-rose-100 dark:border-rose-950/70 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-gray-100 dark:border-neutral-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center flex-shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-extrabold text-gray-900 dark:text-white truncate">
                    {t.superadmin.deletePointModalTitle}
                  </h2>
                  <p className="text-[11px] text-gray-400 font-mono truncate">
                    {deletingPoint.name} ({deletingPoint.code})
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isDeletingPoint}
                onClick={() => setDeletingPoint(null)}
                className="p-2 rounded-xl text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-neutral-800 transition cursor-pointer disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 pb-7 space-y-4">
              {deletePointError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 text-xs font-semibold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <span className="whitespace-pre-line break-words">{deletePointError}</span>
                </div>
              )}

              <div className="p-3.5 rounded-2xl bg-gray-50 dark:bg-neutral-800/70 border border-gray-100 dark:border-neutral-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-extrabold text-gray-900 dark:text-white truncate">
                    {deletingPoint.name}
                  </span>
                  <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-lg bg-purple-100 dark:bg-purple-950/70 text-purple-700 dark:text-purple-300 flex-shrink-0">
                    {deletingPoint.code}
                  </span>
                </div>
                <div className="flex items-center gap-4 text-xs font-semibold text-gray-500 dark:text-gray-400">
                  <span className="flex items-center gap-1">
                    <Users className="w-3.5 h-3.5 text-blue-500" />
                    {deletingPoint.users_count}{' '}
                    {pluralize(lang, deletingPoint.users_count, {
                      ruOne: t.plurals.personOne,
                      ruFew: t.plurals.personFew,
                      ruMany: t.plurals.personMany,
                      enOne: t.plurals.personOne,
                      enMany: t.plurals.personMany,
                    })}
                  </span>
                  <span className="flex items-center gap-1">
                    <CalendarDays className="w-3.5 h-3.5 text-emerald-500" />
                    {deletingPoint.shifts_count}{' '}
                    {pluralize(lang, deletingPoint.shifts_count, {
                      ruOne: t.plurals.shiftOne,
                      ruFew: t.plurals.shiftFew,
                      ruMany: t.plurals.shiftMany,
                      enOne: t.plurals.shiftOne,
                      enMany: t.plurals.shiftMany,
                    })}
                  </span>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-start gap-2.5 leading-relaxed">
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-rose-500" />
                <span>{t.superadmin.deletePointWarning}</span>
              </div>

              <div className="pt-1 flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={isDeletingPoint}
                  onClick={() => setDeletingPoint(null)}
                  className="flex-1 py-3 rounded-xl border border-gray-200 dark:border-neutral-700 text-xs font-bold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-neutral-800 transition cursor-pointer disabled:opacity-50"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="button"
                  disabled={isDeletingPoint}
                  onClick={handleConfirmDeletePoint}
                  className="flex-[1.5] py-3 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-extrabold shadow-lg shadow-rose-600/20 flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  {isDeletingPoint ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t.superadmin.deletingPointBtn}</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-4 h-4" />
                      <span>{t.superadmin.deletePointConfirmBtn}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Edit User & Password */}
      {editingUser && (
        <div
          className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto overscroll-contain"
          onClick={() => !isSavingUser && setEditingUser(null)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-neutral-900 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-gray-100 dark:border-neutral-800 max-h-[90dvh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-gray-100 dark:border-neutral-800 flex items-center justify-between flex-shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center flex-shrink-0">
                  <UserCog className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-extrabold text-gray-900 dark:text-white truncate">
                    {t.superadmin.editUserModalTitle}
                  </h2>
                  <p className="text-[11px] text-gray-400 truncate">
                    {editingUser.workplace_name} ({editingUser.workplace_code})
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isSavingUser}
                onClick={() => setEditingUser(null)}
                className="p-2 rounded-xl text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-neutral-800 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleSaveUserEdit}
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch] p-5 pb-10 space-y-4"
            >
              {editUserError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 text-xs font-semibold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <span className="whitespace-pre-line break-words">{editUserError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                  {t.superadmin.userNameField}
                </label>
                <input
                  type="text"
                  value={editUserName}
                  onChange={(e) => setEditUserName(e.target.value)}
                  placeholder={t.superadmin.userNamePlaceholder}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm font-semibold text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                  {t.superadmin.userLoginField}
                </label>
                <input
                  type="text"
                  value={editUserLogin}
                  onChange={(e) => setEditUserLogin(e.target.value)}
                  placeholder={t.superadmin.userLoginPlaceholder}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm font-mono font-bold text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                  {t.superadmin.userNewPasswordField}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    value={editUserNewPassword}
                    onChange={(e) => setEditUserNewPassword(e.target.value)}
                    placeholder={t.superadmin.userNewPasswordPlaceholder}
                    className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm font-medium text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 cursor-pointer"
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-gray-400 mt-1">
                  {t.superadmin.userNewPasswordHint}
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                  {t.superadmin.userRoleField}
                </label>
                <input
                  type="text"
                  value={editUserRoleTitle}
                  onChange={(e) => setEditUserRoleTitle(e.target.value)}
                  placeholder={t.superadmin.userRolePlaceholder}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm font-medium text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>

              <div className="p-3.5 rounded-2xl bg-gray-50 dark:bg-neutral-800/60 border border-gray-100 dark:border-neutral-800 space-y-3">
                <div className="text-xs font-extrabold text-gray-800 dark:text-gray-200 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <Wallet className="w-3.5 h-3.5 text-emerald-500" />
                    <span>{t.superadmin.rateParamsHeader}</span>
                  </span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white dark:bg-neutral-900 border border-gray-200 dark:border-neutral-700 text-gray-600 dark:text-gray-300">
                    {editUserCurrency} ({editUserCurrencySymbol})
                  </span>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-gray-500 dark:text-gray-400 mb-1">
                    {t.superadmin.userCurrencyField}
                  </label>
                  <select
                    value={editUserCurrency}
                    onChange={(e) => setEditUserCurrency(normalizeCurrency(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-bold text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
                  >
                    {SUPPORTED_CURRENCIES.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {getCurrencySelectLabel(opt, lang)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-gray-500 dark:text-gray-400 mb-1">
                    {t.superadmin.userRateTypeField}
                  </label>
                  <select
                    value={editUserRateType}
                    onChange={(e) => setEditUserRateType(e.target.value as RateType)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-bold text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
                  >
                    {(Object.keys(rateTypeLabels) as RateType[]).map((rt) => (
                      <option key={rt} value={rt}>
                        {rateTypeLabels[rt]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-gray-500 dark:text-gray-400 mb-1">
                      {t.superadmin.userHourlyField} ({editUserCurrencySymbol}{t.common.perHourShort})
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={editUserHourlyRate}
                      onChange={(e) => setEditUserHourlyRate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-bold text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-gray-500 dark:text-gray-400 mb-1">
                      {t.superadmin.userFlatField} ({editUserCurrencySymbol})
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={editUserFlatRate}
                      onChange={(e) => setEditUserFlatRate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-bold text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-gray-500 dark:text-gray-400 mb-1">
                      {t.superadmin.userPersonalPctField}
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.1"
                      value={editUserSalesPercent}
                      onChange={(e) => setEditUserSalesPercent(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-bold text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-gray-500 dark:text-gray-400 mb-1">
                      {t.superadmin.userSharedPctField}
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.1"
                      value={editUserSharedPercent}
                      onChange={(e) => setEditUserSharedPercent(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-bold text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-2 pb-4 flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={isSavingUser}
                  onClick={() => setEditingUser(null)}
                  className="flex-1 py-3 rounded-xl border border-gray-200 dark:border-neutral-700 text-xs font-bold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-neutral-800 transition cursor-pointer"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={isSavingUser}
                  className="flex-[2] py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-extrabold shadow-lg shadow-indigo-600/20 flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  {isSavingUser ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t.common.saving}</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" />
                      <span>{t.superadmin.saveUserBtn}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Superadmin Factual Shift Editor */}
      {actualModalState.open && (
        <ShiftModal
          isOpen={actualModalState.open}
          dateStr={actualModalState.dateStr}
          existingShift={actualModalState.existingShift}
          initialUserId={actualModalState.initialUserId}
          allowDateChange={true}
          currentUser={buildVirtualSuperUserForPoint(actualModalState.pointCode)}
          teamMembers={getEmployeesForPointCode(actualModalState.pointCode)}
          isSuperadmin={true}
          defaultPointCode={actualModalState.pointCode}
          onClose={() =>
            setActualModalState((prev) => ({
              ...prev,
              open: false,
              existingShift: undefined,
            }))
          }
          onSave={handleSaveSuperadminActualShift}
          onDelete={handleDeleteSuperadminShift}
          onSwapAction={(id, act) => handleSuperadminSwapAction(id, act)}
        />
      )}

      {/* MODAL: Superadmin Planned Shift Editor */}
      {plannedModalState.open && (
        <PlannedShiftModal
          isOpen={plannedModalState.open}
          dateStr={plannedModalState.dateStr}
          existingPlannedShift={plannedModalState.existingPlannedShift}
          initialUserId={plannedModalState.initialUserId}
          allowDateChange={true}
          currentUser={buildVirtualSuperUserForPoint(plannedModalState.pointCode)}
          teamMembers={getEmployeesForPointCode(plannedModalState.pointCode)}
          onClose={() =>
            setPlannedModalState((prev) => ({
              ...prev,
              open: false,
              existingPlannedShift: undefined,
            }))
          }
          onSave={handleSaveSuperadminPlannedShift}
          onDelete={handleDeleteSuperadminShift}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-[120] max-w-[92vw] px-4 py-3 rounded-2xl shadow-2xl border text-xs font-extrabold flex items-center gap-2 transition-all ${
            toast.type === 'success'
              ? 'bg-emerald-600 border-emerald-500 text-white'
              : 'bg-rose-600 border-rose-500 text-white'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
          )}
          <span className="whitespace-pre-line break-words">{toast.message}</span>
        </div>
      )}
    </div>
  );
};
