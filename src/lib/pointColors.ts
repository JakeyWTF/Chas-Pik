import { LinkedPointAccount } from '../types';

export interface PointColorTheme {
  id: string;
  dot: string;
  ring: string;
  badge: string;
  badgeDark: string;
  cardBg: string;
  cardBorder: string;
  pillActive: string;
  accentText: string;
}

export const POINT_COLOR_PALETTE: PointColorTheme[] = [
  {
    id: 'emerald',
    dot: 'bg-emerald-500',
    ring: 'ring-emerald-500/40',
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-800/70',
    badgeDark: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    cardBg: 'bg-emerald-50 dark:bg-emerald-950/30',
    cardBorder: 'border-emerald-200 dark:border-emerald-800/50',
    pillActive: 'bg-emerald-500 text-white border-emerald-400',
    accentText: 'text-emerald-700 dark:text-emerald-300',
  },
  {
    id: 'violet',
    dot: 'bg-violet-500',
    ring: 'ring-violet-500/40',
    badge: 'bg-violet-100 text-violet-800 border-violet-200 dark:bg-violet-950/70 dark:text-violet-300 dark:border-violet-800/70',
    badgeDark: 'bg-violet-500/20 text-violet-300 border-violet-500/40',
    cardBg: 'bg-violet-50 dark:bg-violet-950/30',
    cardBorder: 'border-violet-200 dark:border-violet-800/50',
    pillActive: 'bg-violet-500 text-white border-violet-400',
    accentText: 'text-violet-700 dark:text-violet-300',
  },
  {
    id: 'amber',
    dot: 'bg-amber-500',
    ring: 'ring-amber-500/40',
    badge: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-800/70',
    badgeDark: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    cardBg: 'bg-amber-50 dark:bg-amber-950/30',
    cardBorder: 'border-amber-200 dark:border-amber-800/50',
    pillActive: 'bg-amber-500 text-slate-950 border-amber-400',
    accentText: 'text-amber-700 dark:text-amber-300',
  },
  {
    id: 'cyan',
    dot: 'bg-cyan-500',
    ring: 'ring-cyan-500/40',
    badge: 'bg-cyan-100 text-cyan-800 border-cyan-200 dark:bg-cyan-950/70 dark:text-cyan-300 dark:border-cyan-800/70',
    badgeDark: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40',
    cardBg: 'bg-cyan-50 dark:bg-cyan-950/30',
    cardBorder: 'border-cyan-200 dark:border-cyan-800/50',
    pillActive: 'bg-cyan-500 text-white border-cyan-400',
    accentText: 'text-cyan-700 dark:text-cyan-300',
  },
  {
    id: 'rose',
    dot: 'bg-rose-500',
    ring: 'ring-rose-500/40',
    badge: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/70 dark:text-rose-300 dark:border-rose-800/70',
    badgeDark: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
    cardBg: 'bg-rose-50 dark:bg-rose-950/30',
    cardBorder: 'border-rose-200 dark:border-rose-800/50',
    pillActive: 'bg-rose-500 text-white border-rose-400',
    accentText: 'text-rose-700 dark:text-rose-300',
  },
];

export function getPointColorTheme(
  pointCode?: string,
  linkedAccounts: LinkedPointAccount[] = []
): PointColorTheme {
  if (!pointCode) return POINT_COLOR_PALETTE[0];
  const idx = linkedAccounts.findIndex(
    (acc) => acc.workplace.code.toUpperCase() === pointCode.toUpperCase()
  );
  if (idx >= 0) {
    return POINT_COLOR_PALETTE[idx % POINT_COLOR_PALETTE.length];
  }
  let hash = 0;
  for (let i = 0; i < pointCode.length; i++) {
    hash = (hash * 31 + pointCode.charCodeAt(i)) >>> 0;
  }
  return POINT_COLOR_PALETTE[hash % POINT_COLOR_PALETTE.length];
}
