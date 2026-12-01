import React from 'react';
import { Zap, Clock, CalendarCheck, TrendingUp, Sparkles, ChevronRight, Plus, Store } from 'lucide-react';
import { MonthStats, User, LinkedPointAccount } from '../types';
import { triggerHaptic } from '../lib/telegram';
import { getPointColorTheme } from '../lib/pointColors';

interface FinancialDashboardProps {
  stats: MonthStats;
  monthName: string;
  user: User | null;
  onOpenRateSettings: () => void;
  isSuperadmin?: boolean;
  linkedAccounts?: LinkedPointAccount[];
  selectedPointFilter?: string; // 'ALL' or point_code
  onSelectPointFilter?: (pointCode: string) => void;
  onAddPoint?: () => void;
}

export const FinancialDashboard: React.FC<FinancialDashboardProps> = ({
  stats,
  monthName,
  user,
  onOpenRateSettings,
  isSuperadmin = false,
  linkedAccounts = [],
  selectedPointFilter = 'ALL',
  onSelectPointFilter,
  onAddPoint,
}) => {
  const avgPerShift = stats.shiftsCount > 0 ? Math.round(stats.totalEarned / stats.shiftsCount) : 0;
  const avgPerHour = stats.totalHours > 0 ? Math.round(stats.totalEarned / stats.totalHours) : 0;
  const hasMultiplePoints = linkedAccounts.length > 1;

  const activeFilterAccount =
    selectedPointFilter !== 'ALL'
      ? linkedAccounts.find((a) => a.workplace.code === selectedPointFilter)
      : undefined;

  return (
    <div className="px-4 pt-3 pb-2">
      {/* Main Blue Gradient Card */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#1E88E5] via-[#2196F3] to-[#1565C0] text-white p-5 shadow-lg shadow-blue-500/20">
        {/* Subtle decorative background glow */}
        <div className="absolute -right-6 -bottom-8 w-36 h-36 bg-white/10 rounded-full blur-2xl pointer-events-none" />
        <div className="absolute right-3 top-3 opacity-20 pointer-events-none">
          <Sparkles className="w-16 h-16" />
        </div>

        <div className="relative z-10">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-blue-100 text-xs font-semibold tracking-wide uppercase min-w-0">
              <Zap className="w-4 h-4 text-amber-300 fill-amber-300 flex-shrink-0" />
              <span className="truncate">Заработано в {monthName}:</span>
            </div>

            {user && !isSuperadmin && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onOpenRateSettings();
                }}
                className="text-[11px] font-medium text-white/90 bg-white/15 hover:bg-white/25 px-2.5 py-0.5 rounded-full flex items-center gap-1 backdrop-blur transition cursor-pointer flex-shrink-0"
              >
                <span>
                  {user.default_rate_type === 'hourly'
                    ? `${user.hourly_rate} ₽/ч`
                    : user.default_rate_type === 'percent'
                    ? `${user.sales_percent}%`
                    : 'Ставка'}
                </span>
                <ChevronRight className="w-3 h-3 text-white/70" />
              </button>
            )}
          </div>

          {/* Total earned amount + "+ Добавить точку" action inside the blue card */}
          <div className="mt-2 flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-baseline gap-1">
              <span className="text-3xl sm:text-4xl font-extrabold tracking-tight font-sans">
                {stats.totalEarned.toLocaleString('ru-RU')}
              </span>
              <span className="text-xl sm:text-2xl font-bold text-blue-100">₽</span>
            </div>

            {!isSuperadmin && onAddPoint && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onAddPoint();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/20 hover:bg-white/30 active:scale-[0.98] border border-white/30 text-white text-xs font-bold shadow-sm backdrop-blur-xs transition cursor-pointer"
                title="Подключить ещё одну точку к профилю"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>Добавить точку</span>
              </button>
            )}
          </div>

          {/* Multi-point switcher / filter strip inside blue card */}
          {!isSuperadmin && hasMultiplePoints && onSelectPointFilter && (
            <div className="mt-3 pt-2.5 border-t border-white/15">
              <div className="flex items-center justify-between text-[10px] text-blue-100/90 font-semibold mb-1.5">
                <span className="flex items-center gap-1 uppercase tracking-wider">
                  <Store className="w-3 h-3" />
                  <span>
                    {activeFilterAccount
                      ? `Точка: ${activeFilterAccount.workplace.name}`
                      : `Сводка по всем точкам (${linkedAccounts.length})`}
                  </span>
                </span>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onSelectPointFilter('ALL');
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer border ${
                    selectedPointFilter === 'ALL'
                      ? 'bg-white text-[#1565C0] border-white shadow-sm'
                      : 'bg-white/15 text-white/95 border-white/20 hover:bg-white/25'
                  }`}
                >
                  Все точки ({linkedAccounts.length})
                </button>

                {linkedAccounts.map((acc) => {
                  const theme = getPointColorTheme(acc.workplace.code, linkedAccounts);
                  const isActive = selectedPointFilter === acc.workplace.code;
                  return (
                    <button
                      key={`${acc.workplace.code}-${acc.user.id}`}
                      type="button"
                      onClick={() => {
                        triggerHaptic('light');
                        onSelectPointFilter(acc.workplace.code);
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer border max-w-full ${
                        isActive
                          ? 'bg-white text-gray-900 border-white shadow-sm'
                          : 'bg-white/15 text-white border-white/20 hover:bg-white/25'
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full flex-shrink-0 ${theme.dot} ${isActive ? '' : 'ring-1 ring-white/70'}`} />
                      <span className="truncate max-w-[120px]">{acc.workplace.name || acc.workplace.code}</span>
                      <span className={`text-[9px] font-mono ${isActive ? 'text-gray-500' : 'text-blue-100/80'}`}>
                        {acc.workplace.code}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Metrics row: hours & shifts */}
          <div className="mt-4 pt-3 border-t border-white/20 grid grid-cols-2 gap-3 text-sm">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-white/15 flex items-center justify-center flex-shrink-0">
                <Clock className="w-4 h-4 text-white" />
              </div>
              <div>
                <div className="text-[11px] text-blue-100 font-medium">Отработано:</div>
                <div className="font-bold text-white text-sm">
                  {stats.totalHours}{' '}
                  {stats.totalHours === 1
                    ? 'час'
                    : stats.totalHours >= 2 && stats.totalHours <= 4
                    ? 'часа'
                    : 'часов'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-white/15 flex items-center justify-center flex-shrink-0">
                <CalendarCheck className="w-4 h-4 text-white" />
              </div>
              <div>
                <div className="text-[11px] text-blue-100 font-medium">Смен:</div>
                <div className="font-bold text-white text-sm">{stats.shiftsCount}</div>
              </div>
            </div>
          </div>

          {/* Sub-summary pill */}
          {stats.shiftsCount > 0 && (
            <div className="mt-3 text-[11px] text-blue-100/90 flex items-center justify-between bg-black/10 px-2.5 py-1.5 rounded-lg">
              <span className="flex items-center gap-1">
                <TrendingUp className="w-3.5 h-3.5 text-emerald-300" />
                Ср. смена: <b className="text-white font-semibold">{avgPerShift.toLocaleString('ru-RU')} ₽</b>
              </span>
              <span>
                Ср. час: <b className="text-white font-semibold">{avgPerHour.toLocaleString('ru-RU')} ₽</b>
              </span>
            </div>
          )}

          {/* Detailed Salary Breakdown if complex percentage or tips are present */}
          {stats.shiftsCount > 0 &&
            ((stats.personalPercentEarned ?? 0) > 0 ||
              (stats.sharedPercentEarned ?? 0) > 0 ||
              (stats.tipsTotal ?? 0) > 0) && (
              <div className="mt-3 pt-2.5 border-t border-white/20 text-[11px] space-y-1">
                <div className="text-[10px] uppercase font-bold text-blue-200 tracking-wider">
                  Структура начислений:
                </div>
                <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                  {(stats.baseEarned ?? 0) > 0 && (
                    <div className="bg-black/15 px-2 py-1 rounded flex justify-between">
                      <span className="text-blue-100 font-sans">Оклад/часы:</span>
                      <span className="font-bold">{(stats.baseEarned ?? 0).toLocaleString('ru-RU')} ₽</span>
                    </div>
                  )}
                  {(stats.personalPercentEarned ?? 0) > 0 && (
                    <div className="bg-black/15 px-2 py-1 rounded flex justify-between text-emerald-200">
                      <span className="font-sans">Личный %:</span>
                      <span className="font-bold">
                        +{(stats.personalPercentEarned ?? 0).toLocaleString('ru-RU')} ₽
                      </span>
                    </div>
                  )}
                  {(stats.sharedPercentEarned ?? 0) > 0 && (
                    <div className="bg-black/15 px-2 py-1 rounded flex justify-between text-cyan-200">
                      <span className="font-sans">% от точки:</span>
                      <span className="font-bold">
                        +{(stats.sharedPercentEarned ?? 0).toLocaleString('ru-RU')} ₽
                      </span>
                    </div>
                  )}
                  {(stats.tipsTotal ?? 0) > 0 && (
                    <div className="bg-black/15 px-2 py-1 rounded flex justify-between text-amber-200">
                      <span className="font-sans">Чаевые:</span>
                      <span className="font-bold">+{(stats.tipsTotal ?? 0).toLocaleString('ru-RU')} ₽</span>
                    </div>
                  )}
                </div>
              </div>
            )}
        </div>
      </div>
    </div>
  );
};

