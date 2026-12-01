declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData: string;
        initDataUnsafe?: {
          query_id?: string;
          user?: {
            id: number;
            first_name: string;
            last_name?: string;
            username?: string;
            language_code?: string;
          };
          auth_date?: string;
          hash?: string;
        };
        themeParams?: {
          bg_color?: string;
          text_color?: string;
          hint_color?: string;
          link_color?: string;
          button_color?: string;
          button_text_color?: string;
          secondary_bg_color?: string;
        };
        isExpanded?: boolean;
        viewportHeight?: number;
        viewportStableHeight?: number;
        headerColor?: string;
        backgroundColor?: string;
        ready: () => void;
        expand: () => void;
        close: () => void;
        HapticFeedback?: {
          impactOccurred: (style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => void;
          notificationOccurred: (type: 'error' | 'success' | 'warning') => void;
          selectionChanged: () => void;
        };
        openTelegramLink?: (url: string) => void;
      };
    };
  }
}

export function initTelegramApp() {
  if (typeof window !== 'undefined' && window.Telegram?.WebApp) {
    try {
      window.Telegram.WebApp.ready();
      window.Telegram.WebApp.expand();
    } catch (e) {
      console.warn('Telegram WebApp init error:', e);
    }
  }
}

export interface TelegramWebAppUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

export function getTelegramUser(): TelegramWebAppUser | null {
  if (typeof window === 'undefined') return null;

  const directUser = window.Telegram?.WebApp?.initDataUnsafe?.user;
  if (directUser && directUser.id) {
    return directUser;
  }

  // Fallback: check tgWebAppData in hash/search or Telegram WebApp sessionStorage
  try {
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const searchParams = new URLSearchParams(window.location.search);
    const rawWebAppData =
      hashParams.get('tgWebAppData') ||
      searchParams.get('tgWebAppData') ||
      window.Telegram?.WebApp?.initData ||
      '';

    if (rawWebAppData) {
      const innerParams = new URLSearchParams(rawWebAppData);
      const userJson = innerParams.get('user');
      if (userJson) {
        const parsed = JSON.parse(userJson);
        if (parsed && parsed.id) {
          return parsed;
        }
      }
    }

    const sessionRaw = window.sessionStorage?.getItem('__telegram__initParams');
    if (sessionRaw) {
      const parsedSession = JSON.parse(sessionRaw);
      if (parsedSession?.tgWebAppData) {
        const innerParams = new URLSearchParams(parsedSession.tgWebAppData);
        const userJson = innerParams.get('user');
        if (userJson) {
          const parsed = JSON.parse(userJson);
          if (parsed && parsed.id) {
            return parsed;
          }
        }
      }
    }
  } catch (e) {
    // Ignore parse errors
  }

  return null;
}

export function getTelegramFullName(tgUser: TelegramWebAppUser | null | undefined): string {
  if (!tgUser) return '';
  return [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ').trim();
}

export function triggerHaptic(type: 'light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error' = 'light') {
  if (typeof window !== 'undefined' && window.Telegram?.WebApp?.HapticFeedback) {
    try {
      if (type === 'success' || type === 'warning' || type === 'error') {
        window.Telegram.WebApp.HapticFeedback.notificationOccurred(type);
      } else {
        window.Telegram.WebApp.HapticFeedback.impactOccurred(type);
      }
    } catch (e) {
      // ignore
    }
  }
}
