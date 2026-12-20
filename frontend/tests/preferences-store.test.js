import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PREFERENCES,
  MAX_DISPLAY_NAME_LENGTH,
  PREFERENCES_STORAGE_KEY,
  SUPPORTED_SPEECH_LANGS,
  SUPPORTED_THEMES,
  applyThemeToDocument,
  getUserInitials,
  loadPreferences,
  normalizePreferences,
  sanitizeDisplayName,
  savePreferences,
} from '../src/lib/preferencesStorage.js';
import { usePreferencesStore } from '../src/store/preferencesStore.js';

function createMemoryStorage(initialEntries = {}) {
  const map = new Map(Object.entries(initialEntries));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
    clear() {
      map.clear();
    },
  };
}

function createThrowingStorage() {
  return {
    getItem() {
      throw new Error('QuotaExceededError / Private Mode');
    },
    setItem() {
      throw new Error('QuotaExceededError / Private Mode');
    },
  };
}

function createMockDocument() {
  return {
    documentElement: {
      dataset: {},
      style: {},
    },
  };
}

test('exports expected constants and default schema', () => {
  assert.equal(PREFERENCES_STORAGE_KEY, 'artemis-preferences-v1');
  assert.deepEqual(SUPPORTED_THEMES, ['dark', 'light']);
  assert.deepEqual(SUPPORTED_SPEECH_LANGS, ['pt-BR', 'en-US', 'es-ES']);
  assert.equal(MAX_DISPLAY_NAME_LENGTH, 60);
  assert.deepEqual(DEFAULT_PREFERENCES, {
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
        status: 'guest',
        provider: 'local',
        userId: null,
      },
    },
  });
});

test('returns safe defaults when storage is empty, undefined, corrupted, or throws', () => {
  const emptyStorage = createMemoryStorage();
  assert.deepEqual(loadPreferences(emptyStorage), DEFAULT_PREFERENCES);
  assert.deepEqual(loadPreferences(undefined), DEFAULT_PREFERENCES);
  assert.deepEqual(loadPreferences(null), DEFAULT_PREFERENCES);

  const corruptedStorage = createMemoryStorage({
    [PREFERENCES_STORAGE_KEY]: '{invalid-json',
  });
  assert.deepEqual(loadPreferences(corruptedStorage), DEFAULT_PREFERENCES);

  const throwingStorage = createThrowingStorage();
  assert.deepEqual(loadPreferences(throwingStorage), DEFAULT_PREFERENCES);

  const savedOnThrowing = savePreferences({ theme: 'light' }, throwingStorage);
  assert.equal(savedOnThrowing.theme, 'light');
});

test('persists and reloads theme (dark and light) while rejecting invalid values', () => {
  const storage = createMemoryStorage();

  const savedLight = savePreferences({ theme: 'light' }, storage);
  assert.equal(savedLight.theme, 'light');
  assert.equal(loadPreferences(storage).theme, 'light');

  const savedDark = savePreferences({ theme: 'dark' }, storage);
  assert.equal(savedDark.theme, 'dark');
  assert.equal(loadPreferences(storage).theme, 'dark');

  const savedInvalid = savePreferences({ theme: 'neon-cyberpunk' }, storage);
  assert.equal(savedInvalid.theme, 'dark');
  assert.equal(loadPreferences(storage).theme, 'dark');
});

test('applyThemeToDocument applies dataset.theme and style.colorScheme safely', () => {
  const mockDoc = createMockDocument();

  const appliedLight = applyThemeToDocument('light', mockDoc);
  assert.equal(appliedLight, 'light');
  assert.equal(mockDoc.documentElement.dataset.theme, 'light');
  assert.equal(mockDoc.documentElement.style.colorScheme, 'light');

  const appliedFallback = applyThemeToDocument('invalid-theme', mockDoc);
  assert.equal(appliedFallback, 'dark');
  assert.equal(mockDoc.documentElement.dataset.theme, 'dark');
  assert.equal(mockDoc.documentElement.style.colorScheme, 'dark');

  // Safe when document or documentElement is missing
  assert.equal(applyThemeToDocument('light', null), 'light');
  assert.equal(applyThemeToDocument('dark', {}), 'dark');
});

test('sanitizes and persists displayName and computes getUserInitials', () => {
  assert.equal(sanitizeDisplayName(null), '');
  assert.equal(sanitizeDisplayName(12345), '');
  assert.equal(sanitizeDisplayName('   Ana   Maria \n  Silva  '), 'Ana Maria Silva');

  const longName = `  ${'A'.repeat(40)}   ${'B'.repeat(40)}  `;
  const sanitizedLong = sanitizeDisplayName(longName);
  assert.equal(sanitizedLong.length, MAX_DISPLAY_NAME_LENGTH);
  assert.ok(!sanitizedLong.includes('  '));

  assert.equal(getUserInitials(''), '');
  assert.equal(getUserInitials('   '), '');
  assert.equal(getUserInitials('Matheus'), 'M');
  assert.equal(getUserInitials('ana silva'), 'AS');
  assert.equal(getUserInitials('  João   Pedro   Souza '), 'JS');

  const storage = createMemoryStorage();
  savePreferences({
    account: {
      profile: {
        displayName: '   Matheus   Estudos  ',
      },
    },
  }, storage);

  const reloaded = loadPreferences(storage);
  assert.equal(reloaded.account.profile.displayName, 'Matheus Estudos');
});

test('persists and normalizes settings (sendOnEnter, autoSendVoice, speechLang)', () => {
  const storage = createMemoryStorage();

  savePreferences({
    settings: {
      sendOnEnter: false,
      autoSendVoice: true,
      speechLang: 'en-US',
    },
  }, storage);

  const loaded = loadPreferences(storage);
  assert.deepEqual(loaded.settings, {
    sendOnEnter: false,
    autoSendVoice: true,
    speechLang: 'en-US',
  });

  const normalizedInvalid = normalizePreferences({
    settings: {
      sendOnEnter: 'no',
      autoSendVoice: 1,
      speechLang: 'fr-FR',
    },
  });
  assert.deepEqual(normalizedInvalid.settings, {
    sendOnEnter: true,
    autoSendVoice: false,
    speechLang: 'pt-BR',
  });
});

test('maintains account.auth guest/local structure by default and normalizes future auth session', () => {
  const defaults = normalizePreferences({});
  assert.deepEqual(defaults.account.auth, {
    status: 'guest',
    provider: 'local',
    userId: null,
  });

  const authenticated = normalizePreferences({
    account: {
      profile: {
        displayName: '  Ana   Clara ',
        email: '  ana@example.com  ',
        avatarUrl: ' https://example.com/avatar.png ',
      },
      auth: {
        status: 'authenticated',
        provider: 'google',
        userId: '  google-uid-123  ',
      },
    },
  });

  assert.deepEqual(authenticated.account, {
    profile: {
      displayName: 'Ana Clara',
      email: 'ana@example.com',
      avatarUrl: 'https://example.com/avatar.png',
    },
    auth: {
      status: 'authenticated',
      provider: 'google',
      userId: 'google-uid-123',
    },
  });

  const invalidAuth = normalizePreferences({
    account: {
      profile: {
        email: '   ',
        avatarUrl: '',
      },
      auth: {
        status: 'admin',
        provider: 'github',
        userId: '   ',
      },
    },
  });

  assert.deepEqual(invalidAuth.account.auth, {
    status: 'guest',
    provider: 'local',
    userId: null,
  });
  assert.equal(invalidAuth.account.profile.email, null);
  assert.equal(invalidAuth.account.profile.avatarUrl, null);
});

test('usePreferencesStore actions update state, document theme, modal state, and localStorage', () => {
  const prevStorage = globalThis.localStorage;
  const prevDocument = globalThis.document;
  const memoryStorage = createMemoryStorage();
  const mockDoc = createMockDocument();

  globalThis.localStorage = memoryStorage;
  globalThis.document = mockDoc;

  try {
    usePreferencesStore.getState().hydratePreferences();
    usePreferencesStore.getState().closeModal();

    assert.equal(usePreferencesStore.getState().theme, 'dark');
    assert.equal(mockDoc.documentElement.dataset.theme, 'dark');
    assert.equal(usePreferencesStore.getState().activeModal, null);

    usePreferencesStore.getState().openModal();
    assert.equal(usePreferencesStore.getState().activeModal, 'settings');

    usePreferencesStore.getState().openModal('account');
    assert.equal(usePreferencesStore.getState().activeModal, 'account');

    usePreferencesStore.getState().openModal('unexpected-tab');
    assert.equal(usePreferencesStore.getState().activeModal, 'settings');

    usePreferencesStore.getState().closeModal();
    assert.equal(usePreferencesStore.getState().activeModal, null);

    usePreferencesStore.getState().setTheme('light');
    assert.equal(usePreferencesStore.getState().theme, 'light');
    assert.equal(mockDoc.documentElement.dataset.theme, 'light');
    assert.equal(loadPreferences(memoryStorage).theme, 'light');

    usePreferencesStore.getState().toggleTheme();
    assert.equal(usePreferencesStore.getState().theme, 'dark');
    assert.equal(mockDoc.documentElement.dataset.theme, 'dark');

    usePreferencesStore.getState().updateSettings({
      sendOnEnter: false,
      speechLang: 'es-ES',
    });
    assert.deepEqual(usePreferencesStore.getState().settings, {
      sendOnEnter: false,
      autoSendVoice: false,
      speechLang: 'es-ES',
    });

    const savedName = usePreferencesStore.getState().setDisplayName('  Carlos   Alberto  ');
    assert.equal(savedName, 'Carlos Alberto');
    assert.equal(usePreferencesStore.getState().account.profile.displayName, 'Carlos Alberto');

    usePreferencesStore.getState().setAuthSession({
      profile: {
        email: 'carlos@example.com',
        avatarUrl: 'https://example.com/c.png',
      },
      auth: {
        status: 'authenticated',
        provider: 'google',
        userId: 'uid-999',
      },
    });
    assert.deepEqual(usePreferencesStore.getState().account.auth, {
      status: 'authenticated',
      provider: 'google',
      userId: 'uid-999',
    });
    assert.equal(usePreferencesStore.getState().account.profile.displayName, 'Carlos Alberto');
    assert.equal(usePreferencesStore.getState().account.profile.email, 'carlos@example.com');

    // Resetting auth session via null keeps profile while resetting auth to guest/local
    usePreferencesStore.getState().setAuthSession(null);
    assert.deepEqual(usePreferencesStore.getState().account.auth, {
      status: 'guest',
      provider: 'local',
      userId: null,
    });
    assert.equal(usePreferencesStore.getState().account.profile.displayName, 'Carlos Alberto');

    // Direct storage change reflected via hydratePreferences
    savePreferences({
      ...loadPreferences(memoryStorage),
      theme: 'light',
    }, memoryStorage);
    usePreferencesStore.getState().hydratePreferences();
    assert.equal(usePreferencesStore.getState().theme, 'light');
    assert.equal(mockDoc.documentElement.dataset.theme, 'light');
  } finally {
    globalThis.localStorage = prevStorage;
    globalThis.document = prevDocument;
  }
});
