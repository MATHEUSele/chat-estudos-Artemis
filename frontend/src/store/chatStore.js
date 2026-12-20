import { create } from 'zustand';
import { api } from '../lib/api.js';

const SESSION_STORAGE_KEY = 'artemis-session';

function readSavedSessionId() {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function rememberSession(id) {
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, String(id));
  } catch {
    /* Storage may be unavailable. */
  }
}

export function createChatStore() {
  let localInitPromise = null;

  return create((set, get) => ({
    messages: [],
    sessions: [],
    activeSessionId: null,
    isLoadingSession: false,
    initialized: false,
    sessionError: '',
    isRecording: false,
    isThinking: false,
    isSearching: false,

    initialize: async () => {
      if (get().initialized) return get().activeSessionId;
      if (localInitPromise) return localInitPromise;

      localInitPromise = (async () => {
        set({ isLoadingSession: true, sessionError: '' });
        try {
          const sessions = await api('/api/sessions');
          const saved = readSavedSessionId();
          const selected = (saved ? sessions.find(s => s.id === saved) : null) || sessions[0];
          const session = selected || await api('/api/sessions', { method: 'POST' });
          const messages = await api(`/api/sessions/${session.id}/messages`);
          rememberSession(session.id);
          set({
            sessions: selected ? sessions : [session],
            activeSessionId: session.id,
            messages,
            initialized: true,
          });
          return session.id;
        } catch (error) {
          set({ sessionError: error.message });
          return null;
        } finally {
          localInitPromise = null;
          set({ isLoadingSession: false });
        }
      })();

      return localInitPromise;
    },
    ensureActiveSession: async () => {
      const current = get().activeSessionId;
      if (current) return current;
      return get().initialize();
    },
    openSession: async (id) => {
      if (get().isThinking || get().isLoadingSession) return;
      if (get().activeSessionId === id && get().initialized && !get().sessionError) {
        rememberSession(id);
        return;
      }
      set({ isLoadingSession: true, sessionError: '' });
      try {
        const messages = await api(`/api/sessions/${id}/messages`);
        rememberSession(id);
        set({ activeSessionId: id, messages, initialized: true });
      } catch (error) {
        set({ sessionError: error.message });
      } finally {
        set({ isLoadingSession: false });
      }
    },
    newSession: async () => {
      if (get().isThinking || get().isLoadingSession) return null;
      set({ isLoadingSession: true, sessionError: '' });
      try {
        const session = await api('/api/sessions', { method: 'POST' });
        rememberSession(session.id);
        set(state => ({
          sessions: [session, ...state.sessions.filter(s => s.id !== session.id)],
          activeSessionId: session.id,
          messages: [],
          initialized: true,
        }));
        return session.id;
      } catch (error) {
        set({ sessionError: error.message });
        return null;
      } finally {
        set({ isLoadingSession: false });
      }
    },
    refreshSessions: async () => {
      const sessions = await api('/api/sessions');
      const activeId = get().activeSessionId;
      if (activeId && !sessions.some(s => s.id === activeId) && sessions.length > 0) {
        const nextId = sessions[0].id;
        const messages = await api(`/api/sessions/${nextId}/messages`);
        rememberSession(nextId);
        set({ sessions, activeSessionId: nextId, messages });
        return;
      }
      set({ sessions });
    },
    syncSessionMessages: async (sessionId) => {
      const targetId = sessionId ?? get().activeSessionId;
      if (!targetId) return;
      const messages = await api(`/api/sessions/${targetId}/messages`);
      if (get().activeSessionId === targetId) {
        set({ messages });
      }
    },
    addMessage: (message) => set(state => ({ messages: [...state.messages, message] })),
    updateLastMessage: (chunk) => set(state => {
      const messages = [...state.messages];
      const index = messages.length - 1;
      if (index >= 0 && messages[index].role === 'model') {
        messages[index] = { ...messages[index], content: messages[index].content + chunk };
      }
      return { messages };
    }),
    markLastInterrupted: () => set(state => {
      const messages = [...state.messages];
      for (let i = messages.length - 1; i >= 0; i -= 1) {
        if (messages[i].role === 'model' && !messages[i].content) {
          messages.splice(i, 1);
          continue;
        }
        if (messages[i].role === 'user') {
          messages[i] = { ...messages[i], status: 'interrupted' };
          break;
        }
      }
      return { messages };
    }),
    setRecording: (isRecording) => set({ isRecording }),
    setThinking: (isThinking) => set({ isThinking }),
    setSearching: (isSearching) => set({ isSearching }),
  }));
}

export const useChatStore = createChatStore();
