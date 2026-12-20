import { create } from 'zustand';
import {
  applyThemeToDocument,
  loadPreferences,
  normalizePreferences,
  sanitizeDisplayName,
  savePreferences,
} from '../lib/preferencesStorage.js';

const initial = loadPreferences();
applyThemeToDocument(initial.theme);

function extractPersistedSlice(state) {
  return {
    theme: state.theme,
    settings: state.settings,
    account: state.account,
  };
}

export const usePreferencesStore = create((set, get) => ({
  theme: initial.theme,
  settings: initial.settings,
  account: initial.account,
  activeModal: null,

  openModal: (tab = 'settings') => set({ activeModal: tab === 'account' ? 'account' : 'settings' }),
  closeModal: () => set({ activeModal: null }),

  setTheme: (theme) => {
    const current = extractPersistedSlice(get());
    const saved = savePreferences({ ...current, theme });
    applyThemeToDocument(saved.theme);
    set({
      theme: saved.theme,
      settings: saved.settings,
      account: saved.account,
    });
    return saved.theme;
  },

  toggleTheme: () => {
    const nextTheme = get().theme === 'light' ? 'dark' : 'light';
    return get().setTheme(nextTheme);
  },

  updateSettings: (partialSettings) => {
    const current = extractPersistedSlice(get());
    const mergedSettings = {
      ...current.settings,
      ...(partialSettings && typeof partialSettings === 'object' ? partialSettings : {}),
    };
    const saved = savePreferences({
      ...current,
      settings: mergedSettings,
    });
    set({
      theme: saved.theme,
      settings: saved.settings,
      account: saved.account,
    });
    return saved.settings;
  },

  setDisplayName: (displayName) => {
    const current = extractPersistedSlice(get());
    const cleanName = sanitizeDisplayName(displayName);
    const saved = savePreferences({
      ...current,
      account: {
        ...current.account,
        profile: {
          ...current.account.profile,
          displayName: cleanName,
        },
      },
    });
    set({
      theme: saved.theme,
      settings: saved.settings,
      account: saved.account,
    });
    return saved.account.profile.displayName;
  },

  setAuthSession: (sessionPayload) => {
    const current = extractPersistedSlice(get());
    let nextAccount;

    if (!sessionPayload || typeof sessionPayload !== 'object') {
      nextAccount = {
        profile: {
          ...current.account.profile,
        },
        auth: {
          status: 'guest',
          provider: 'local',
          userId: null,
        },
      };
    } else {
      const nextProfile = sessionPayload.profile && typeof sessionPayload.profile === 'object'
        ? { ...current.account.profile, ...sessionPayload.profile }
        : { ...current.account.profile };
      const nextAuth = sessionPayload.auth === null
        ? { status: 'guest', provider: 'local', userId: null }
        : sessionPayload.auth && typeof sessionPayload.auth === 'object'
          ? { ...current.account.auth, ...sessionPayload.auth }
          : { ...current.account.auth };

      nextAccount = {
        profile: nextProfile,
        auth: nextAuth,
      };
    }

    const normalized = normalizePreferences({
      ...current,
      account: nextAccount,
    });
    const saved = savePreferences(normalized);
    set({
      theme: saved.theme,
      settings: saved.settings,
      account: saved.account,
    });
    return saved.account;
  },

  hydratePreferences: () => {
    const loaded = loadPreferences();
    applyThemeToDocument(loaded.theme);
    set({
      theme: loaded.theme,
      settings: loaded.settings,
      account: loaded.account,
    });
    return loaded;
  },
}));
