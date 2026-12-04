import React, { useState } from 'react';
import { X, PlusCircle, LogIn, Building2, CheckCircle2, Copy, ArrowRight } from 'lucide-react';
import { LinkedPointAccount, User } from '../types';
import { triggerHaptic } from '../lib/telegram';
import { addPointForCurrentUserInSupabase } from '../services/supabaseService';
import { getCurrencySymbol } from '../lib/currency';
import { useLanguage } from '../contexts/LanguageContext';
import confetti from 'canvas-confetti';

interface AddPointModalProps {
  isOpen: boolean;
  currentUser: User;
  linkedAccounts: LinkedPointAccount[];
  onClose: () => void;
  onPointAdded: (addedAccount: LinkedPointAccount, allAccounts: LinkedPointAccount[]) => void;
}

export const AddPointModal: React.FC<AddPointModalProps> = ({
  isOpen,
  currentUser,
  linkedAccounts,
  onClose,
  onPointAdded,
}) => {
  const { t } = useLanguage();
  const [mode, setMode] = useState<'join' | 'create'>('join');

  // Join existing point
  const [joinCode, setJoinCode] = useState('');
  const [joinPin, setJoinPin] = useState('');

  // Create new point
  const [createName, setCreateName] = useState('');
  const [createPin, setCreatePin] = useState('');

  // Profile fields for the target point (pre-filled from active profile)
  const [userName, setUserName] = useState(currentUser.name || '');
  const [roleTitle, setRoleTitle] = useState(currentUser.role_title || '');
  const [hourlyRate, setHourlyRate] = useState<number | ''>(currentUser.hourly_rate || 350);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdResult, setCreatedResult] = useState<{
    addedAccount: LinkedPointAccount;
    allAccounts: LinkedPointAccount[];
    pin: string;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsSubmitting(true);
    triggerHaptic('medium');

    try {
      const res = await addPointForCurrentUserInSupabase({
        mode,
        currentUser,
        code: mode === 'join' ? joinCode.trim().toUpperCase() : undefined,
        name: mode === 'create' ? createName.trim() : undefined,
        pin_code: mode === 'join' ? joinPin.trim() : createPin.trim(),
        user_name: userName.trim() || currentUser.name,
        role_title: roleTitle.trim() || currentUser.role_title || t.common.employee,
        hourly_rate: Number(hourlyRate) || currentUser.hourly_rate || 350,
      });

      try {
        confetti({ particleCount: 40, spread: 70, origin: { y: 0.7 } });
      } catch {}

      triggerHaptic('success');

      if (mode === 'create') {
        setCreatedResult({
          addedAccount: res.addedAccount,
          allAccounts: res.allAccounts,
          pin: createPin.trim(),
        });
      } else {
        onPointAdded(res.addedAccount, res.allAccounts);
        onClose();
      }
    } catch (err: any) {
      setError(err.message || t.addPointModal.errorConnectingPoint);
      triggerHaptic('error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-150">
      <div className="fixed inset-0" onClick={onClose} />

      <div className="relative z-10 w-full max-w-md max-h-[92vh] overflow-y-auto bg-white dark:bg-neutral-900 rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl border border-gray-100 dark:border-neutral-800 text-gray-900 dark:text-gray-100">
        <div className="w-12 h-1.5 bg-gray-200 dark:bg-neutral-700 rounded-full mx-auto mb-3 sm:hidden" />

        {/* Modal header */}
        <div className="flex items-center justify-between pb-3 mb-4 border-b border-gray-100 dark:border-neutral-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold font-sans leading-tight">
                {t.addPointModal.title}
              </h3>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                {t.addPointModal.subtitle} {Math.max(1, linkedAccounts.length)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-gray-400 hover:text-gray-700 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-neutral-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {createdResult ? (
          <div className="space-y-4 py-1 animate-in zoom-in-95 duration-150">
            <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-center">
              <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-2" />
              <h4 className="text-base font-extrabold text-emerald-900 dark:text-emerald-200">
                {t.addPointModal.addedTitle}
              </h4>
              <p className="text-xs text-emerald-700 dark:text-emerald-300 mt-0.5">
                {createdResult.addedAccount.workplace.name}
              </p>

              <div className="my-3 p-3 bg-white dark:bg-neutral-900 rounded-xl border border-emerald-300 dark:border-emerald-700 flex flex-col items-center">
                <span className="text-[10px] text-gray-400 uppercase font-semibold">{t.addPointModal.newPointCodeLabel}</span>
                <span className="text-2xl font-mono font-extrabold text-teal-600 dark:text-teal-400 tracking-wider">
                  {createdResult.addedAccount.workplace.code}
                </span>
                <span className="text-xs text-gray-500 mt-1">
                  {t.addPointModal.pinForColleaguesLabel} <b className="font-mono text-gray-700 dark:text-gray-300">{createdResult.pin}</b>
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(
                    `${t.auth.shareInviteCopyTemplatePoint} ${createdResult.addedAccount.workplace.name}\n${t.header.codePrefix} ${createdResult.addedAccount.workplace.code}\n${t.superadmin.pointPinPrefix} ${createdResult.pin}`
                  );
                  setCopiedCode(true);
                  triggerHaptic('light');
                  setTimeout(() => setCopiedCode(false), 2000);
                }}
                className="w-full py-2.5 px-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Copy className="w-4 h-4" />
                <span>{copiedCode ? t.common.copied : t.addPointModal.copyCodePinShort}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                onPointAdded(createdResult.addedAccount, createdResult.allAccounts);
                onClose();
              }}
              className="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm shadow-lg shadow-emerald-500/25 flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <span>{t.addPointModal.doneGoToShiftsBtn}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <>
            {/* Tabs: Connect by Code vs Create New Point */}
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-gray-100 dark:bg-neutral-800 rounded-xl mb-4 text-xs font-bold">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setMode('join');
                  setError('');
                }}
                className={`py-2 px-2.5 rounded-lg transition flex items-center justify-center gap-1.5 cursor-pointer ${
                  mode === 'join'
                    ? 'bg-white dark:bg-neutral-900 text-teal-600 dark:text-teal-400 shadow-sm'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
                }`}
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{t.addPointModal.tabJoin}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setMode('create');
                  setError('');
                }}
                className={`py-2 px-2.5 rounded-lg transition flex items-center justify-center gap-1.5 cursor-pointer ${
                  mode === 'create'
                    ? 'bg-white dark:bg-neutral-900 text-orange-600 dark:text-orange-400 shadow-sm'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
                }`}
              >
                <PlusCircle className="w-3.5 h-3.5" />
                <span>{t.addPointModal.tabCreate}</span>
              </button>
            </div>

            {error && (
              <div className="mb-3 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-600 dark:text-rose-300 text-xs text-center font-medium">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3">
              {mode === 'join' ? (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                      {t.addPointModal.pointCodeLabel}
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={t.addPointModal.pointCodePlaceholder}
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm font-mono font-bold tracking-wider uppercase focus:ring-2 focus:ring-teal-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                      {t.addPointModal.pointPinLabel}
                    </label>
                    <input
                      type="password"
                      maxLength={4}
                      required
                      placeholder="••••"
                      value={joinPin}
                      onChange={(e) => setJoinPin(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm font-mono tracking-widest text-center focus:ring-2 focus:ring-teal-500 outline-none"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                      {t.addPointModal.newPointNameLabel}
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={t.addPointModal.newPointNamePlaceholder}
                      value={createName}
                      onChange={(e) => setCreateName(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm focus:ring-2 focus:ring-orange-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                      {t.addPointModal.newPinLabel}
                    </label>
                    <input
                      type="password"
                      maxLength={4}
                      required
                      placeholder="••••"
                      value={createPin}
                      onChange={(e) => setCreatePin(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm font-mono tracking-widest text-center focus:ring-2 focus:ring-orange-500 outline-none"
                    />
                  </div>
                </>
              )}

              <div className="pt-1 border-t border-gray-100 dark:border-neutral-800 space-y-2.5">
                <div className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">
                  {t.addPointModal.paramsSectionTitle}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                    {t.addPointModal.nameInPointScheduleLabel}
                  </label>
                  <input
                    type="text"
                    required
                    value={userName}
                    onChange={(e) => setUserName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-xs font-semibold"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                      {t.addPointModal.roleOnPointLabel}
                    </label>
                    <input
                      type="text"
                      placeholder={t.addPointModal.roleOnPointPlaceholder}
                      value={roleTitle}
                      onChange={(e) => setRoleTitle(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                      {t.addPointModal.rateOnPointLabel} ({getCurrencySymbol(currentUser.currency)}{t.common.perHourShort}):
                    </label>
                    <input
                      type="number"
                      placeholder="350"
                      value={hourlyRate}
                      onChange={(e) => setHourlyRate(e.target.value === '' ? '' : Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-xs font-mono font-semibold"
                    />
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className={`w-full py-3.5 mt-2 rounded-2xl text-white font-extrabold text-sm shadow-lg transition cursor-pointer ${
                  mode === 'join'
                    ? 'bg-teal-600 hover:bg-teal-700 shadow-teal-500/25'
                    : 'bg-orange-500 hover:bg-orange-600 shadow-orange-500/25'
                }`}
              >
                {isSubmitting
                  ? t.addPointModal.addingBtn
                  : mode === 'join'
                  ? t.addPointModal.joinBtn
                  : t.addPointModal.createBtn}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
};
