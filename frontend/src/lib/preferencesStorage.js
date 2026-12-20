export const PREFERENCES_STORAGE_KEY = 'artemis-preferences-v1';
export const SUPPORTED_THEMES = ['dark', 'light'];
export const SUPPORTED_SPEECH_LANGS = ['pt-BR', 'en-US', 'es-ES'];
export const MAX_DISPLAY_NAME_LENGTH = 60;

export const DEFAULT_PREFERENCES = {
  theme: 'dark',
  settings: {
    sendOnEnter: true,
    autoSendVoice: false,
    speechLang: 'pt-BR',
  },
  account: {
    profile: {
      displayName: '',
      email: null,
      avatarUrl: null,
    },
    auth: {
      status: 'guest', // 'guest' | 'authenticated' (preparado para futuro OAuth)
      provider: 'local', // 'local' | 'google'
      userId: null,
    },
  },
};

function sanitizeOptionalString(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function sanitizeDisplayName(name) {
  if (typeof name !== 'string') return '';
  return name
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, MAX_DISPLAY_NAME_LENGTH)
    .trim();
}

export function normalizePreferences(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const rawSettings = source.settings && typeof source.settings === 'object' ? source.settings : {};
  const rawAccount = source.account && typeof source.account === 'object' ? source.account : {};
  const rawProfile = rawAccount.profile && typeof rawAccount.profile === 'object' ? rawAccount.profile : {};
  const rawAuth = rawAccount.auth && typeof rawAccount.auth === 'object' ? rawAccount.auth : {};

  const theme = source.theme === 'light' ? 'light' : 'dark';
  const sendOnEnter = typeof rawSettings.sendOnEnter === 'boolean'
    ? rawSettings.sendOnEnter
    : DEFAULT_PREFERENCES.settings.sendOnEnter;
  const autoSendVoice = typeof rawSettings.autoSendVoice === 'boolean'
    ? rawSettings.autoSendVoice
    : DEFAULT_PREFERENCES.settings.autoSendVoice;
  const speechLang = SUPPORTED_SPEECH_LANGS.includes(rawSettings.speechLang)
    ? rawSettings.speechLang
    : DEFAULT_PREFERENCES.settings.speechLang;

  const displayName = sanitizeDisplayName(rawProfile.displayName);
  const email = sanitizeOptionalString(rawProfile.email);
  const avatarUrl = sanitizeOptionalString(rawProfile.avatarUrl);

  const status = rawAuth.status === 'authenticated' ? 'authenticated' : 'guest';
  const provider = rawAuth.provider === 'google' ? 'google' : 'local';
  const userId = sanitizeOptionalString(rawAuth.userId);

  return {
    theme,
    settings: {
      sendOnEnter,
      autoSendVoice,
      speechLang,
    },
    account: {
      profile: {
        displayName,
        email,
        avatarUrl,
      },
      auth: {
        status,
        provider,
        userId,
      },
    },
  };
}

export function loadPreferences(storage = globalThis.localStorage) {
  try {
    if (!storage || typeof storage.getItem !== 'function') {
      return normalizePreferences(null);
    }
    const rawJson = storage.getItem(PREFERENCES_STORAGE_KEY);
    if (!rawJson) {
      return normalizePreferences(null);
    }
    const parsed = JSON.parse(rawJson);
    return normalizePreferences(parsed);
  } catch {
    return normalizePreferences(null);
  }
}

export function savePreferences(preferences, storage = globalThis.localStorage) {
  const normalized = normalizePreferences(preferences);
  try {
    if (storage && typeof storage.setItem === 'function') {
      storage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(normalized));
    }
  } catch {
    // Storage may be unavailable (e.g. private browsing / quota exceeded).
  }
  return normalized;
}

export function applyThemeToDocument(theme, doc = globalThis.document) {
  const validTheme = theme === 'light' ? 'light' : 'dark';
  if (doc?.documentElement) {
    if (doc.documentElement.dataset) {
      doc.documentElement.dataset.theme = validTheme;
    }
    if (doc.documentElement.style) {
      doc.documentElement.style.colorScheme = validTheme;
    }
  }
  return validTheme;
}

export function getUserInitials(displayName) {
  const clean = sanitizeDisplayName(displayName);
  if (!clean) return '';
  const parts = clean.split(' ').filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) {
    return Array.from(parts[0])[0]?.toUpperCase() || '';
  }
  const first = Array.from(parts[0])[0] || '';
  const last = Array.from(parts[parts.length - 1])[0] || '';
  return `${first}${last}`.toUpperCase();
}
