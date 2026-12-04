import React, { useState, useEffect } from 'react';
import {
  KeyRound,
  PlusCircle,
  LogIn,
  ArrowRight,
  CheckCircle2,
  Copy,
  Users,
  Search,
  Building2,
  Lock,
  ArrowLeft,
  X,
  Eye,
  EyeOff,
} from 'lucide-react';
import { User, LinkedPointAccount } from '../types';
import { triggerHaptic, getTelegramUser, getTelegramFullName, TelegramWebAppUser } from '../lib/telegram';
import { BrandLogo } from './BrandLogo';
import { LanguageSwitcher } from './LanguageSwitcher';
import { useLanguage } from '../contexts/LanguageContext';
import { getCurrencySymbol } from '../lib/currency';
import confetti from 'canvas-confetti';
import {
  createPointInSupabase,
  joinPointInSupabase,
  profileLoginInSupabase,
  fetchTeamMembersFromSupabase,
  fetchUserAccountsByTelegramId,
  linkTelegramToExistingAccountInSupabase,
  fetchLinkedAccountsForUser,
  getDuplicateUsernameMessage,
  isDuplicateUsernameError,
  validatePasswordStrength,
} from '../services/supabaseService';

interface StartScreenProps {
  tgId: string;
  onSuccess: (workplace: any, user: User) => void;
  onAccountsResolved?: (accounts: LinkedPointAccount[], selected: LinkedPointAccount) => void;
  onSuperadminLogin?: (adminUser?: User) => void;
  initialForm?: 'none' | 'create' | 'join' | 'login';
  onCancel?: () => void;
}

const TelegramIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" />
  </svg>
);

export const StartScreen: React.FC<StartScreenProps> = ({
  tgId,
  onSuccess,
  onAccountsResolved,
  onSuperadminLogin,
  initialForm = 'none',
  onCancel,
}) => {
  const { t } = useLanguage();
  const [activeForm, setActiveForm] = useState<'none' | 'create' | 'join' | 'login'>(initialForm);

  // Sub-mode for login: 'direct' (by login + password) or 'point_team' (by point code + select user from Supabase)
  const [loginMode, setLoginMode] = useState<'direct' | 'point_team'>('direct');

  // Direct Profile Login states
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Point Team Lookup states
  const [lookupPointCode, setLookupPointCode] = useState('');
  const [pointEmployees, setPointEmployees] = useState<User[] | null>(null);
  const [isSearchingPoint, setIsSearchingPoint] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState<User | null>(null);
  const [employeePassword, setEmployeePassword] = useState('');
  const [showEmployeePassword, setShowEmployeePassword] = useState(false);

  // Creation form states
  const [createPointName, setCreatePointName] = useState('');
  const [createPinCode, setCreatePinCode] = useState('');
  const [createUserName, setCreateUserName] = useState('');
  const [createUsername, setCreateUsername] = useState('');
  const [createPassword, setCreatePassword] = useState('');
  const [showCreatePassword, setShowCreatePassword] = useState(false);
  const [createRoleTitle, setCreateRoleTitle] = useState('');
  const [createHourlyRate, setCreateHourlyRate] = useState<number | ''>('');

  // Join form states
  const [joinPointCode, setJoinPointCode] = useState('');
  const [joinPinCode, setJoinPinCode] = useState('');
  const [joinUserName, setJoinUserName] = useState('');
  const [joinUsername, setJoinUsername] = useState('');
  const [joinPassword, setJoinPassword] = useState('');
  const [showJoinPassword, setShowJoinPassword] = useState(false);
  const [joinRoleTitle, setJoinRoleTitle] = useState('');
  const [joinHourlyRate, setJoinHourlyRate] = useState<number | ''>('');

  // Success modal for created point
  const [createdPoint, setCreatedPoint] = useState<{ code: string; name: string; pin: string } | null>(null);
  const [pendingUser, setPendingUser] = useState<User | null>(null);
  const [pendingAccounts, setPendingAccounts] = useState<LinkedPointAccount[] | null>(null);

  // Telegram WebApp authorization & binding states
  const [telegramUnlinkedUser, setTelegramUnlinkedUser] = useState<TelegramWebAppUser | null>(null);
  const [tgBindMode, setTgBindMode] = useState<'choice' | 'link_existing'>('choice');
  const [bindUsername, setBindUsername] = useState('');
  const [bindPassword, setBindPassword] = useState('');
  const [showBindPassword, setShowBindPassword] = useState(false);

  // Multi-point selection state when Telegram or login matches >1 point
  const [multiPointChoices, setMultiPointChoices] = useState<LinkedPointAccount[] | null>(null);

  // Explicit Telegram auto-fill & bind states on Create / Join screens
  const [createTgLink, setCreateTgLink] = useState<{ telegram_id: string; tg_username?: string; tg_name?: string } | null>(null);
  const [joinTgLink, setJoinTgLink] = useState<{ telegram_id: string; tg_username?: string; tg_name?: string } | null>(null);
  const [tgNotice, setTgNotice] = useState('');

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  // Clean up any legacy cached multi-profile accounts on shared devices on mount
  useEffect(() => {
    try {
      localStorage.removeItem('chaspik_saved_accounts');
    } catch (e) {
      console.warn('Storage cleanup notice:', e);
    }
  }, []);

  // Helper to validate Latin letters for username
  const validateLatinUsername = (val: string): boolean => {
    const latinRegex = /^[a-zA-Z0-9_@.-]+$/;
    return latinRegex.test(val);
  };

  // Unified completion handler storing active user/point and resolving linked accounts
  const finishAuth = (accounts: LinkedPointAccount[], selected: LinkedPointAccount) => {
    try {
      sessionStorage.removeItem('chaspik_manual_logout');
      localStorage.setItem('chaspik_active_user_id', selected.user.id);
      if (selected.workplace?.id) {
        localStorage.setItem('point_id', String(selected.workplace.id));
      }
      localStorage.setItem(
        'chaspik_tg_id',
        selected.user.telegram_id || selected.user.username || selected.user.tg_id
      );
    } catch (e) {
      console.warn('Auth storage warning:', e);
    }

    if (onAccountsResolved) {
      onAccountsResolved(accounts, selected);
    } else {
      onSuccess(selected.workplace, selected.user);
    }
  };

  // Fill Create/Join fields from Telegram WebApp & prepare Telegram binding
  const handleFillTelegramForCreate = () => {
    setError('');
    setTgNotice('');
    const tg = getTelegramUser();
    if (!tg?.id) {
      setError(t.auth.telegramRequiredError);
      triggerHaptic('error');
      return;
    }

    triggerHaptic('success');
    const fullName = getTelegramFullName(tg);
    if (fullName) {
      setCreateUserName(fullName);
    }
    if (!createUsername.trim() && tg.username && validateLatinUsername(tg.username)) {
      setCreateUsername(tg.username);
    }
    setCreateTgLink({
      telegram_id: String(tg.id),
      tg_username: tg.username,
      tg_name: fullName,
    });
    setTgNotice(`${t.auth.telegramLinkedNoticePrefix} ${fullName || '@' + tg.username || tg.id} (ID ${tg.id})`);
  };

  const handleFillTelegramForJoin = () => {
    setError('');
    setTgNotice('');
    const tg = getTelegramUser();
    if (!tg?.id) {
      setError(t.auth.telegramRequiredError);
      triggerHaptic('error');
      return;
    }

    triggerHaptic('success');
    const fullName = getTelegramFullName(tg);
    if (fullName) {
      setJoinUserName(fullName);
    }
    if (!joinUsername.trim() && tg.username && validateLatinUsername(tg.username)) {
      setJoinUsername(tg.username);
    }
    setJoinTgLink({
      telegram_id: String(tg.id),
      tg_username: tg.username,
      tg_name: fullName,
    });
    setTgNotice(`${t.auth.telegramLinkedNoticePrefix} ${fullName || '@' + tg.username || tg.id} (ID ${tg.id})`);
  };

  // Sign in via Telegram WebApp (reads id/name/username, searches Supabase by telegram_id)
  const handleTelegramLogin = async () => {
    setError('');
    setTgNotice('');
    setMultiPointChoices(null);
    setTelegramUnlinkedUser(null);

    const tg = getTelegramUser();
    if (!tg?.id) {
      setError(t.auth.telegramUserUnavailableError);
      triggerHaptic('error');
      return;
    }

    setIsLoading(true);
    triggerHaptic('medium');

    try {
      const accounts = await fetchUserAccountsByTelegramId(String(tg.id));
      if (accounts.length === 1) {
        triggerHaptic('success');
        finishAuth(accounts, accounts[0]);
      } else if (accounts.length > 1) {
        triggerHaptic('success');
        setMultiPointChoices(accounts);
      } else {
        triggerHaptic('light');
        setTelegramUnlinkedUser(tg);
        setTgBindMode('choice');
        setBindUsername(tg.username && validateLatinUsername(tg.username) ? tg.username : '');
        setBindPassword('');
      }
    } catch (err: any) {
      setError(err.message || t.auth.telegramAuthError);
      triggerHaptic('error');
    } finally {
      setIsLoading(false);
    }
  };

  // Link Telegram account to an existing login + password profile
  const handleLinkTelegramToExisting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!telegramUnlinkedUser) return;
    setError('');
    setIsLoading(true);
    triggerHaptic('medium');

    try {
      const accounts = await linkTelegramToExistingAccountInSupabase({
        username: bindUsername.trim(),
        password: bindPassword.trim(),
        tgUser: telegramUnlinkedUser,
      });

      triggerHaptic('success');
      if (accounts.length === 1) {
        finishAuth(accounts, accounts[0]);
      } else if (accounts.length > 1) {
        setTelegramUnlinkedUser(null);
        setMultiPointChoices(accounts);
      }
    } catch (err: any) {
      setError(err.message || t.auth.telegramLinkError);
      triggerHaptic('error');
    } finally {
      setIsLoading(false);
    }
  };

  // Switch from unlinked Telegram state directly to Join or Create with auto-filled TG fields
  const handleStartNewAccountFromTelegram = (target: 'join' | 'create') => {
    if (!telegramUnlinkedUser) return;
    triggerHaptic('light');
    const fullName = getTelegramFullName(telegramUnlinkedUser);
    const validLogin =
      telegramUnlinkedUser.username && validateLatinUsername(telegramUnlinkedUser.username)
        ? telegramUnlinkedUser.username
        : '';
    const linkInfo = {
      telegram_id: String(telegramUnlinkedUser.id),
      tg_username: telegramUnlinkedUser.username,
      tg_name: fullName,
    };

    if (target === 'join') {
      if (fullName && !joinUserName.trim()) setJoinUserName(fullName);
      if (validLogin && !joinUsername.trim()) setJoinUsername(validLogin);
      setJoinTgLink(linkInfo);
    } else {
      if (fullName && !createUserName.trim()) setCreateUserName(fullName);
      if (validLogin && !createUsername.trim()) setCreateUsername(validLogin);
      setCreateTgLink(linkInfo);
    }

    setTgNotice(`${t.auth.telegramWillBindPrefix} ${fullName || '@' + telegramUnlinkedUser.username || telegramUnlinkedUser.id}`);
    setTelegramUnlinkedUser(null);
    setError('');
    setActiveForm(target);
  };

  // Handle creating a new point directly in Supabase
  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const trimmedUsername = createUsername.trim();
    if (!trimmedUsername) {
      setError(t.auth.enterPersonalLoginRequired);
      return;
    }
    if (!validateLatinUsername(trimmedUsername)) {
      setError(t.auth.latinLoginInvalidCreate);
      return;
    }

    const passValidation = validatePasswordStrength(createPassword);
    if (!passValidation.isValid) {
      setError(passValidation.message || t.auth.passwordRuleHint);
      triggerHaptic('error');
      return;
    }

    setIsLoading(true);
    triggerHaptic('medium');

    try {
      const { user, workplace } = await createPointInSupabase({
        name: createPointName.trim(),
        pin_code: createPinCode.trim(),
        user_name: createUserName.trim(),
        username: trimmedUsername,
        password: createPassword.trim(),
        role_title: createRoleTitle.trim() || t.common.employee,
        hourly_rate: Number(createHourlyRate) || 350,
        tg_id: createTgLink?.telegram_id || tgId || trimmedUsername,
        telegram_id: createTgLink?.telegram_id,
        tg_username: createTgLink?.tg_username,
        tg_name: createTgLink?.tg_name,
      });

      confetti({
        particleCount: 50,
        spread: 70,
        origin: { y: 0.6 },
      });

      sessionStorage.removeItem('chaspik_manual_logout');
      localStorage.setItem('chaspik_active_user_id', user.id);
      localStorage.setItem('chaspik_tg_id', user.telegram_id || user.username || user.tg_id);

      const currentAccount: LinkedPointAccount = { user, workplace };
      let allAccounts = [currentAccount];
      try {
        const fetched = await fetchLinkedAccountsForUser(user);
        if (fetched.length > 0) {
          allAccounts = fetched;
        }
      } catch {
        // Fallback to single current account
      }

      setCreatedPoint({
        code: workplace.code,
        name: workplace.name,
        pin: createPinCode.trim(),
      });
      setPendingUser(user);
      setPendingAccounts(allAccounts);
    } catch (err: any) {
      if (isDuplicateUsernameError(err)) {
        setError(getDuplicateUsernameMessage());
      } else {
        setError(err.message || t.auth.createPointErrorFallback);
      }
      triggerHaptic('error');
    } finally {
      setIsLoading(false);
    }
  };

  // Handle joining existing point directly in Supabase
  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanCode = joinPointCode.trim().toUpperCase();
    const cleanPin = joinPinCode.trim();
    const cleanUsername = joinUsername.trim();
    const cleanPassword = joinPassword.trim() || cleanPin;

    if (!cleanCode) {
      setError(t.errors.enterPointCode);
      return;
    }
    if (!cleanPin) {
      setError(t.errors.enterPointPin);
      return;
    }
    if (!cleanUsername) {
      setError(t.auth.enterPersonalLoginRequired);
      return;
    }
    if (!validateLatinUsername(cleanUsername)) {
      setError(t.auth.latinLoginInvalidJoin);
      return;
    }

    setIsLoading(true);
    triggerHaptic('medium');

    try {
      const { user, workplace } = await joinPointInSupabase({
        code: cleanCode,
        pin_code: cleanPin,
        username: cleanUsername,
        password: cleanPassword,
        user_name: joinUserName.trim() || cleanUsername,
        role_title: joinRoleTitle.trim() || t.common.employee,
        hourly_rate: Number(joinHourlyRate) || 350,
        tg_id: joinTgLink?.telegram_id || tgId || cleanUsername,
        telegram_id: joinTgLink?.telegram_id,
        tg_username: joinTgLink?.tg_username,
        tg_name: joinTgLink?.tg_name,
      });

      triggerHaptic('success');
      const currentAccount: LinkedPointAccount = { user, workplace };
      let allAccounts = [currentAccount];
      try {
        const fetched = await fetchLinkedAccountsForUser(user);
        if (fetched.length > 0) {
          allAccounts = fetched;
        }
      } catch {
        // Fallback to single account
      }
      finishAuth(allAccounts, currentAccount);
    } catch (err: any) {
      if (isDuplicateUsernameError(err)) {
        setError(getDuplicateUsernameMessage());
      } else {
        setError(err.message || t.auth.joinLoginFailedFallback);
      }
      triggerHaptic('error');
    } finally {
      setIsLoading(false);
    }
  };

  // Handle profile login directly by username & password in Supabase
  const handleProfileLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanUser = loginUsername.trim();
    const cleanPass = loginPassword.trim();

    if (!cleanUser || !cleanPass) {
      setError(t.auth.enterLoginAndPasswordError);
      return;
    }

    setIsLoading(true);
    triggerHaptic('medium');

    try {
      const { user, workplace, allAccounts } = await profileLoginInSupabase(
        cleanUser,
        cleanPass
      );

      triggerHaptic('success');
      if (user.is_superadmin && user.username?.toLowerCase() === 'admin') {
        sessionStorage.removeItem('chaspik_manual_logout');
        localStorage.setItem('chaspik_is_superadmin', 'true');
        localStorage.setItem('chaspik_superadmin_user_id', user.id);
        localStorage.setItem('chaspik_tg_id', 'superadmin');
        if (onSuperadminLogin) {
          onSuperadminLogin(user);
          return;
        }
      }

      const resolvedAccounts =
        allAccounts && allAccounts.length > 0 ? allAccounts : [{ user, workplace }];

      if (resolvedAccounts.length > 1) {
        setMultiPointChoices(resolvedAccounts);
      } else {
        finishAuth(resolvedAccounts, resolvedAccounts[0]);
      }
    } catch (err: any) {
      setError(err.message || t.auth.profileLoginFailedFallback);
      triggerHaptic('error');
    } finally {
      setIsLoading(false);
    }
  };

  // Handle searching point employees live from Supabase
  const handleSearchPointEmployees = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const code = lookupPointCode.trim().toUpperCase();
    if (!code) {
      setError(t.auth.enterVenueCodeError);
      return;
    }
    setError('');
    setIsSearchingPoint(true);
    setSelectedEmployee(null);
    setEmployeePassword('');

    try {
      triggerHaptic('light');
      const members = await fetchTeamMembersFromSupabase(code);
      setPointEmployees(members);
      if (members.length === 0) {
        setError(t.auth.employeesNotFoundError);
      }
    } catch (err: any) {
      console.error(err);
      setError(err.message || t.auth.searchEmployeesErrorFallback);
      triggerHaptic('error');
    } finally {
      setIsSearchingPoint(false);
    }
  };

  // Handle password verification when an employee is selected from the team list
  const handleEmployeePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmployee) return;
    if (!employeePassword.trim()) {
      setError(t.auth.enterPasswordError);
      return;
    }

    setError('');
    setIsLoading(true);
    triggerHaptic('medium');

    try {
      const { user, workplace, allAccounts } = await profileLoginInSupabase(
        selectedEmployee.username || selectedEmployee.tg_id,
        employeePassword.trim()
      );

      triggerHaptic('success');
      const currentAccount: LinkedPointAccount = { user, workplace };
      const accounts =
        allAccounts && allAccounts.length > 0 ? allAccounts : [currentAccount];
      finishAuth(accounts, currentAccount);
    } catch (err: any) {
      setError(err.message || t.errors.wrongPassword);
      triggerHaptic('error');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopyCode = () => {
    if (!createdPoint) return;
    navigator.clipboard.writeText(
      `${t.auth.shareInviteCopyTemplatePoint} ${createdPoint.name}\n${t.auth.shareInviteCopyTemplateCode} ${createdPoint.code}\n${t.auth.shareInviteCopyTemplatePin} ${createdPoint.pin}`
    );
    setCopiedCode(true);
    triggerHaptic('light');
    setTimeout(() => setCopiedCode(false), 2000);
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-neutral-950 flex flex-col justify-center items-center p-4">
      <div className="w-full max-w-md bg-white dark:bg-neutral-900 rounded-3xl p-6 shadow-2xl border border-gray-100 dark:border-neutral-800 text-gray-900 dark:text-gray-100 relative">
        <div className="flex justify-end mb-2">
          <LanguageSwitcher variant="subtle" size="sm" />
        </div>

        {/* Brand Logo & Slogan */}
        <div className="text-center mb-6">
          <div className="flex justify-center mb-2">
            <BrandLogo size="lg" showSubtitle={true} />
          </div>

          <p className="text-xs text-gray-500 dark:text-gray-400 mt-2 max-w-xs mx-auto leading-relaxed">
            {t.auth.welcomeSubtitle}
          </p>
        </div>

        {/* Created Workplace Success Modal */}
        {createdPoint && pendingUser ? (
          <div key="created-point-view" className="space-y-4 py-2 animate-in zoom-in-95 duration-200">
            <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-center">
              <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-2" />
              <h3 className="text-lg font-bold text-emerald-900 dark:text-emerald-200 font-sans">
                {t.auth.pointCreatedBadge}
              </h3>
              <p className="text-xs text-emerald-700 dark:text-emerald-300 mt-1">
                {createdPoint.name}
              </p>

              {/* Code Box */}
              <div className="my-3 p-3 bg-white dark:bg-neutral-900 rounded-xl border border-emerald-300 dark:border-emerald-700 flex flex-col items-center">
                <span className="text-[10px] text-gray-400 uppercase font-semibold">{t.auth.uniquePointCodeTitle}</span>
                <span className="text-2xl font-mono font-extrabold text-teal-600 dark:text-teal-400 tracking-wider">
                  {createdPoint.code}
                </span>
                <span className="text-xs text-gray-500 mt-1">
                  {t.auth.pinCodeForColleaguesLabel} <b className="font-mono text-gray-700 dark:text-gray-300">{createdPoint.pin}</b>
                </span>
              </div>

              <button
                type="button"
                onClick={handleCopyCode}
                className="w-full py-2.5 px-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition"
              >
                <Copy className="w-4 h-4" />
                <span>{copiedCode ? t.auth.dataCopiedBtn : t.auth.copyCodeAndPinBtn}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('medium');
                const selected: LinkedPointAccount = {
                  user: pendingUser,
                  workplace: {
                    id: pendingUser.workplace_id || createdPoint.code,
                    code: createdPoint.code,
                    name: createdPoint.name,
                  },
                };
                finishAuth(pendingAccounts && pendingAccounts.length > 0 ? pendingAccounts : [selected], selected);
              }}
              className="w-full py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm shadow-lg shadow-emerald-500/25 transition flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <span>{t.auth.enterAppBtn}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        ) : activeForm === 'none' ? (
          /* Main 3-Action Choice Screen */
          <div key="actions-choice-view" className="space-y-3 pt-2">
            {onCancel && (
              <div className="flex items-center justify-between pb-2 mb-1 border-b border-gray-100 dark:border-neutral-800">
                <span className="text-xs font-bold text-gray-500 dark:text-gray-400">
                  {t.auth.addAnotherPointHeader}
                </span>
                <button
                  type="button"
                  onClick={onCancel}
                  className="text-xs font-semibold text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{t.common.close}</span>
                </button>
              </div>
            )}
            {/* Action 1: Create New Point */}
            <button
              onClick={() => {
                triggerHaptic('light');
                setActiveForm('create');
                setError('');
              }}
              className="w-full p-4 rounded-2xl border-2 border-orange-500/30 hover:border-orange-500 bg-orange-50/50 dark:bg-orange-950/20 text-left transition group active:scale-[0.99] flex items-center justify-between cursor-pointer"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-orange-500 text-white flex items-center justify-center shadow-md shadow-orange-500/30 flex-shrink-0">
                  <PlusCircle className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <div className="text-base font-extrabold text-gray-900 dark:text-white font-sans group-hover:text-orange-500 transition">
                    {t.auth.createPointCardTitle}
                  </div>
                  <div className="text-[11px] text-gray-500 dark:text-gray-400">
                    {t.auth.createPointCardSub}
                  </div>
                </div>
              </div>
              <ArrowRight className="w-5 h-5 text-gray-400 group-hover:text-orange-500 group-hover:translate-x-1 transition flex-shrink-0" />
            </button>

            {/* Action 2: Join by Point Code */}
            <button
              onClick={() => {
                triggerHaptic('light');
                setActiveForm('join');
                setError('');
              }}
              className="w-full p-4 rounded-2xl border-2 border-teal-500/30 hover:border-teal-500 bg-teal-50/50 dark:bg-teal-950/20 text-left transition group active:scale-[0.99] flex items-center justify-between cursor-pointer"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-teal-600 text-white flex items-center justify-center shadow-md shadow-teal-600/30 flex-shrink-0">
                  <LogIn className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <div className="text-base font-extrabold text-gray-900 dark:text-white font-sans group-hover:text-teal-500 transition">
                    {t.auth.joinPointCardTitle}
                  </div>
                  <div className="text-[11px] text-gray-500 dark:text-gray-400">
                    {t.auth.joinPointCardSub}
                  </div>
                </div>
              </div>
              <ArrowRight className="w-5 h-5 text-gray-400 group-hover:text-teal-500 group-hover:translate-x-1 transition flex-shrink-0" />
            </button>

            {/* Action 3: Profile Login / Already Have Account */}
            <button
              onClick={() => {
                triggerHaptic('light');
                setActiveForm('login');
                setError('');
                setSelectedEmployee(null);
                setEmployeePassword('');
              }}
              className="w-full p-4 rounded-2xl border-2 border-blue-500/30 hover:border-blue-500 bg-blue-50/50 dark:bg-blue-950/20 text-left transition group active:scale-[0.99] flex items-center justify-between cursor-pointer"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-md shadow-blue-600/30 flex-shrink-0">
                  <KeyRound className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <div className="text-base font-extrabold text-gray-900 dark:text-white font-sans group-hover:text-blue-500 transition flex items-center gap-1.5">
                    <span>🔑 {t.auth.loginProfileCardTitle}</span>
                  </div>
                  <div className="text-[11px] text-gray-500 dark:text-gray-400">
                    {t.auth.loginProfileCardSub}
                  </div>
                </div>
              </div>
              <ArrowRight className="w-5 h-5 text-gray-400 group-hover:text-blue-500 group-hover:translate-x-1 transition flex-shrink-0" />
            </button>
          </div>
        ) : activeForm === 'login' ? (
          /* Profile Login Form: Direct by username+password OR search point members from Supabase */
          <div key="login-form-view">
            <div className="flex items-center justify-between mb-4 pb-2 border-b border-gray-100 dark:border-neutral-800">
              <h3 className="text-base font-extrabold font-sans flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-blue-500" />
                <span>{t.auth.loginTitle}</span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  setActiveForm('none');
                  setSelectedEmployee(null);
                  setMultiPointChoices(null);
                  setTelegramUnlinkedUser(null);
                  setError('');
                }}
                className="text-xs font-semibold text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 cursor-pointer"
              >
                {t.common.back}
              </button>
            </div>

            {error && (
              <div className="mb-3 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/50 text-rose-600 dark:text-rose-300 text-xs text-center font-medium">
                {error}
              </div>
            )}

            {multiPointChoices ? (
              /* Multi-point picker when Telegram ID or login is linked to 2+ points */
              <div className="space-y-3 animate-in fade-in duration-200">
                <div className="p-3 rounded-2xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/60">
                  <div className="text-xs font-extrabold text-sky-900 dark:text-sky-200">
                    {t.auth.foundMultiplePointsPrefix} ({multiPointChoices.length})
                  </div>
                  <div className="text-[11px] text-sky-700 dark:text-sky-300 mt-0.5">
                    {t.auth.foundMultiplePointsHint}
                  </div>
                </div>

                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {multiPointChoices.map((acc) => (
                    <button
                      type="button"
                      key={`${acc.workplace.code}-${acc.user.id}`}
                      onClick={() => {
                        triggerHaptic('medium');
                        finishAuth(multiPointChoices, acc);
                      }}
                      className="w-full p-3 rounded-2xl bg-gray-50 dark:bg-neutral-800/80 border border-gray-200 dark:border-neutral-700 hover:border-sky-500 flex items-center justify-between text-left transition cursor-pointer group"
                    >
                      <div>
                        <div className="text-sm font-extrabold text-gray-900 dark:text-white flex items-center gap-1.5">
                          <Building2 className="w-4 h-4 text-sky-600" />
                          <span>{acc.workplace.name}</span>
                        </div>
                        <div className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 flex items-center gap-2">
                          <span className="font-mono font-bold text-teal-600 dark:text-teal-400">{acc.workplace.code}</span>
                          <span>•</span>
                          <span>{acc.user.name} ({acc.user.role_title})</span>
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-gray-400 group-hover:text-sky-500 group-hover:translate-x-0.5 transition" />
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setMultiPointChoices(null);
                    setError('');
                  }}
                  className="w-full py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 text-xs font-bold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-neutral-800 transition cursor-pointer"
                >
                  {t.auth.backToLoginBtn}
                </button>
              </div>
            ) : telegramUnlinkedUser ? (
              /* Telegram ID is not yet linked to any profile -> link existing OR create new */
              <div className="space-y-3 animate-in fade-in duration-200">
                <div className="p-3.5 rounded-2xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/60">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-sky-500 text-white flex items-center justify-center shadow-sm">
                      <TelegramIcon className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-xs font-extrabold text-gray-900 dark:text-white">
                        {getTelegramFullName(telegramUnlinkedUser) || t.auth.telegramUserFallback}
                      </div>
                      <div className="text-[10px] font-mono text-sky-700 dark:text-sky-300">
                        {telegramUnlinkedUser.username ? `@${telegramUnlinkedUser.username} • ` : ''}
                        ID: {telegramUnlinkedUser.id}
                      </div>
                    </div>
                  </div>
                  <p className="text-[11px] text-sky-800 dark:text-sky-200 mt-2 leading-relaxed">
                    {t.auth.telegramUnlinkedFoundBody}
                  </p>
                </div>

                {tgBindMode === 'choice' ? (
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setTgBindMode('link_existing');
                        setError('');
                      }}
                      className="w-full py-3 px-4 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-md shadow-blue-500/20 flex items-center justify-center gap-2 transition cursor-pointer"
                    >
                      <KeyRound className="w-4 h-4" />
                      <span>{t.auth.linkExistingProfileBtn}</span>
                    </button>

                    <div className="p-3 rounded-2xl bg-gray-50 dark:bg-neutral-800/70 border border-gray-200 dark:border-neutral-700 space-y-2">
                      <div className="text-[11px] font-bold text-gray-600 dark:text-gray-300 text-center">
                        {t.auth.linkAccountChoiceHint}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => handleStartNewAccountFromTelegram('join')}
                          className="py-2.5 px-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-[11px] flex items-center justify-center gap-1 transition cursor-pointer"
                        >
                          <LogIn className="w-3.5 h-3.5" />
                          <span>{t.auth.byPointCodeBtn}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStartNewAccountFromTelegram('create')}
                          className="py-2.5 px-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-bold text-[11px] flex items-center justify-center gap-1 transition cursor-pointer"
                        >
                          <PlusCircle className="w-3.5 h-3.5" />
                          <span>{t.auth.createPointBtn}</span>
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setTelegramUnlinkedUser(null);
                        setError('');
                      }}
                      className="w-full py-2 text-xs font-semibold text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 cursor-pointer"
                    >
                      {t.common.cancel}
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleLinkTelegramToExisting} className="space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                        {t.auth.existingLoginLabel}
                      </label>
                      <input
                        type="text"
                        required
                        placeholder={t.auth.loginPlaceholder}
                        value={bindUsername}
                        onChange={(e) => setBindUsername(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm font-semibold font-mono focus:ring-2 focus:ring-blue-500 outline-none text-gray-900 dark:text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                        {t.auth.profilePasswordLabel}
                      </label>
                      <div className="relative">
                        <input
                          type={showBindPassword ? 'text' : 'password'}
                          required
                          placeholder="••••••••"
                          value={bindPassword}
                          onChange={(e) => setBindPassword(e.target.value)}
                          className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm focus:ring-2 focus:ring-blue-500 outline-none text-gray-900 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => setShowBindPassword(!showBindPassword)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-0.5 cursor-pointer"
                        >
                          {showBindPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setTgBindMode('choice');
                          setError('');
                        }}
                        className="w-1/3 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 text-xs font-bold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-neutral-800 transition cursor-pointer"
                      >
                        {t.common.back}
                      </button>
                      <button
                        type="submit"
                        disabled={isLoading}
                        className="w-2/3 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-extrabold text-xs shadow-md shadow-sky-500/25 flex items-center justify-center gap-1.5 transition cursor-pointer"
                      >
                        <TelegramIcon className="w-4 h-4" />
                        <span>{isLoading ? t.auth.bindingBtn : t.auth.linkAndLoginBtn}</span>
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ) : (
              <>
                {/* Quick Telegram Login CTA */}
                <button
                  type="button"
                  onClick={handleTelegramLogin}
                  disabled={isLoading}
                  className="w-full py-3 px-4 mb-3 rounded-2xl bg-[#229ED9] hover:bg-[#1d8ec4] active:scale-[0.99] text-white font-extrabold text-sm shadow-md shadow-sky-500/25 transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  <TelegramIcon className="w-4 h-4" />
                  <span>{isLoading ? t.auth.searchingProfileBtn : t.auth.telegramLoginBtn}</span>
                </button>

                <div className="relative flex items-center justify-center my-3">
                  <div className="border-t border-gray-200 dark:border-neutral-800 w-full" />
                  <span className="bg-white dark:bg-neutral-900 px-2.5 text-[10px] font-bold uppercase text-gray-400">
                    {t.common.or}
                  </span>
                  <div className="border-t border-gray-200 dark:border-neutral-800 w-full" />
                </div>

                {/* Sub-mode selector tabs */}
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-gray-100 dark:bg-neutral-800 rounded-xl mb-4 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setLoginMode('direct');
                      setError('');
                      setSelectedEmployee(null);
                    }}
                    className={`py-2 px-2.5 rounded-lg transition flex items-center justify-center gap-1.5 cursor-pointer ${
                      loginMode === 'direct'
                        ? 'bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-sm'
                        : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
                    }`}
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>{t.auth.loginModeDirect}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setLoginMode('point_team');
                      setError('');
                      setSelectedEmployee(null);
                    }}
                    className={`py-2 px-2.5 rounded-lg transition flex items-center justify-center gap-1.5 cursor-pointer ${
                      loginMode === 'point_team'
                        ? 'bg-white dark:bg-neutral-900 text-teal-600 dark:text-teal-400 shadow-sm'
                        : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
                    }`}
                  >
                    <Building2 className="w-3.5 h-3.5" />
                    <span>{t.auth.teamLookupTab}</span>
                  </button>
                </div>

            {loginMode === 'direct' ? (
              /* Mode 1: Direct Login by username and password */
              <form onSubmit={handleProfileLoginSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                    {t.auth.personalLoginLatinLabel}
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={t.auth.loginPlaceholder}
                    value={loginUsername}
                    onChange={(e) => setLoginUsername(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm font-semibold focus:ring-2 focus:ring-blue-500 outline-none text-gray-900 dark:text-white font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                    {t.auth.personalPasswordSimpleLabel}
                  </label>
                  <div className="relative">
                    <input
                      type={showLoginPassword ? 'text' : 'password'}
                      required
                      placeholder="••••••••"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm focus:ring-2 focus:ring-blue-500 outline-none text-gray-900 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword(!showLoginPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition p-0.5 cursor-pointer"
                      title={showLoginPassword ? t.auth.hidePasswordTitle : t.auth.showPasswordTitle}
                    >
                      {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full py-3.5 mt-2 rounded-2xl bg-blue-600 hover:bg-blue-700 active:scale-[0.99] text-white font-extrabold text-sm shadow-lg shadow-blue-500/25 transition cursor-pointer flex items-center justify-center gap-2"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>{isLoading ? t.auth.checkingBtn : t.auth.loginSubmitBtn}</span>
                </button>
              </form>
            ) : (
              /* Mode 2: Point Team Lookup (Live from Supabase) */
              <div>
                {!selectedEmployee ? (
                  <div className="space-y-3">
                    <form onSubmit={handleSearchPointEmployees} className="space-y-2">
                      <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300">
                        {t.auth.pointCodeFieldLabel}
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          required
                          placeholder={t.auth.pointCodeFieldPlaceholder}
                          value={lookupPointCode}
                          onChange={(e) => setLookupPointCode(e.target.value.toUpperCase())}
                          className="flex-1 px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm font-mono font-bold tracking-wider uppercase focus:ring-2 focus:ring-teal-500 outline-none text-gray-900 dark:text-white"
                        />
                        <button
                          type="submit"
                          disabled={isSearchingPoint}
                          className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-md shadow-teal-600/20"
                        >
                          <Search className="w-3.5 h-3.5" />
                          <span>{isSearchingPoint ? t.auth.searchingBtn : t.auth.searchBtn}</span>
                        </button>
                      </div>
                      <span className="text-[11px] text-gray-400 block">
                        {t.auth.employeesFetchedHint}
                      </span>
                    </form>

                    {/* Loaded point employees list */}
                    {pointEmployees && pointEmployees.length > 0 && (
                      <div className="mt-4 pt-3 border-t border-gray-100 dark:border-neutral-800">
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-[11px] font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                            {t.auth.pointEmployeesPrefix} ({pointEmployees.length}):
                          </span>
                          <span className="text-[10px] text-teal-600 dark:text-teal-400 font-medium">
                            {t.auth.pickYourProfileHint}
                          </span>
                        </div>

                        <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                          {pointEmployees.map((member) => (
                            <button
                              type="button"
                              key={member.id}
                              onClick={() => {
                                triggerHaptic('light');
                                setSelectedEmployee(member);
                                setEmployeePassword('');
                                setShowEmployeePassword(false);
                                setError('');
                              }}
                              className="w-full p-2.5 rounded-xl bg-gray-50 dark:bg-neutral-800/80 border border-gray-200 dark:border-neutral-700/80 hover:border-teal-500 dark:hover:border-teal-500 flex items-center justify-between text-left transition group cursor-pointer"
                            >
                              <div className="flex items-center gap-2.5">
                                <div className="w-8 h-8 rounded-lg bg-teal-600 text-white flex items-center justify-center font-bold text-xs uppercase">
                                  {member.name ? member.name.charAt(0) : 'U'}
                                </div>
                                <div>
                                  <div className="text-xs font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
                                    <span>{member.name}</span>
                                    {member.role_title && (
                                      <span className="text-[9px] px-1.5 py-0.5 bg-teal-100 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 rounded font-semibold">
                                        {member.role_title}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10px] font-mono text-gray-400">
                                    {member.username ? `@${member.username}` : member.tg_id}
                                  </div>
                                </div>
                              </div>

                              <span className="text-xs font-bold text-teal-600 dark:text-teal-400 group-hover:translate-x-0.5 transition">
                                {t.auth.pickActionBtn}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  /* Employee Selected -> Password Verification Step */
                  <form onSubmit={handleEmployeePasswordSubmit} className="space-y-4 animate-in fade-in duration-200">
                    <div className="p-3 rounded-2xl bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800/50 flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center font-bold text-sm">
                          {selectedEmployee.name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <div className="text-xs font-bold text-gray-900 dark:text-white">
                            {selectedEmployee.name}
                          </div>
                          <div className="text-[10px] font-mono text-teal-600 dark:text-teal-400">
                            {selectedEmployee.username ? `@${selectedEmployee.username}` : selectedEmployee.role_title}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedEmployee(null);
                          setEmployeePassword('');
                          setError('');
                        }}
                        className="text-[11px] font-bold text-gray-500 hover:text-gray-800 dark:hover:text-gray-200 px-2 py-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 transition"
                      >
                        {t.auth.changeActionBtn}
                      </button>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1 flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-teal-500" />
                        <span>{t.auth.enterPersonalPasswordLabel}</span>
                      </label>
                      <div className="relative">
                        <input
                          type={showEmployeePassword ? 'text' : 'password'}
                          autoFocus
                          required
                          placeholder="••••••••"
                          value={employeePassword}
                          onChange={(e) => {
                            setEmployeePassword(e.target.value);
                            if (error) setError('');
                          }}
                          className="w-full pl-3.5 pr-10 py-3 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-base focus:ring-2 focus:ring-teal-500 outline-none text-gray-900 dark:text-white text-center"
                        />
                        <button
                          type="button"
                          onClick={() => setShowEmployeePassword(!showEmployeePassword)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition p-0.5 cursor-pointer"
                          title={showEmployeePassword ? t.auth.hidePasswordTitle : t.auth.showPasswordTitle}
                        >
                          {showEmployeePassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedEmployee(null);
                          setEmployeePassword('');
                          setError('');
                        }}
                        className="w-1/3 py-3 rounded-xl border border-gray-200 dark:border-neutral-700 text-gray-600 dark:text-gray-300 text-xs font-bold hover:bg-gray-100 dark:hover:bg-neutral-800 transition cursor-pointer"
                      >
                        {t.common.back}
                      </button>
                      <button
                        type="submit"
                        disabled={isLoading || !employeePassword.trim()}
                        className="w-2/3 py-3 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white font-extrabold text-sm shadow-md shadow-teal-600/25 transition cursor-pointer flex items-center justify-center gap-1.5"
                      >
                        <KeyRound className="w-4 h-4" />
                        <span>{isLoading ? t.auth.checkingBtn : t.auth.loginSubmitBtn}</span>
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
              </>
            )}
          </div>
        ) : activeForm === 'create' ? (
          /* Create Form */
          <div key="create-form-view">
            <div className="flex items-center justify-between mb-4 pb-2 border-b border-gray-100 dark:border-neutral-800">
              <h3 className="text-base font-extrabold font-sans flex items-center gap-2">
                <PlusCircle className="w-5 h-5 text-orange-500" />
                <span>{t.auth.createPointTitle}</span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  setActiveForm('none');
                  setError('');
                  setTgNotice('');
                }}
                className="text-xs font-semibold text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 cursor-pointer"
              >
                {t.common.back}
              </button>
            </div>

            {error && (
              <div className="mb-3 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 text-rose-600 text-xs text-center font-medium">
                {error}
              </div>
            )}

            {/* Quick Telegram Auto-fill & Bind Button */}
            <div className="mb-3.5">
              <button
                type="button"
                onClick={handleFillTelegramForCreate}
                className={`w-full py-2.5 px-3.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer ${
                  createTgLink
                    ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-300 dark:border-sky-700 text-sky-700 dark:text-sky-300'
                    : 'bg-[#229ED9]/10 hover:bg-[#229ED9]/20 border-[#229ED9]/30 text-[#1b86ba] dark:text-sky-300'
                }`}
              >
                <TelegramIcon className="w-4 h-4" />
                <span>
                  {createTgLink
                    ? `${t.auth.telegramLinkedIdPrefix} ${createTgLink.telegram_id})`
                    : t.auth.fillAndLinkTelegram}
                </span>
              </button>
              {tgNotice && createTgLink && (
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium mt-1 text-center">
                  ✓ {tgNotice}
                </p>
              )}
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                  {t.auth.workplaceNameLabel}
                </label>
                <input
                  type="text"
                  required
                  placeholder={t.auth.workplaceNamePlaceholder}
                  value={createPointName}
                  onChange={(e) => setCreatePointName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm focus:ring-2 focus:ring-orange-500 outline-none text-gray-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1 flex items-center justify-between gap-2">
                  <span>{t.auth.pinHint4Digits}:</span>
                  <span className="text-[10px] text-gray-400">{t.auth.forColleaguesHint}</span>
                </label>
                <input
                  type="password"
                  maxLength={4}
                  required
                  placeholder="••••"
                  value={createPinCode}
                  onChange={(e) => setCreatePinCode(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm font-mono tracking-widest text-center focus:ring-2 focus:ring-orange-500 outline-none text-gray-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                  {t.auth.loginFieldLabel} <span className="text-rose-500">*</span> {t.auth.requiredLatinHint}:
                </label>
                <input
                  type="text"
                  required
                  placeholder={t.auth.loginPlaceholder}
                  value={createUsername}
                  onChange={(e) => {
                    setCreateUsername(e.target.value);
                    if (error) setError('');
                  }}
                  className={`w-full px-3.5 py-2.5 rounded-xl border ${
                    error === getDuplicateUsernameMessage()
                      ? 'border-rose-500 ring-2 ring-rose-500/20'
                      : 'border-gray-200 dark:border-neutral-700'
                  } bg-gray-50 dark:bg-neutral-800 text-sm font-semibold focus:ring-2 focus:ring-orange-500 outline-none text-gray-900 dark:text-white font-mono`}
                />
                {error === getDuplicateUsernameMessage() && (
                  <span className="text-[11px] text-rose-500 dark:text-rose-400 font-medium mt-1 block">
                    {t.errors.duplicateUsername}
                  </span>
                )}
              </div>

              {/* Personal Secure Password */}
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1 flex items-center justify-between">
                  <span>{t.auth.passwordFieldLabel} <span className="text-rose-500">*</span>:</span>
                  <span className="text-[10px] text-gray-400 font-normal">{t.auth.passwordRuleShortHint}</span>
                </label>
                <div className="relative">
                  <input
                    type={showCreatePassword ? 'text' : 'password'}
                    required
                    placeholder={t.auth.createReliablePasswordPlaceholder}
                    value={createPassword}
                    onChange={(e) => {
                      setCreatePassword(e.target.value);
                      if (error) setError('');
                    }}
                    className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm font-semibold focus:ring-2 focus:ring-orange-500 outline-none text-gray-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCreatePassword(!showCreatePassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition p-0.5 cursor-pointer"
                    title={showCreatePassword ? t.auth.hidePasswordTitle : t.auth.showPasswordTitle}
                  >
                    {showCreatePassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                  {t.auth.yourScheduleNameLabel}
                </label>
                <input
                  type="text"
                  required
                  placeholder={t.auth.yourNamePlaceholder}
                  value={createUserName}
                  onChange={(e) => setCreateUserName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm focus:ring-2 focus:ring-orange-500 outline-none text-gray-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                    {t.auth.roleLabel}:
                  </label>
                  <input
                    type="text"
                    placeholder={t.auth.rolePlaceholder}
                    value={createRoleTitle}
                    onChange={(e) => setCreateRoleTitle(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-xs font-semibold text-gray-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                    {t.auth.hourlyRateLabel} ({getCurrencySymbol(undefined)}{t.common.perHourShort}):
                  </label>
                  <input
                    type="number"
                    placeholder="350"
                    value={createHourlyRate}
                    onChange={(e) => setCreateHourlyRate(e.target.value === '' ? '' : Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-xs font-mono font-semibold text-gray-900 dark:text-white"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-3.5 mt-2 rounded-2xl bg-orange-500 hover:bg-orange-600 active:scale-[0.99] text-white font-extrabold text-sm shadow-lg shadow-orange-500/25 transition cursor-pointer"
              >
                {isLoading ? t.auth.creatingBtn : t.auth.createPointSubmitFull}
              </button>
            </form>
          </div>
        ) : (
          /* Join Form */
          <div key="join-form-view">
            <div className="flex items-center justify-between mb-4 pb-2 border-b border-gray-100 dark:border-neutral-800">
              <h3 className="text-base font-extrabold font-sans flex items-center gap-2">
                <LogIn className="w-5 h-5 text-teal-600" />
                <span>{t.auth.joinPointTitle}</span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  setActiveForm('none');
                  setError('');
                  setTgNotice('');
                }}
                className="text-xs font-semibold text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 cursor-pointer"
              >
                {t.common.back}
              </button>
            </div>

            {error && (
              <div className="mb-3 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 text-rose-600 text-xs text-center font-medium">
                {error}
              </div>
            )}

            {/* Quick Telegram Auto-fill & Bind Button */}
            <div className="mb-3.5">
              <button
                type="button"
                onClick={handleFillTelegramForJoin}
                className={`w-full py-2.5 px-3.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer ${
                  joinTgLink
                    ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-300 dark:border-sky-700 text-sky-700 dark:text-sky-300'
                    : 'bg-[#229ED9]/10 hover:bg-[#229ED9]/20 border-[#229ED9]/30 text-[#1b86ba] dark:text-sky-300'
                }`}
              >
                <TelegramIcon className="w-4 h-4" />
                <span>
                  {joinTgLink
                    ? `${t.auth.telegramLinkedIdPrefix} ${joinTgLink.telegram_id})`
                    : t.auth.fillAndLinkTelegram}
                </span>
              </button>
              {tgNotice && joinTgLink && (
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium mt-1 text-center">
                  ✓ {tgNotice}
                </p>
              )}
            </div>

            <form onSubmit={handleJoinSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                  {t.auth.pointCodeLabel}
                </label>
                <input
                  type="text"
                  required
                  placeholder={t.auth.pointCodePlaceholder}
                  value={joinPointCode}
                  onChange={(e) => setJoinPointCode(e.target.value.toUpperCase())}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm font-mono font-bold tracking-wider uppercase focus:ring-2 focus:ring-teal-500 outline-none text-gray-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1 flex items-center justify-between gap-2">
                  <span>{t.auth.pointPinLabel}</span>
                  <span className="text-[10px] text-gray-400">{t.auth.fromPointCreatorHint}</span>
                </label>
                <input
                  type="password"
                  maxLength={4}
                  required
                  placeholder="••••"
                  value={joinPinCode}
                  onChange={(e) => setJoinPinCode(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm font-mono tracking-widest text-center focus:ring-2 focus:ring-teal-500 outline-none text-gray-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                  {t.auth.loginFieldLabel} <span className="text-rose-500">*</span> {t.auth.requiredLatinHint}:
                </label>
                <input
                  type="text"
                  required
                  placeholder={t.auth.loginPlaceholder}
                  value={joinUsername}
                  onChange={(e) => {
                    setJoinUsername(e.target.value);
                    if (error) setError('');
                  }}
                  className={`w-full px-3.5 py-2.5 rounded-xl border ${
                    error === getDuplicateUsernameMessage()
                      ? 'border-rose-500 ring-2 ring-rose-500/20'
                      : 'border-gray-200 dark:border-neutral-700'
                  } bg-gray-50 dark:bg-neutral-800 text-sm font-semibold focus:ring-2 focus:ring-teal-500 outline-none text-gray-900 dark:text-white font-mono`}
                />
                {error === getDuplicateUsernameMessage() && (
                  <span className="text-[11px] text-rose-500 dark:text-rose-400 font-medium mt-1 block">
                    {t.errors.duplicateUsername}
                  </span>
                )}
              </div>

              {/* Personal Secure Password */}
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1 flex items-center justify-between">
                  <span>{t.auth.passwordFieldLabel} <span className="text-rose-500">*</span>:</span>
                  <span className="text-[10px] text-gray-400 font-normal">{t.auth.passwordRuleShortHint}</span>
                </label>
                <div className="relative">
                  <input
                    type={showJoinPassword ? 'text' : 'password'}
                    required
                    placeholder={t.auth.createReliablePasswordPlaceholder}
                    value={joinPassword}
                    onChange={(e) => {
                      setJoinPassword(e.target.value);
                      if (error) setError('');
                    }}
                    className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm font-semibold focus:ring-2 focus:ring-teal-500 outline-none text-gray-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowJoinPassword(!showJoinPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition p-0.5 cursor-pointer"
                    title={showJoinPassword ? t.auth.hidePasswordTitle : t.auth.showPasswordTitle}
                  >
                    {showJoinPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1 flex items-center justify-between">
                  <span>{t.auth.yourScheduleNameLabel}</span>
                  <span className="text-[10px] text-gray-400 font-normal">{t.auth.forNewEmployeesHint}</span>
                </label>
                <input
                  type="text"
                  placeholder={t.auth.yourNamePlaceholder}
                  value={joinUserName}
                  onChange={(e) => setJoinUserName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm focus:ring-2 focus:ring-teal-500 outline-none text-gray-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                  {t.auth.roleLabel}:
                </label>
                <input
                  type="text"
                  value={joinRoleTitle}
                  onChange={(e) => setJoinRoleTitle(e.target.value)}
                  placeholder={t.auth.rolePlaceholder}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-xs font-semibold text-gray-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                  {t.auth.hourlyRateLabel} ({getCurrencySymbol(undefined)}{t.common.perHourShort}):
                </label>
                <input
                  type="number"
                  placeholder="350"
                  value={joinHourlyRate}
                  onChange={(e) => setJoinHourlyRate(e.target.value === '' ? '' : Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-xs font-mono font-semibold text-gray-900 dark:text-white"
                />
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-3.5 mt-2 rounded-2xl bg-teal-600 hover:bg-teal-700 active:scale-[0.99] text-white font-extrabold text-sm shadow-lg shadow-teal-500/25 transition cursor-pointer"
              >
                {isLoading ? t.auth.checkingBtn : t.auth.joinPointSubmit}
              </button>
            </form>
          </div>
        )}

      </div>
    </div>
  );
};
