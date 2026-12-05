import { create } from 'zustand';
import { api } from '../lib/api';

function rememberSession(id) {
  try { localStorage.setItem('artemis-session', String(id)); } catch { /* Storage may be unavailable. */ }
}

export const useChatStore = create((set, get) => ({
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
    if (get().initialized || get().isLoadingSession) return;
    set({ isLoadingSession: true, sessionError: '' });
    try {
      const sessions = await api('/api/sessions');
      let saved;
      try { saved = Number(localStorage.getItem('artemis-session')); } catch { /* optional */ }
      const selected = sessions.find(s => s.id === saved) || sessions[0];
      const session = selected || await api('/api/sessions', { method: 'POST' });
      const messages = await api(`/api/sessions/${session.id}/messages`);
      rememberSession(session.id);
      set({ sessions: selected ? sessions : [session], activeSessionId: session.id, messages, initialized: true });
    } catch (error) {
      set({ sessionError: error.message });
    } finally {
      set({ isLoadingSession: false });
    }
  },
  openSession: async (id) => {
    if (get().isThinking || get().isLoadingSession) return;
    set({ isLoadingSession: true, sessionError: '' });
    try {
      const messages = await api(`/api/sessions/${id}/messages`);
      rememberSession(id);
      set({ activeSessionId: id, messages });
    } catch (error) {
      set({ sessionError: error.message });
    } finally {
      set({ isLoadingSession: false });
    }
  },
  newSession: async () => {
    if (get().isThinking || get().isLoadingSession) return;
    set({ isLoadingSession: true, sessionError: '' });
    try {
      const session = await api('/api/sessions', { method: 'POST' });
      rememberSession(session.id);
      set(state => ({ sessions: [session, ...state.sessions], activeSessionId: session.id, messages: [], initialized: true }));
    } catch (error) {
      set({ sessionError: error.message });
    } finally {
      set({ isLoadingSession: false });
    }
  },
  refreshSessions: async () => {
    const sessions = await api('/api/sessions');
    set({ sessions });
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
  markLastInterrupted: () => set(state => ({
    messages: state.messages.map((m, i) => i === state.messages.length - 1 ? { ...m, status: 'interrupted' } : m),
  })),
  setRecording: (isRecording) => set({ isRecording }),
  setThinking: (isThinking) => set({ isThinking }),
  setSearching: (isSearching) => set({ isSearching }),
}));
