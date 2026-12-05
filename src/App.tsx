import React, { useState, useEffect, useCallback } from 'react';
import { CalendarDays, Users, ArrowLeft, LogOut } from 'lucide-react';
import { User, Shift, PlannedShift, MonthStats, PlanStats, RateType, ScheduleMode, FixedPattern, OnlinePresenceUser, LinkedPointAccount, CurrencyCode, Language } from './types';
import { initTelegramApp, getTelegramUser, triggerHaptic } from './lib/telegram';
import { supabase } from './lib/supabase';
import { useLanguage } from './contexts/LanguageContext';
import { Header } from './components/Header';
import { StartScreen } from './components/StartScreen';
import { FinancialDashboard } from './components/FinancialDashboard';
import { CalendarMonth } from './components/CalendarMonth';
import { ShiftModal } from './components/ShiftModal';
import { TeamScheduleTab, PlannedShiftSavePayload } from './components/TeamScheduleTab';
import { RateSettingsModal } from './components/RateSettingsModal';
import { ExportSummaryModal } from './components/ExportSummaryModal';
import { SuperadminPanel } from './components/SuperadminPanel';
import { AddPointModal } from './components/AddPointModal';
import {
  fetchUserFromSupabase,
  fetchLinkedAccountsForUser,
  fetchTeamMembersFromSupabase,
  fetchShiftsFromSupabase,
  fetchMultiPointCalendarShiftsFromSupabase,
  saveActualShiftToSupabase,
  savePlannedShiftToSupabase,
  deleteShiftInSupabase,
  swapShiftInSupabase,
  generatePatternShiftsInSupabase,
  resetPlannedShiftsInSupabase,
  updateRateSettingsInSupabase,
  verifySuperadminSessionInSupabase,
  fetchAllPointsForSuperadmin,
  clearLegacyUserLocalCaches,
} from './services/supabaseService';

export default function App() {
  const { lang, setLang, applyProfileLanguageIfUnset, t } = useLanguage();

  // Superadmin Mode state
  const [isSuperadmin, setIsSuperadmin] = useState<boolean>(() => {
    return localStorage.getItem('chaspik_is_superadmin') === 'true';
  });
  const [isSuperadminOverviewOpen, setIsSuperadminOverviewOpen] = useState<boolean>(() => {
    return (
      localStorage.getItem('chaspik_is_superadmin') === 'true' &&
      !localStorage.getItem('chaspik_superadmin_selected_point')
    );
  });

  // Active Telegram User ID or Username
  const [activeTgId, setActiveTgId] = useState<string>(() => {
    if (sessionStorage.getItem('chaspik_manual_logout') === '1') return '';
    const tgUser = getTelegramUser();
    if (tgUser?.id) return String(tgUser.id);
    return localStorage.getItem('chaspik_tg_id') || '';
  });

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [linkedAccounts, setLinkedAccounts] = useState<LinkedPointAccount[]>([]);
  const [isInitializing, setIsInitializing] = useState(true);

  // Navigation tab: 'wallet' (Календарь - ФАКТ) / 'team' (Команда и график - ПЛАН)
  const [activeTab, setActiveTab] = useState<'wallet' | 'team'>('wallet');

  // Month navigation: default to current month
  const [currentDate, setCurrentDate] = useState<Date>(new Date());
  const now = new Date();
  const defaultDateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const [selectedDate, setSelectedDate] = useState<string>(defaultDateStr);

  // Shifts state (FACT vs PLAN)
  const [myShifts, setMyShifts] = useState<Shift[]>([]); // Active point own actual worked shifts
  const [allPointShifts, setAllPointShifts] = useState<Shift[]>([]); // Active point ALL employees' actual worked shifts
  const [stats, setStats] = useState<MonthStats>({ totalEarned: 0, totalHours: 0, shiftsCount: 0 }); // Active point own stats
  const [allPointStats, setAllPointStats] = useState<MonthStats>({ totalEarned: 0, totalHours: 0, shiftsCount: 0 }); // Active point ALL employees' stats

  // Multi-point Calendar state (ALL linked points combined)
  const [allMyShifts, setAllMyShifts] = useState<Shift[]>([]);
  const [allMyPlannedShifts, setAllMyPlannedShifts] = useState<PlannedShift[]>([]);
  const [multiPointStats, setMultiPointStats] = useState<MonthStats>({ totalEarned: 0, totalHours: 0, shiftsCount: 0 });
  const [statsByPoint, setStatsByPoint] = useState<Record<string, MonthStats>>({});
  const [calendarPointFilter, setCalendarPointFilter] = useState<string>('ALL');

  const [plannedShifts, setPlannedShifts] = useState<PlannedShift[]>([]); // Active point team schedule
  const [planStats, setPlanStats] = useState<PlanStats>({ plannedTotalEarned: 0, plannedTotalHours: 0, plannedShiftsCount: 0 });
  const [teamMembers, setTeamMembers] = useState<User[]>([]);
  const [teamMonthStr, setTeamMonthStr] = useState<string>(defaultDateStr.slice(0, 7));

  // Realtime Presence state for online users
  const [onlineUsers, setOnlineUsers] = useState<OnlinePresenceUser[]>([]);

  // Modals
  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [editingDate, setEditingDate] = useState<string>(defaultDateStr);
  const [editingPrefillPlanned, setEditingPrefillPlanned] = useState<PlannedShift | undefined>(undefined);
  const [editingShiftItem, setEditingShiftItem] = useState<Shift | undefined>(undefined);
  const [rateSettingsOpen, setRateSettingsOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [isAddPointModalOpen, setIsAddPointModalOpen] = useState(false);

  // Track online users with Supabase Realtime Presence
  useEffect(() => {
    if (!currentUser) return;

    // Connect to Supabase Realtime Presence channel 'online-users'
    const channel = supabase.channel('online-users', {
      config: {
        presence: {
          key: currentUser.id || currentUser.username,
        },
      },
    });

    const handlePresenceUpdate = () => {
      const state = channel.presenceState();
      const userMap = new Map<string, OnlinePresenceUser>();

      Object.values(state).forEach((presences) => {
        (presences as any[]).forEach((p) => {
          const key = p.user_id || p.username;
          if (key) {
            userMap.set(key, {
              user_id: p.user_id,
              username: p.username,
              role: p.role,
              name: p.name,
              workplace_code: p.workplace_code,
              online_at: p.online_at,
            });
          }
        });
      });

      const allActive = Array.from(userMap.values());
      const pointActive = currentUser.workplace_code
        ? allActive.filter((u) => !u.workplace_code || u.workplace_code === currentUser.workplace_code)
        : allActive;

      setOnlineUsers(pointActive.length > 0 ? pointActive : [
        {
          user_id: currentUser.id,
          username: currentUser.username || currentUser.name,
          role: currentUser.role_title || t.common.employee,
          name: currentUser.name,
          workplace_code: currentUser.workplace_code,
        }
      ]);
    };

    channel
      .on('presence', { event: 'sync' }, handlePresenceUpdate)
      .on('presence', { event: 'join' }, handlePresenceUpdate)
      .on('presence', { event: 'leave' }, handlePresenceUpdate)
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track({
            user_id: currentUser.id,
            username: currentUser.username || currentUser.name,
            role: currentUser.role_title || t.common.employee,
            name: currentUser.name,
            workplace_code: currentUser.workplace_code,
            online_at: new Date().toISOString(),
          });
        }
      });

    return () => {
      channel.unsubscribe();
      supabase.removeChannel(channel);
    };
  }, [currentUser?.id, currentUser?.workplace_code, currentUser?.username, currentUser?.role_title, currentUser?.name, t.common.employee]);

  const onlineCount = Math.max(1, onlineUsers.length);

  // Format month string YYYY-MM
  const currentMonthStr = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}`;
  const activePointShiftsMonth = activeTab === 'team' ? teamMonthStr : currentMonthStr;
  const currentMonthLocative = t.dates.monthsLocative[currentDate.getMonth()] || t.header.monthFallback;

  // Initialize Telegram WebApp SDK
  useEffect(() => {
    initTelegramApp();
    try {
      // Clean up legacy localStorage rate/profile caches so Supabase stays single source of truth
      localStorage.removeItem('chaspik_saved_accounts');
      clearLegacyUserLocalCaches();
    } catch (e) {
      console.warn('Storage cleanup notice:', e);
    }
    if (sessionStorage.getItem('chaspik_manual_logout') === '1') {
      return;
    }
    const tgUser = getTelegramUser();
    if (tgUser?.id) {
      const idStr = String(tgUser.id);
      setActiveTgId(idStr);
      localStorage.setItem('chaspik_tg_id', idStr);
    }
  }, []);

  // Fetch current user & workplace profile directly from Supabase
  const fetchUserProfile = useCallback(async (tgIdToFetch: string) => {
    // Verify superadmin session strictly against DB Admin account (role=superadmin)
    if (localStorage.getItem('chaspik_is_superadmin') === 'true') {
      try {
        const savedAdminId = localStorage.getItem('chaspik_superadmin_user_id');
        const verification = await verifySuperadminSessionInSupabase(savedAdminId);
        if (!verification.valid) {
          localStorage.removeItem('chaspik_is_superadmin');
          localStorage.removeItem('chaspik_superadmin_user_id');
          localStorage.removeItem('chaspik_superadmin_selected_point');
          setIsSuperadmin(false);
          setIsSuperadminOverviewOpen(false);
        } else {
          setIsSuperadmin(true);
          if (verification.user?.id) {
            localStorage.setItem('chaspik_superadmin_user_id', verification.user.id);
          }
          const savedPointStr = localStorage.getItem('chaspik_superadmin_selected_point');
          if (savedPointStr) {
            try {
              let point = JSON.parse(savedPointStr);
              try {
                const latestPoints = await fetchAllPointsForSuperadmin();
                const freshPoint =
                  latestPoints.find((p) => p.id === point.id) ||
                  latestPoints.find((p) => point.code && p.code.toUpperCase() === String(point.code).toUpperCase());
                if (freshPoint) {
                  point = { id: freshPoint.id, code: freshPoint.code, name: freshPoint.name };
                  localStorage.setItem('chaspik_superadmin_selected_point', JSON.stringify(point));
                }
              } catch {}
              const superUser: User = {
                id: 'superadmin-' + point.id,
                tg_id: 'superadmin',
                username: 'Admin',
                name: t.auth.superadminTitle,
                role: 'superadmin',
                role_title: t.auth.superadminRole,
                workplace_id: point.id,
                workplace_code: point.code,
                workplace_name: point.name,
                default_rate_type: 'hourly',
                hourly_rate: 0,
                shift_flat_rate: 0,
                sales_percent: 0,
                schedule_mode: 'weekly',
                fixed_pattern: '2/2',
                created_at: new Date().toISOString(),
                is_superadmin: true,
              };
              setCurrentUser(superUser);
              setIsSuperadminOverviewOpen(false);
              setIsInitializing(false);
              return;
            } catch (e) {
              console.warn('Superadmin stored point error:', e);
            }
          }
          setIsSuperadminOverviewOpen(true);
          setIsInitializing(false);
          return;
        }
      } catch (e) {
        console.warn('Superadmin verification error:', e);
        localStorage.removeItem('chaspik_is_superadmin');
        localStorage.removeItem('chaspik_superadmin_user_id');
        setIsSuperadmin(false);
        setIsSuperadminOverviewOpen(false);
      }
    }

    if (!tgIdToFetch || sessionStorage.getItem('chaspik_manual_logout') === '1') {
      setCurrentUser(null);
      setLinkedAccounts([]);
      setIsInitializing(false);
      return;
    }

    try {
      const user = await fetchUserFromSupabase(tgIdToFetch);
      if (user && user.workplace_code) {
        if (user.language) applyProfileLanguageIfUnset(user.language);
        setCurrentUser(user);
        const accounts = await fetchLinkedAccountsForUser(user);
        if (accounts.length > 0) {
          setLinkedAccounts(accounts);
        } else {
          setLinkedAccounts([
            {
              user,
              workplace: {
                id: user.workplace_id || user.workplace_code,
                code: user.workplace_code,
                name: user.workplace_name || user.workplace_code,
              },
            },
          ]);
        }
      } else {
        setCurrentUser(null);
        setLinkedAccounts([]);
      }
    } catch (err) {
      console.warn('Supabase fetch profile error:', err);
    } finally {
      setIsInitializing(false);
    }
  }, [applyProfileLanguageIfUnset, t.auth.superadminRole, t.auth.superadminTitle]);

  // Fetch team members list for workplace directly from Supabase
  const fetchTeamMembers = useCallback(async (workplaceCode: string) => {
    if (!workplaceCode) return;
    try {
      const members = await fetchTeamMembersFromSupabase(workplaceCode);
      setTeamMembers(members || []);
    } catch (err) {
      console.warn('Supabase error fetching team members:', err);
    }
  }, []);

  // Fetch shifts data for active Team point
  const fetchShiftsData = useCallback(async (month: string, user: User | null) => {
    if (!user?.workplace_code) return;
    try {
      const res = await fetchShiftsFromSupabase({
        pointCode: user.workplace_code,
        month,
        userId: user.id,
        username: user.username,
      });
      setMyShifts(res.myShifts || []);
      setAllPointShifts(res.allShifts || []);
      setStats(res.stats || { totalEarned: 0, totalHours: 0, shiftsCount: 0 });
      setAllPointStats(res.allPointStats || { totalEarned: 0, totalHours: 0, shiftsCount: 0 });
      setPlannedShifts(res.plannedShifts || []);
      setPlanStats(res.planStats || { plannedTotalEarned: 0, plannedTotalHours: 0, plannedShiftsCount: 0 });
    } catch (err) {
      console.warn('Supabase error fetching shifts:', err);
    }
  }, []);

  // Fetch aggregated factual shifts & own planned shifts across ALL linked points
  const fetchCalendarShiftsData = useCallback(
    async (month: string, accounts: LinkedPointAccount[], fallbackUser: User | null) => {
      if (isSuperadmin) return;
      const targetAccounts =
        accounts.length > 0
          ? accounts
          : fallbackUser?.workplace_code
          ? [
              {
                user: fallbackUser,
                workplace: {
                  id: fallbackUser.workplace_id || fallbackUser.workplace_code,
                  code: fallbackUser.workplace_code,
                  name: fallbackUser.workplace_name || fallbackUser.workplace_code,
                },
              },
            ]
          : [];

      if (targetAccounts.length === 0) {
        setAllMyShifts([]);
        setAllMyPlannedShifts([]);
        setMultiPointStats({ totalEarned: 0, totalHours: 0, shiftsCount: 0 });
        setStatsByPoint({});
        return;
      }

      try {
        const res = await fetchMultiPointCalendarShiftsFromSupabase({
          accounts: targetAccounts,
          month,
        });
        setAllMyShifts(res.allMyShifts || []);
        setAllMyPlannedShifts(res.allMyPlannedShifts || []);
        setMultiPointStats(res.totalStats || { totalEarned: 0, totalHours: 0, shiftsCount: 0 });
        setStatsByPoint(res.statsByPoint || {});
      } catch (err) {
        console.warn('Supabase error fetching multi-point calendar shifts:', err);
      }
    },
    [isSuperadmin]
  );

  // Force reload active point, profile, team members & shifts directly from Supabase
  const refreshWorkspaceData = useCallback(async () => {
    if (isSuperadmin) {
      try {
        const latestPoints = await fetchAllPointsForSuperadmin();
        const savedPointRaw = localStorage.getItem('chaspik_superadmin_selected_point');
        let parsedSaved: { id?: string; code?: string } | null = null;
        try {
          if (savedPointRaw) parsedSaved = JSON.parse(savedPointRaw);
        } catch {}

        const targetId = currentUser?.workplace_id || parsedSaved?.id;
        const targetCode = currentUser?.workplace_code || parsedSaved?.code;
        const freshPoint =
          latestPoints.find((p) => targetId && p.id === targetId) ||
          latestPoints.find((p) => targetCode && p.code.toUpperCase() === String(targetCode).toUpperCase());

        if (freshPoint && currentUser) {
          const pointPayload = { id: freshPoint.id, code: freshPoint.code, name: freshPoint.name };
          localStorage.setItem('chaspik_superadmin_selected_point', JSON.stringify(pointPayload));
          const updatedSuper: User = {
            ...currentUser,
            workplace_id: freshPoint.id,
            workplace_code: freshPoint.code,
            workplace_name: freshPoint.name,
          };
          setCurrentUser(updatedSuper);
          await Promise.all([
            fetchShiftsData(activePointShiftsMonth, updatedSuper),
            fetchTeamMembers(freshPoint.code),
          ]);
          return;
        }
      } catch (err) {
        console.warn('Superadmin workspace refresh error:', err);
      }

      if (currentUser?.workplace_code) {
        await Promise.all([
          fetchShiftsData(activePointShiftsMonth, currentUser),
          fetchTeamMembers(currentUser.workplace_code),
        ]);
      }
      return;
    }

    const lookupId =
      (currentUser?.id && !currentUser.id.startsWith('superadmin-') ? currentUser.id : '') ||
      activeTgId ||
      currentUser?.username ||
      '';
    if (!lookupId) return;

    try {
      const freshUser = await fetchUserFromSupabase(lookupId);
      if (!freshUser) return;
      const freshAccounts = await fetchLinkedAccountsForUser(freshUser);
      const resolvedAccounts: LinkedPointAccount[] =
        freshAccounts.length > 0
          ? freshAccounts
          : [
              {
                user: freshUser,
                workplace: {
                  id: String(freshUser.workplace_id || freshUser.workplace_code || ''),
                  code: String(freshUser.workplace_code || ''),
                  name: String(freshUser.workplace_name || freshUser.workplace_code || ''),
                },
              },
            ];
      setLinkedAccounts(resolvedAccounts);

      const activeAcc =
        resolvedAccounts.find((a) => a.user.id === freshUser.id) ||
        resolvedAccounts.find((a) => a.workplace.id === currentUser?.workplace_id) ||
        resolvedAccounts[0];
      const nextUser = activeAcc?.user || freshUser;
      if (nextUser.language) applyProfileLanguageIfUnset(nextUser.language);
      setCurrentUser(nextUser);

      await Promise.all([
        fetchShiftsData(activePointShiftsMonth, nextUser),
        nextUser.workplace_code ? fetchTeamMembers(nextUser.workplace_code) : Promise.resolve(),
        fetchCalendarShiftsData(currentMonthStr, resolvedAccounts, nextUser),
      ]);
    } catch (err) {
      console.warn('Workspace refresh error:', err);
    }
  }, [
    isSuperadmin,
    currentUser,
    activeTgId,
    currentMonthStr,
    activePointShiftsMonth,
    fetchShiftsData,
    fetchTeamMembers,
    fetchCalendarShiftsData,
    applyProfileLanguageIfUnset,
  ]);

  // Load user profile when activeTgId changes
  useEffect(() => {
    fetchUserProfile(activeTgId);
  }, [activeTgId, fetchUserProfile]);

  // Load active point shifts & team when user profile or active point month changes
  useEffect(() => {
    if (currentUser?.workplace_code) {
      fetchShiftsData(activePointShiftsMonth, currentUser);
      fetchTeamMembers(currentUser.workplace_code);
    }
  }, [activePointShiftsMonth, currentUser, fetchShiftsData, fetchTeamMembers]);

  // Load multi-point Calendar shifts across ALL linked points
  useEffect(() => {
    if (!isSuperadmin && currentUser) {
      fetchCalendarShiftsData(currentMonthStr, linkedAccounts, currentUser);
    }
  }, [currentMonthStr, linkedAccounts, currentUser, isSuperadmin, fetchCalendarShiftsData]);

  // Month navigation
  const handleChangeMonth = (delta: number) => {
    setCurrentDate((prev) => {
      return new Date(prev.getFullYear(), prev.getMonth() + delta, 1);
    });
  };

  // Open shift editor (FACT)
  const handleOpenShiftModal = (
    dateStr: string,
    prefillFromPlan?: PlannedShift,
    existingShift?: Shift
  ) => {
    setEditingDate(dateStr);
    setEditingPrefillPlanned(prefillFromPlan);
    setEditingShiftItem(existingShift);
    setShiftModalOpen(true);
  };

  // Confirm planned shift into actual shift (ФАКТ) directly in Supabase
  const handleConfirmPlan = async (dateStr: string, plannedShiftArg?: PlannedShift) => {
    if (!currentUser?.workplace_code) return;
    try {
      const planned =
        plannedShiftArg ||
        allMyPlannedShifts.find((ps) => ps.date === dateStr) ||
        plannedShifts.find(
          (ps) => ps.date === dateStr && (ps.user_id === currentUser.id || ps.user_name === currentUser.username)
        );
      const targetPointCode =
        planned?.workplace_code || planned?.workplace_id || currentUser.workplace_code;
      const targetAcc = linkedAccounts.find((a) => a.workplace.code === targetPointCode);
      const targetMember = planned
        ? teamMembers.find(
            (m) =>
              m.id === planned.user_id ||
              (planned.user_name &&
                (m.username?.toLowerCase() === planned.user_name.toLowerCase() ||
                  m.name?.toLowerCase() === planned.user_name.toLowerCase()))
          )
        : undefined;
      const targetUser = targetMember || targetAcc?.user || currentUser;

      await saveActualShiftToSupabase({
        point_code: targetPointCode,
        user_id: targetUser.id,
        username: targetUser.username || targetUser.name || planned?.user_name || currentUser.username || '',
        date: dateStr,
        start_time: planned?.start_time || '12:00',
        end_time: planned?.end_time || '00:00',
        rate_type: planned?.rate_type || planned?.default_rate_type || targetUser.default_rate_type || 'hourly',
        hourly_rate: planned?.hourly_rate ?? targetUser.hourly_rate ?? 350,
        shift_flat_rate: planned?.shift_flat_rate ?? targetUser.shift_flat_rate ?? 0,
        sales_percent: planned?.sales_percent ?? targetUser.sales_percent ?? 0,
        shared_sales_percent: planned?.shared_sales_percent ?? targetUser.shared_sales_percent ?? 0,
        personal_sales: planned?.planned_personal_sales || 0,
        shared_sales: planned?.planned_shared_sales || 0,
        tips: 0,
        is_day_off: 0,
        currency: targetUser.currency,
      });
      await Promise.all([
        fetchShiftsData(activePointShiftsMonth, currentUser),
        fetchCalendarShiftsData(currentMonthStr, linkedAccounts, currentUser),
      ]);
    } catch (err) {
      console.error('Confirm plan error:', err);
    }
  };

  // Save actual shift handler (ФАКТ) directly in Supabase
  const handleSaveShift = async (shiftData: any) => {
    if (!currentUser?.workplace_code) return;
    const targetPointCode = shiftData.point_code || currentUser.workplace_code;
    const targetAcc = linkedAccounts.find((a) => a.workplace.code === targetPointCode);
    const targetMember = teamMembers.find(
      (m) =>
        (shiftData.target_user_id && m.id === shiftData.target_user_id) ||
        (shiftData.target_username &&
          (m.username?.toLowerCase() === String(shiftData.target_username).toLowerCase() ||
            m.name?.toLowerCase() === String(shiftData.target_username).toLowerCase()))
    );
    const targetUser = targetMember || targetAcc?.user || currentUser;

    await saveActualShiftToSupabase({
      shift_id: shiftData.shift_id,
      point_code: targetPointCode,
      user_id: targetMember?.id || shiftData.target_user_id || targetUser.id,
      username: targetMember?.username || shiftData.target_username || targetUser.username || targetUser.name,
      date: shiftData.date,
      start_time: shiftData.start_time || '12:00',
      end_time: shiftData.end_time || '00:00',
      rate_type: shiftData.rate_type || targetUser.default_rate_type || 'hourly',
      hourly_rate:
        shiftData.hourly_rate !== undefined && shiftData.hourly_rate !== null
          ? Number(shiftData.hourly_rate)
          : targetUser.hourly_rate ?? 350,
      shift_flat_rate: Number(shiftData.shift_flat_rate) ?? targetUser.shift_flat_rate ?? 0,
      sales_percent: Number(shiftData.sales_percent) ?? targetUser.sales_percent ?? 0,
      personal_sales: Number(shiftData.personal_sales) || 0,
      shared_sales_percent: Number(shiftData.shared_sales_percent) ?? targetUser.shared_sales_percent ?? 0,
      shared_sales: Number(shiftData.shared_sales) || 0,
      tips: Number(shiftData.tips) || 0,
      comment: shiftData.comment,
      is_day_off: shiftData.is_day_off ? 1 : 0,
      currency: shiftData.currency || targetUser.currency,
    });
    await Promise.all([
      fetchShiftsData(activePointShiftsMonth, currentUser),
      fetchCalendarShiftsData(currentMonthStr, linkedAccounts, currentUser),
    ]);
  };

  // Delete actual shift handler directly in Supabase
  const handleDeleteShift = async (shiftId: string) => {
    if (!currentUser) return;
    await deleteShiftInSupabase(shiftId);
    await Promise.all([
      fetchShiftsData(activePointShiftsMonth, currentUser),
      fetchCalendarShiftsData(currentMonthStr, linkedAccounts, currentUser),
    ]);
  };

  // Save planned shift handler (ПЛАН) directly in Supabase
  const handleSavePlannedShift = async (planData: PlannedShiftSavePayload) => {
    if (!currentUser?.workplace_code) return;
    const targetMember =
      teamMembers.find(
        (m) => m.id === planData.target_user_id || m.username === planData.target_user_id
      ) || currentUser;
    const targetUsername = targetMember.username || targetMember.name;
    const targetRate = planData.hourly_rate ?? targetMember.hourly_rate ?? currentUser.hourly_rate ?? 350;
    const targetFlatRate = planData.shift_flat_rate ?? targetMember.shift_flat_rate ?? 0;
    const targetRateType = planData.rate_type ?? targetMember.default_rate_type ?? 'hourly';
    const targetSalesPercent = planData.sales_percent ?? targetMember.sales_percent ?? 0;
    const targetSharedSalesPercent =
      planData.shared_sales_percent ?? targetMember.shared_sales_percent ?? 0;

    const saved = await savePlannedShiftToSupabase({
      shift_id: planData.shift_id,
      point_code: currentUser.workplace_code,
      user_id: targetMember.id,
      username: targetUsername,
      date: planData.date,
      start_time: planData.start_time || '12:00',
      end_time: planData.end_time || '00:00',
      hourly_rate: targetRate,
      shift_flat_rate: targetFlatRate,
      sales_percent: targetSalesPercent,
      shared_sales_percent: targetSharedSalesPercent,
      rate_type: targetRateType,
      planned_earned: planData.planned_earned,
      schedule_type: planData.schedule_type || 'weekly',
      is_day_off: planData.is_day_off,
      comment: planData.comment,
    });

    setPlannedShifts((prev) => {
      const filtered = prev.filter(
        (s) =>
          s.id !== planData.shift_id &&
          !(s.user_name === targetUsername && s.date === planData.date)
      );
      return [...filtered, saved];
    });

    await Promise.all([
      fetchShiftsData(activePointShiftsMonth, currentUser),
      fetchCalendarShiftsData(currentMonthStr, linkedAccounts, currentUser),
    ]);
  };

  const isOwnPlannedShiftCheck = (ps: PlannedShift, user: User): boolean => {
    if (ps.user_id && ps.user_id === user.id) return true;
    const belongsToOtherMemberId =
      Boolean(ps.user_id) && teamMembers.some((m) => m.id === ps.user_id && m.id !== user.id);
    if (belongsToOtherMemberId) return false;
    const uName = user.username?.trim().toLowerCase();
    const displayName = user.name?.trim().toLowerCase();
    const psUid = ps.user_id?.trim().toLowerCase();
    const psName = ps.user_name?.trim().toLowerCase();
    if (uName && (psUid === uName || psName === uName)) return true;
    if (displayName && psName === displayName) return true;
    return false;
  };

  // Delete planned shift handler directly in Supabase
  const handleDeletePlannedShift = async (shiftId: string) => {
    if (!currentUser) return;
    if (!isSuperadmin && !currentUser.is_superadmin) {
      const targetShift = plannedShifts.find((s) => s.id === shiftId);
      if (targetShift && !isOwnPlannedShiftCheck(targetShift, currentUser)) {
        throw new Error(t.teamSchedule.cannotDeleteOthersShift);
      }
    }
    setPlannedShifts((prev) => prev.filter((s) => s.id !== shiftId));
    await deleteShiftInSupabase(shiftId);
    await Promise.all([
      fetchShiftsData(activePointShiftsMonth, currentUser),
      fetchCalendarShiftsData(currentMonthStr, linkedAccounts, currentUser),
    ]);
  };

  // Commit weekly schedule draft changes (deletions + additions) directly to Supabase
  const handleCommitWeeklyDraft = async (changes: {
    additions: PlannedShiftSavePayload[];
    deletions: string[];
  }) => {
    if (!currentUser?.workplace_code) return;

    const allowedDeletions =
      isSuperadmin || currentUser.is_superadmin
        ? changes.deletions
        : changes.deletions.filter((shiftId) => {
            const targetShift = plannedShifts.find((ps) => ps.id === shiftId);
            return Boolean(targetShift && isOwnPlannedShiftCheck(targetShift, currentUser));
          });

    try {
      for (const shiftId of allowedDeletions) {
        await deleteShiftInSupabase(shiftId);
      }

      for (const planData of changes.additions) {
        const targetMember =
          teamMembers.find(
            (m) => m.id === planData.target_user_id || m.username === planData.target_user_id
          ) || currentUser;
        const targetUsername = targetMember.username || targetMember.name;
        const targetRate = planData.hourly_rate ?? targetMember.hourly_rate ?? currentUser.hourly_rate ?? 350;
        const targetFlatRate = planData.shift_flat_rate ?? targetMember.shift_flat_rate ?? 0;
        const targetRateType = planData.rate_type ?? targetMember.default_rate_type ?? 'hourly';
        const targetSalesPercent = planData.sales_percent ?? targetMember.sales_percent ?? 0;
        const targetSharedSalesPercent =
          planData.shared_sales_percent ?? targetMember.shared_sales_percent ?? 0;

        await savePlannedShiftToSupabase({
          shift_id: planData.shift_id,
          point_code: currentUser.workplace_code,
          user_id: targetMember.id,
          username: targetUsername,
          date: planData.date,
          start_time: planData.start_time || '12:00',
          end_time: planData.end_time || '00:00',
          hourly_rate: targetRate,
          shift_flat_rate: targetFlatRate,
          sales_percent: targetSalesPercent,
          shared_sales_percent: targetSharedSalesPercent,
          rate_type: targetRateType,
          planned_earned: planData.planned_earned,
          schedule_type: planData.schedule_type || 'weekly',
          is_day_off: planData.is_day_off,
          comment: planData.comment,
        });
      }
    } finally {
      await Promise.all([
        fetchShiftsData(activePointShiftsMonth, currentUser),
        fetchCalendarShiftsData(currentMonthStr, linkedAccounts, currentUser),
      ]);
    }
  };

  // Generate cyclic pattern shifts handler (2/2, 3/3, 5/2) directly in Supabase
  const handleGeneratePattern = async (patternData: {
    target_user_id: string;
    pattern: FixedPattern;
    start_date: string;
    day_in_cycle?: number;
    target_month?: string;
    start_time?: string;
    end_time?: string;
  }) => {
    if (!currentUser?.workplace_code) return;
    const targetMember = teamMembers.find((m) => m.id === patternData.target_user_id) || currentUser;
    await generatePatternShiftsInSupabase({
      point_code: currentUser.workplace_code,
      target_user: targetMember,
      pattern: patternData.pattern,
      start_date: patternData.start_date,
      day_in_cycle: patternData.day_in_cycle,
      target_month: patternData.target_month,
      start_time: patternData.start_time,
      end_time: patternData.end_time,
    });
    await Promise.all([
      fetchShiftsData(activePointShiftsMonth, currentUser),
      fetchCalendarShiftsData(currentMonthStr, linkedAccounts, currentUser),
    ]);
  };

  // Reset / Clear planned shifts for month directly in Supabase
  const handleResetPattern = async (resetData: { month: string; target_user_id?: string }) => {
    if (!currentUser?.workplace_code) return;
    const targetUserId = resetData.target_user_id || currentUser.id;
    const targetMember = teamMembers.find((m) => m.id === targetUserId || m.username === targetUserId);
    const targetUsername = targetMember?.username || (targetUserId === currentUser.id ? currentUser.username : undefined);

    // Optimistically remove user's planned shifts for that month for instant UI responsiveness
    setPlannedShifts((prev) =>
      prev.filter((ps) => {
        const matchesMonth = ps.date.startsWith(resetData.month);
        const matchesUser =
          ps.user_id === targetUserId ||
          (targetUsername && ps.user_id === targetUsername) ||
          (targetUsername && ps.user_name === targetUsername) ||
          (targetMember?.name && ps.user_name === targetMember.name);
        return !(matchesMonth && matchesUser);
      })
    );

    let resetErr: any = null;
    try {
      await resetPlannedShiftsInSupabase({
        point_code: currentUser.workplace_code,
        month: resetData.month,
        target_user_id: targetUserId,
        target_username: targetUsername,
      });
    } catch (e) {
      console.error('Reset shifts error:', e);
      resetErr = e;
    }
    await Promise.all([
      fetchShiftsData(activePointShiftsMonth, currentUser),
      fetchCalendarShiftsData(currentMonthStr, linkedAccounts, currentUser),
    ]);
    if (resetErr) throw resetErr;
  };

  // Shift swap actions on planned shifts (Биржа подмен) directly in Supabase
  const handleSwapAction = async (shiftId: string, action: 'request' | 'take' | 'cancel', _note?: string) => {
    if (!currentUser) return;
    if (
      action === 'take' &&
      (isSuperadmin || currentUser.is_superadmin || currentUser.id.startsWith('superadmin-'))
    ) {
      return;
    }

    // Optimistic UI update: instantly update shift swap status
    setPlannedShifts((prev) =>
      prev.map((ps) => {
        if (ps.id === shiftId) {
          if (action === 'request') {
            return { ...ps, swap_status: 'seeking_swap', swap_note: _note || t.calendar.seekingSwapShort };
          }
          if (action === 'cancel') {
            return { ...ps, swap_status: 'none', swap_note: undefined };
          }
          if (action === 'take') {
            return {
              ...ps,
              user_id: currentUser.id,
              user_name: currentUser.name || currentUser.username,
              swap_status: 'none',
              swap_note: undefined,
            };
          }
        }
        return ps;
      })
    );

    let swapErr: any = null;
    try {
      await swapShiftInSupabase(shiftId, action, {
        id: currentUser.id,
        username: currentUser.username || currentUser.name,
      });
    } catch (e) {
      console.error('Swap shift error:', e);
      swapErr = e;
    }
    await Promise.all([
      fetchShiftsData(activePointShiftsMonth, currentUser),
      fetchCalendarShiftsData(currentMonthStr, linkedAccounts, currentUser),
    ]);
    if (swapErr) throw swapErr;
  };

  // Personal rate settings save directly in Supabase
  const handleSaveRateSettings = async (settings: {
    default_rate_type: RateType;
    hourly_rate: number;
    shift_flat_rate: number;
    sales_percent: number;
    shared_sales_percent?: number;
    currency?: CurrencyCode;
    language?: Language;
    role_title?: string;
    username?: string;
    password?: string;
  }) => {
    if (!currentUser) return;
    if (settings.language) {
      setLang(settings.language);
    }
    const updatedUser = await updateRateSettingsInSupabase(currentUser.id, settings);
    setCurrentUser(updatedUser);
    const updatedAccounts = linkedAccounts.map((acc) =>
      acc.user.id === updatedUser.id ? { ...acc, user: updatedUser } : acc
    );
    setLinkedAccounts(updatedAccounts);
    await Promise.all([
      fetchShiftsData(activePointShiftsMonth, updatedUser),
      fetchCalendarShiftsData(currentMonthStr, updatedAccounts, updatedUser),
    ]);
    if (updatedUser.workplace_code) {
      await fetchTeamMembers(updatedUser.workplace_code);
    }
  };

  // Update workplace schedule mode (weekly / fixed)
  const handleUpdateScheduleMode = async (mode: ScheduleMode) => {
    if (!currentUser) return;
    setCurrentUser((prev) => (prev ? { ...prev, schedule_mode: mode } : prev));
    try {
      const updated = await updateRateSettingsInSupabase(currentUser.id, { schedule_mode: mode });
      setCurrentUser(updated);
    } catch (err) {
      console.warn('Failed to persist schedule mode:', err);
    }
  };

  // Superadmin Action Handlers
  const handleSuperadminLogin = (adminUser?: User) => {
    setIsSuperadmin(true);
    setIsSuperadminOverviewOpen(true);
    localStorage.setItem('chaspik_is_superadmin', 'true');
    if (adminUser?.id) {
      localStorage.setItem('chaspik_superadmin_user_id', adminUser.id);
    }
    localStorage.setItem('chaspik_tg_id', 'superadmin');
  };

  const handleSuperadminSelectPoint = (point: { id: string; code: string; name: string }) => {
    triggerHaptic('medium');
    localStorage.setItem('point_id', point.id);
    localStorage.setItem('chaspik_superadmin_selected_point', JSON.stringify(point));

    const superUser: User = {
      id: 'superadmin-' + point.id,
      tg_id: 'superadmin',
      username: 'Admin',
      name: t.auth.superadminTitle,
      role: 'superadmin',
      role_title: t.auth.superadminRole,
      workplace_id: point.id,
      workplace_code: point.code,
      workplace_name: point.name,
      default_rate_type: 'hourly',
      hourly_rate: 0,
      shift_flat_rate: 0,
      sales_percent: 0,
      schedule_mode: 'weekly',
      fixed_pattern: '2/2',
      created_at: new Date().toISOString(),
      is_superadmin: true,
    };

    setCurrentUser(superUser);
    setIsSuperadminOverviewOpen(false);
    fetchShiftsData(activePointShiftsMonth, superUser);
    fetchTeamMembers(point.code);
  };

  const handleSuperadminPointUpdated = (point: { id: string; code: string; name: string }) => {
    if (currentUser?.is_superadmin && currentUser.workplace_id === point.id) {
      localStorage.setItem('chaspik_superadmin_selected_point', JSON.stringify(point));
      const updatedSuper: User = {
        ...currentUser,
        workplace_code: point.code,
        workplace_name: point.name,
      };
      setCurrentUser(updatedSuper);
      void Promise.all([
        fetchShiftsData(activePointShiftsMonth, updatedSuper),
        fetchTeamMembers(point.code),
      ]);
    }
  };

  const handleSuperadminPointDeleted = (point: { id: string; code: string; name: string }) => {
    let matchesStored = false;
    try {
      const savedPointStr = localStorage.getItem('chaspik_superadmin_selected_point');
      if (savedPointStr) {
        const parsed = JSON.parse(savedPointStr);
        if (
          parsed?.id === point.id ||
          String(parsed?.code || '').toUpperCase() === point.code.toUpperCase()
        ) {
          matchesStored = true;
        }
      }
      if (localStorage.getItem('point_id') === point.id) {
        matchesStored = true;
      }
    } catch {
      matchesStored = true;
    }

    const matchesCurrent =
      currentUser?.is_superadmin &&
      (currentUser.workplace_id === point.id ||
        String(currentUser.workplace_code || '').toUpperCase() === point.code.toUpperCase());

    if (matchesCurrent || matchesStored) {
      try {
        localStorage.removeItem('chaspik_superadmin_selected_point');
        localStorage.removeItem('point_id');
      } catch {
        // Ignore storage errors
      }
      setCurrentUser(null);
      setMyShifts([]);
      setAllPointShifts([]);
      setPlannedShifts([]);
      setTeamMembers([]);
      setStats({ totalEarned: 0, totalHours: 0, shiftsCount: 0 });
      setAllPointStats({ totalEarned: 0, totalHours: 0, shiftsCount: 0 });
      setPlanStats({ plannedTotalEarned: 0, plannedTotalHours: 0, plannedShiftsCount: 0 });
      setIsSuperadminOverviewOpen(true);
    }
  };

  const handleSuperadminLogout = () => {
    try {
      sessionStorage.setItem('chaspik_manual_logout', '1');
      localStorage.removeItem('chaspik_is_superadmin');
      localStorage.removeItem('chaspik_superadmin_user_id');
      localStorage.removeItem('chaspik_superadmin_selected_point');
      localStorage.removeItem('chaspik_tg_id');
      localStorage.removeItem('chaspik_user');
      localStorage.removeItem('chaspik_active_user_id');
      localStorage.removeItem('point_id');
      clearLegacyUserLocalCaches();
    } catch (e) {
      console.warn('Superadmin storage cleanup error:', e);
    }
    setIsSuperadmin(false);
    setIsSuperadminOverviewOpen(false);
    setCurrentUser(null);
    setLinkedAccounts([]);
    setIsAddPointModalOpen(false);
    setActiveTgId('');
    setMyShifts([]);
    setAllPointShifts([]);
    setPlannedShifts([]);
    setStats({ totalEarned: 0, totalHours: 0, shiftsCount: 0 });
    setAllPointStats({ totalEarned: 0, totalHours: 0, shiftsCount: 0 });
    setPlanStats({ plannedTotalEarned: 0, plannedTotalHours: 0, plannedShiftsCount: 0 });
  };

  // Logout handler
  const handleLogout = () => {
    if (isSuperadmin) {
      handleSuperadminLogout();
      return;
    }

    try {
      sessionStorage.setItem('chaspik_manual_logout', '1');
      localStorage.removeItem('chaspik_tg_id');
      localStorage.removeItem('chaspik_user');
      localStorage.removeItem('chaspik_active_user_id');
      localStorage.removeItem('chaspik_saved_accounts');
      localStorage.removeItem('point_id');
      clearLegacyUserLocalCaches();
    } catch (e) {
      console.warn('Storage clear notice:', e);
    }
    setCurrentUser(null);
    setLinkedAccounts([]);
    setIsAddPointModalOpen(false);
    setActiveTgId('');
    setMyShifts([]);
    setAllPointShifts([]);
    setAllMyShifts([]);
    setAllMyPlannedShifts([]);
    setMultiPointStats({ totalEarned: 0, totalHours: 0, shiftsCount: 0 });
    setStatsByPoint({});
    setCalendarPointFilter('ALL');
    setPlannedShifts([]);
    setStats({ totalEarned: 0, totalHours: 0, shiftsCount: 0 });
    setAllPointStats({ totalEarned: 0, totalHours: 0, shiftsCount: 0 });
    setPlanStats({ plannedTotalEarned: 0, plannedTotalHours: 0, plannedShiftsCount: 0 });
  };

  // Merge newly resolved point accounts without duplicates
  const mergeAccountsList = (existing: LinkedPointAccount[], incoming: LinkedPointAccount[]) => {
    const map = new Map<string, LinkedPointAccount>();
    [...existing, ...incoming].forEach((acc) => {
      const key = `${acc.workplace.code}___${acc.user.id}`;
      map.set(key, acc);
    });
    return Array.from(map.values());
  };

  // Multi-point resolution callback from StartScreen (login / Telegram / join / create)
  const handleAccountsResolved = (accounts: LinkedPointAccount[], selected: LinkedPointAccount) => {
    sessionStorage.removeItem('chaspik_manual_logout');
    const merged = accounts.length > 0 ? accounts : [selected];
    const nextAccounts = isAddPointModalOpen ? mergeAccountsList(linkedAccounts, merged) : merged;
    setLinkedAccounts(nextAccounts);
    setCalendarPointFilter('ALL');
    if (selected.user.language) applyProfileLanguageIfUnset(selected.user.language);
    setCurrentUser(selected.user);
    setIsAddPointModalOpen(false);

    const idToStore = selected.user.telegram_id || selected.user.username || selected.user.tg_id;
    if (idToStore) {
      setActiveTgId(idToStore);
      localStorage.setItem('chaspik_tg_id', idToStore);
    }
    localStorage.setItem('chaspik_active_user_id', selected.user.id);
    if (selected.workplace?.id) {
      localStorage.setItem('point_id', String(selected.workplace.id));
    }

    fetchShiftsData(activePointShiftsMonth, selected.user);
    fetchCalendarShiftsData(currentMonthStr, nextAccounts, selected.user);
    if (selected.user.workplace_code) {
      fetchTeamMembers(selected.user.workplace_code);
    }
  };

  // Switch between linked points (Header dropdown or TeamScheduleTab selector)
  const handleSwitchPoint = (account: LinkedPointAccount) => {
    setMyShifts([]);
    setAllPointShifts([]);
    setPlannedShifts([]);
    setStats({ totalEarned: 0, totalHours: 0, shiftsCount: 0 });
    setAllPointStats({ totalEarned: 0, totalHours: 0, shiftsCount: 0 });
    setPlanStats({ plannedTotalEarned: 0, plannedTotalHours: 0, plannedShiftsCount: 0 });

    if (account.user.language) applyProfileLanguageIfUnset(account.user.language);
    setCurrentUser(account.user);
    localStorage.setItem('chaspik_active_user_id', account.user.id);
    if (account.workplace?.id) {
      localStorage.setItem('point_id', String(account.workplace.id));
    }
    const idToStore = account.user.telegram_id || account.user.username || account.user.tg_id;
    if (idToStore) {
      localStorage.setItem('chaspik_tg_id', idToStore);
    }

    fetchShiftsData(activePointShiftsMonth, account.user);
    if (account.user.workplace_code) {
      fetchTeamMembers(account.user.workplace_code);
    }
  };

  // Callback after adding a new point directly inside active session (AddPointModal)
  const handlePointAddedFromModal = (
    addedAccount: LinkedPointAccount,
    allAccounts: LinkedPointAccount[]
  ) => {
    const merged = mergeAccountsList(linkedAccounts, allAccounts.length > 0 ? allAccounts : [addedAccount]);
    setLinkedAccounts(merged);
    setCalendarPointFilter('ALL');
    setIsAddPointModalOpen(false);

    // Switch Team Schedule active point to the newly added point if user is currently on team tab,
    // and always refresh multi-point calendar totals & shifts across all points
    if (activeTab === 'team') {
      handleSwitchPoint(addedAccount);
    }
    fetchCalendarShiftsData(currentMonthStr, merged, currentUser);
  };

  // Workplace joined callback
  const handleWorkplaceJoined = (workplace: any, user: User) => {
    const account: LinkedPointAccount = {
      user,
      workplace: {
        id: workplace?.id || user.workplace_id || user.workplace_code || '',
        code: workplace?.code || user.workplace_code || '',
        name: workplace?.name || user.workplace_name || user.workplace_code || '',
      },
    };
    handleAccountsResolved([account], account);
  };

  // 1. Initial Loading Spinner
  if (isInitializing) {
    return (
      <div key="loading-screen" className="min-h-screen bg-gray-50 dark:bg-neutral-950 flex flex-col items-center justify-center p-4">
        <div className="w-10 h-10 border-4 border-teal-500 border-t-transparent rounded-full animate-spin mb-3" />
        <span className="text-xs text-gray-400 font-semibold font-mono">{t.header.loadingApp}</span>
      </div>
    );
  }

  // 2. Superadmin Overview Screen (strictly accessible only when verified as Admin superadmin)
  if (isSuperadmin && (isSuperadminOverviewOpen || !currentUser?.workplace_code)) {
    return (
      <SuperadminPanel
        key="superadmin-panel-view"
        onSelectPoint={handleSuperadminSelectPoint}
        onPointUpdated={handleSuperadminPointUpdated}
        onPointDeleted={handleSuperadminPointDeleted}
        onUserUpdated={() => {
          void refreshWorkspaceData();
        }}
        onShiftsUpdated={() => {
          void refreshWorkspaceData();
        }}
        onLogout={handleSuperadminLogout}
        currentPointCode={currentUser?.workplace_code}
        onClose={
          currentUser?.workplace_code
            ? () => {
                setIsSuperadminOverviewOpen(false);
                void refreshWorkspaceData();
              }
            : undefined
        }
      />
    );
  }

  // 3. If not authorized in a workplace: Show Start Screen
  if (!currentUser) {
    const effectiveTgId = activeTgId || (getTelegramUser()?.id ? String(getTelegramUser()?.id) : `tg-${Math.floor(100000 + Math.random() * 900000)}`);
    return (
      <StartScreen
        key="start-screen-view"
        tgId={effectiveTgId}
        onSuccess={handleWorkplaceJoined}
        onAccountsResolved={handleAccountsResolved}
        onSuperadminLogin={handleSuperadminLogin}
      />
    );
  }

  const useMultiPointCalendar = !isSuperadmin && linkedAccounts.length > 0;
  const visibleCalendarShifts = isSuperadmin
    ? allPointShifts
    : useMultiPointCalendar
    ? calendarPointFilter === 'ALL'
      ? allMyShifts
      : allMyShifts.filter((s) => (s.workplace_code || s.workplace_id) === calendarPointFilter)
    : myShifts;
  const visibleCalendarPlannedShifts = isSuperadmin
    ? plannedShifts
    : useMultiPointCalendar
    ? calendarPointFilter === 'ALL'
      ? allMyPlannedShifts
      : allMyPlannedShifts.filter((ps) => (ps.workplace_code || ps.workplace_id) === calendarPointFilter)
    : plannedShifts;
  const visibleCalendarStats = isSuperadmin
    ? allPointStats
    : useMultiPointCalendar
    ? calendarPointFilter === 'ALL'
      ? multiPointStats
      : statsByPoint[calendarPointFilter] || { totalEarned: 0, totalHours: 0, shiftsCount: 0 }
    : stats;

  const shiftsOnEditingDate = visibleCalendarShifts.filter((s) => s.date === editingDate);
  const editingShift =
    editingShiftItem ||
    (!isSuperadmin && linkedAccounts.length <= 1 ? shiftsOnEditingDate[0] : undefined);

  const shiftModalDefaultPointCode = (() => {
    if (editingShift?.workplace_code) return editingShift.workplace_code;
    if (editingPrefillPlanned?.workplace_code) return editingPrefillPlanned.workplace_code;
    if (calendarPointFilter !== 'ALL') return calendarPointFilter;
    // Suggest the first point that doesn't yet have a shift on editingDate
    const usedCodes = new Set(shiftsOnEditingDate.map((s) => s.workplace_code || s.workplace_id));
    const unusedAcc = linkedAccounts.find((a) => !usedCodes.has(a.workplace.code));
    return unusedAcc?.workplace.code || currentUser.workplace_code;
  })();

  // 4. Main Interface with Bottom Tabs
  return (
    <div key={`app-main-${currentUser.id}-${activeTab}`} className="min-h-screen bg-gray-50 dark:bg-neutral-950 text-gray-900 dark:text-neutral-100 flex flex-col font-sans transition-colors selection:bg-teal-500 selection:text-white">
      {/* Mobile container centered on desktop */}
      <div className="w-full max-w-md mx-auto flex-1 flex flex-col bg-white dark:bg-neutral-900 shadow-2xl relative min-h-screen border-x border-gray-100 dark:border-neutral-800">
        
        {/* Superadmin Return Bar - Fully responsive, box-border, zero horizontal overflow */}
        {isSuperadmin && (
          <div className="w-full max-w-full box-border overflow-hidden bg-gradient-to-r from-purple-950 via-indigo-950 to-slate-900 text-white px-3 py-2.5 sm:px-4 sm:py-2.5 shadow-md sticky top-0 z-40 border-b border-purple-500/30">
            <div className="w-full max-w-full box-border flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              {/* Row 1: Compact badge + Current point name & code */}
              <div className="flex items-center gap-2 min-w-0 max-w-full flex-wrap">
                <span className="px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 font-mono font-black text-[9px] uppercase tracking-wider flex items-center gap-1 shadow-sm flex-shrink-0">
                  <span>⚡</span>
                  <span>{t.header.superadminBadge}</span>
                </span>
                <div className="flex items-center gap-1.5 min-w-0 text-xs font-bold text-white truncate">
                  <span className="text-purple-300/80 font-normal">{t.dashboard.pointPrefix}</span>
                  <span className="font-extrabold truncate text-white">
                    {currentUser.workplace_name || t.header.venueFallback}
                  </span>
                  {currentUser.workplace_code && (
                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-purple-900/60 text-purple-200 border border-purple-600/40 flex-shrink-0">
                      {currentUser.workplace_code}
                    </span>
                  )}
                </div>
              </div>

              {/* Row 2 on mobile / Right side on wider: Clean accessible button */}
              <div className="w-full sm:w-auto flex items-center justify-end flex-shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setIsSuperadminOverviewOpen(true);
                  }}
                  className="w-full sm:w-auto px-3.5 py-1.5 rounded-xl bg-purple-500/25 hover:bg-purple-500/40 active:scale-[0.98] border border-purple-400/35 text-white font-bold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer shadow-sm touch-manipulation select-none"
                  title={t.header.backToAllPointsTitle}
                >
                  <ArrowLeft className="w-3.5 h-3.5 text-purple-300 flex-shrink-0" />
                  <span>{t.header.backToPointsBtn.replace(/^←\s*/, '')}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* App Header with Logo, Point Switcher and Settings */}
        <Header
          user={currentUser}
          onlineCount={onlineCount}
          onOpenRateSettings={() => {
            if (!isSuperadmin) setRateSettingsOpen(true);
          }}
          isSuperadmin={isSuperadmin}
          linkedAccounts={linkedAccounts}
          onSwitchPoint={handleSwitchPoint}
          onAddPoint={() => setIsAddPointModalOpen(true)}
        />

        {/* Main Content Area */}
        <main className="flex-1 pb-24 overflow-y-auto">
          {activeTab === 'wallet' ? (
            <div key="tab-wallet-content" className="min-h-full flex flex-col justify-between">
              <div>
                {/* Financial Dashboard (FACTUAL SALARY ACROSS POINTS) */}
                <FinancialDashboard
                  stats={visibleCalendarStats}
                  monthName={currentMonthLocative}
                  user={
                    calendarPointFilter !== 'ALL'
                      ? linkedAccounts.find((a) => a.workplace.code === calendarPointFilter)?.user || currentUser
                      : currentUser
                  }
                  onOpenRateSettings={() => {
                    if (!isSuperadmin) setRateSettingsOpen(true);
                  }}
                  isSuperadmin={isSuperadmin}
                  linkedAccounts={linkedAccounts}
                  selectedPointFilter={calendarPointFilter}
                  onSelectPointFilter={setCalendarPointFilter}
                  onAddPoint={() => setIsAddPointModalOpen(true)}
                />

                {/* Month Interactive Calendar Grid (MULTI-POINT FACT + PLAN overlay) */}
                <CalendarMonth
                  currentDate={currentDate}
                  selectedDate={selectedDate}
                  shifts={visibleCalendarShifts}
                  plannedShifts={visibleCalendarPlannedShifts}
                  currentUser={currentUser}
                  linkedAccounts={linkedAccounts}
                  selectedPointFilter={calendarPointFilter}
                  isSuperadmin={isSuperadmin}
                  onSelectDate={(d) => setSelectedDate(d)}
                  onOpenShiftModal={handleOpenShiftModal}
                  onConfirmPlan={handleConfirmPlan}
                  onChangeMonth={handleChangeMonth}
                />
              </div>

              {/* Dedicated Logout Section above Bottom Navigation */}
              <div className="px-4 pt-4 pb-3 mt-4 border-t border-gray-100 dark:border-neutral-800/80">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('warning');
                    handleLogout();
                  }}
                  className="w-full py-3 px-4 rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/50 active:scale-[0.99] text-rose-600 dark:text-rose-400 font-bold text-sm flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{t.common.logout}</span>
                </button>
              </div>
            </div>
          ) : (
            /* Team Schedule & Shift Swap Exchange Tab (PLAN for active point) */
            <TeamScheduleTab
              key="tab-team-content"
              plannedShifts={plannedShifts}
              currentUser={currentUser}
              teamMembers={teamMembers}
              planStats={planStats}
              onlineCount={onlineCount}
              linkedAccounts={linkedAccounts}
              onSwitchPoint={handleSwitchPoint}
              onAddPoint={() => setIsAddPointModalOpen(true)}
              isSuperadmin={isSuperadmin}
              onTakeSwap={(shiftId) => handleSwapAction(shiftId, 'take')}
              onRequestSwap={(shiftId, note) => handleSwapAction(shiftId, 'request', note)}
              onCancelSwap={(shiftId) => handleSwapAction(shiftId, 'cancel')}
              onSavePlannedShift={handleSavePlannedShift}
              onDeletePlannedShift={handleDeletePlannedShift}
              onCommitWeeklyDraft={handleCommitWeeklyDraft}
              onGeneratePattern={handleGeneratePattern}
              onResetPattern={handleResetPattern}
              onOpenReportModal={() => setReportModalOpen(true)}
              onUpdateWorkplaceScheduleMode={handleUpdateScheduleMode}
              onViewingMonthChange={setTeamMonthStr}
            />
          )}
        </main>

        {/* Bottom Navigation Bar */}
        <nav className="fixed bottom-0 left-0 right-0 max-w-md mx-auto bg-white/95 dark:bg-neutral-900/95 backdrop-blur border-t border-gray-100 dark:border-neutral-800 px-6 py-2 z-40 flex items-center justify-around">
          {/* Tab 1: Календарь (ФАКТ) */}
          <button
            onClick={() => {
              triggerHaptic('light');
              setActiveTab('wallet');
              void refreshWorkspaceData();
            }}
            className={`flex flex-col items-center gap-1 py-1 transition-all ${
              activeTab === 'wallet'
                ? 'text-[#1E88E5] font-bold scale-105'
                : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 font-medium'
            }`}
          >
            <div className="relative">
              <CalendarDays className="w-5 h-5 stroke-[2.2]" />
            </div>
            <span className="text-[11px] leading-tight">{t.common.calendarTab}</span>
          </button>

          {/* Tab 2: Команда и График (ПЛАН) */}
          <button
            onClick={() => {
              triggerHaptic('light');
              setActiveTab('team');
              void refreshWorkspaceData();
            }}
            className={`flex flex-col items-center gap-1 py-1 transition-all ${
              activeTab === 'team'
                ? 'text-[#1E88E5] font-bold scale-105'
                : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 font-medium'
            }`}
          >
            <div className="relative">
              <Users className="w-5 h-5 stroke-[2.2]" />
              {/* Notification badge if any coworker planned shift is seeking swap */}
              {plannedShifts.some((s) => s.swap_status === 'seeking_swap' && s.user_id !== currentUser?.id) && (
                <div className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-500 ring-2 ring-white dark:ring-neutral-900 animate-pulse" />
              )}
            </div>
            <span className="text-[11px] leading-tight">{t.common.teamTab}</span>
          </button>
        </nav>

        {/* Modals */}
        {shiftModalOpen && (
          <ShiftModal
            isOpen={shiftModalOpen}
            dateStr={editingDate}
            existingShift={editingShift}
            prefillFromPlan={editingPrefillPlanned}
            currentUser={currentUser}
            teamMembers={teamMembers}
            isSuperadmin={isSuperadmin}
            linkedAccounts={linkedAccounts}
            defaultPointCode={shiftModalDefaultPointCode}
            onClose={() => {
              setShiftModalOpen(false);
              setEditingShiftItem(undefined);
              setEditingPrefillPlanned(undefined);
            }}
            onSave={handleSaveShift}
            onDelete={handleDeleteShift}
            onSwapAction={(id, act, note) => handleSwapAction(id, act, note)}
          />
        )}

        {rateSettingsOpen && currentUser && !isSuperadmin && (
          <RateSettingsModal
            isOpen={rateSettingsOpen}
            user={currentUser}
            onlineCount={onlineCount}
            onlineUsers={onlineUsers}
            onClose={() => setRateSettingsOpen(false)}
            onSave={handleSaveRateSettings}
          />
        )}

        {reportModalOpen && currentUser && (
          <ExportSummaryModal
            isOpen={reportModalOpen}
            onClose={() => setReportModalOpen(false)}
            month={currentMonthStr}
            tgId={currentUser.tg_id}
            currency={currentUser.currency}
          />
        )}

        {isAddPointModalOpen && currentUser && !isSuperadmin && (
          <AddPointModal
            isOpen={isAddPointModalOpen}
            currentUser={currentUser}
            linkedAccounts={linkedAccounts}
            onClose={() => setIsAddPointModalOpen(false)}
            onPointAdded={handlePointAddedFromModal}
          />
        )}

      </div>
    </div>
  );
}
