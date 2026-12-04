import React, { useState, useRef, useEffect } from 'react';
import { Settings, Store, Check, ChevronDown, PlusCircle, Copy } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { User, LinkedPointAccount } from '../types';
import { triggerHaptic } from '../lib/telegram';
import { useLanguage } from '../contexts/LanguageContext';

interface HeaderProps {
  user: User | null;
  onlineCount?: number;
  onOpenRateSettings: () => void;
  isSuperadmin?: boolean;
  linkedAccounts?: LinkedPointAccount[];
  onSwitchPoint?: (account: LinkedPointAccount) => void;
  onAddPoint?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  user,
  onlineCount = 1,
  onOpenRateSettings,
  isSuperadmin = false,
  linkedAccounts = [],
  onSwitchPoint,
  onAddPoint,
}) => {
  const { t } = useLanguage();
  const [copiedCode, setCopiedCode] = useState(false);
  const [pointsMenuOpen, setPointsMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pointsMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setPointsMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPointsMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [pointsMenuOpen]);

  const handleCopyCode = () => {
    if (!user?.workplace_code) return;
    triggerHaptic('light');
    navigator.clipboard.writeText(user.workplace_code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const effectiveAccounts: LinkedPointAccount[] =
    linkedAccounts.length > 0
      ? linkedAccounts
      : user?.workplace_code
      ? [
          {
            user,
            workplace: {
              id: user.workplace_id || user.workplace_code,
              code: user.workplace_code,
              name: user.workplace_name || user.workplace_code,
            },
          },
        ]
      : [];

  return (
    <header className="px-3 sm:px-4 pt-3 pb-2.5 flex items-center justify-between gap-1.5 border-b border-gray-100 dark:border-neutral-800 bg-white/90 dark:bg-neutral-900/90 backdrop-blur sticky top-0 z-30 transition-colors">
      <div className="flex items-center gap-1.5 sm:gap-2 relative min-w-0" ref={menuRef}>
        <BrandLogo size="sm" />

        {user?.workplace_code && (
          isSuperadmin ? (
            <button
              onClick={handleCopyCode}
              className="flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded-full bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800/60 hover:bg-teal-100 transition cursor-pointer active:scale-95 flex-shrink-0"
              title={t.header.copyCodeTitle}
            >
              <Store className="w-3 h-3 text-teal-600 dark:text-teal-400" />
              <span className="font-mono">{user.workplace_code}</span>
              {copiedCode && <Check className="w-3 h-3 text-emerald-600" />}
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setPointsMenuOpen((prev) => !prev);
                }}
                className="flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded-full bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800/60 hover:bg-teal-100 dark:hover:bg-teal-900/50 transition cursor-pointer active:scale-95 flex-shrink-0"
                title={t.header.switchOrConnectPointTitle}
              >
                <Store className="w-3 h-3 text-teal-600 dark:text-teal-400" />
                <span className="font-mono">{user.workplace_code}</span>
                {effectiveAccounts.length > 1 && (
                  <span className="px-1 rounded-full bg-teal-600 text-white text-[9px] font-bold leading-tight">
                    {effectiveAccounts.length}
                  </span>
                )}
                <ChevronDown className={`w-3 h-3 transition-transform ${pointsMenuOpen ? 'rotate-180' : ''}`} />
              </button>

              {pointsMenuOpen && (
                <div className="absolute left-0 top-full mt-2 w-64 bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl border border-gray-100 dark:border-neutral-800 p-2 z-50 animate-in fade-in zoom-in-95 duration-150">
                  <div className="px-2.5 py-1.5 flex items-center justify-between border-b border-gray-100 dark:border-neutral-800 mb-1.5">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-gray-400">
                      {t.header.myPoints} ({effectiveAccounts.length})
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="text-[10px] font-bold text-teal-600 dark:text-teal-400 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      {copiedCode ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-500" />
                          <span>{t.common.copied}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>{t.header.codePrefix} {user.workplace_code}</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="space-y-1 max-h-52 overflow-y-auto">
                    {effectiveAccounts.map((acc) => {
                      const isActive =
                        acc.user.id === user.id ||
                        (acc.workplace.code === user.workplace_code && acc.user.username === user.username);
                      return (
                        <button
                          type="button"
                          key={`${acc.workplace.code}-${acc.user.id}`}
                          onClick={() => {
                            setPointsMenuOpen(false);
                            if (!isActive && onSwitchPoint) {
                              triggerHaptic('medium');
                              onSwitchPoint(acc);
                            }
                          }}
                          className={`w-full px-2.5 py-2 rounded-xl text-left flex items-center justify-between transition cursor-pointer ${
                            isActive
                              ? 'bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800/70'
                              : 'hover:bg-gray-50 dark:hover:bg-neutral-800 border border-transparent'
                          }`}
                        >
                          <div className="min-w-0 pr-2">
                            <div className="text-xs font-bold text-gray-900 dark:text-white truncate">
                              {acc.workplace.name}
                            </div>
                            <div className="text-[10px] text-gray-500 dark:text-gray-400 flex items-center gap-1.5 truncate">
                              <span className="font-mono font-semibold text-teal-600 dark:text-teal-400">
                                {acc.workplace.code}
                              </span>
                              <span>•</span>
                              <span className="truncate">{acc.user.role_title || t.common.employee}</span>
                            </div>
                          </div>
                          {isActive && <Check className="w-4 h-4 text-teal-600 flex-shrink-0" />}
                        </button>
                      );
                    })}
                  </div>

                  {onAddPoint && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        setPointsMenuOpen(false);
                        onAddPoint();
                      }}
                      className="w-full mt-2 pt-2 border-t border-gray-100 dark:border-neutral-800 px-2.5 py-2 rounded-xl text-xs font-bold text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40 flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <PlusCircle className="w-3.5 h-3.5" />
                      <span>{t.header.connectOrCreatePoint}</span>
                    </button>
                  )}
                </div>
              )}
            </>
          )
        )}
      </div>

      <div className="flex items-center gap-1.5 flex-shrink-0">
        {/* User profile & rate settings unified badge (hidden for superadmin in point viewing mode) */}
        {user && !isSuperadmin && (
          <button
            onClick={() => {
              triggerHaptic('light');
              onOpenRateSettings();
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold bg-gray-100 dark:bg-neutral-800 text-gray-700 dark:text-gray-200 rounded-xl hover:bg-gray-200 dark:hover:bg-neutral-700 transition cursor-pointer active:scale-95 max-w-[140px] sm:max-w-[175px]"
            title={`${t.header.profileSettingsHint} (${t.header.onlineShort}: ${onlineCount})`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="relative flex h-2 w-2 flex-shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              <span className="font-bold truncate">{user.name}</span>
              {user.role_title && (
                <span className="text-[10px] text-gray-400 font-normal hidden sm:inline truncate">({user.role_title})</span>
              )}
            </div>
            <Settings className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
          </button>
        )}
      </div>
    </header>
  );
};
