import { useEffect, useRef, useCallback } from 'react';
import { useChatStore } from '../store/chatStore.js';
import { apiUrl, readChatStream } from '../lib/api.js';
import { toast } from 'sonner';

function createRequestId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => {
    const rand = Math.floor(Math.random() * 16);
    const value = char === 'x' ? rand : (rand & 0x3) | 0x8;
    return value.toString(16);
  });
}

export async function sendChatMessage(text, { storeHook = useChatStore, controllerRef = { current: null }, onError = msg => toast.error(msg) } = {}) {
  const initialStore = storeHook.getState();
  const trimmed = text?.trim();
  if (!trimmed || initialStore.isThinking || initialStore.isLoadingSession) return false;

  const sessionId = initialStore.activeSessionId || await initialStore.ensureActiveSession();
  const store = storeHook.getState();
  if (!sessionId || store.isThinking) return false;

  const controller = new AbortController();
  controllerRef.current = controller;
  store.setThinking(true);
  store.addMessage({ role: 'user', content: trimmed, status: 'pending' });
  store.addMessage({ role: 'model', content: '' });
  try {
    const response = await fetch(apiUrl('/api/chat/stream'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: trimmed, session_id: sessionId, request_id: createRequestId() }),
      signal: controller.signal,
    });
    await readChatStream(response, event => {
      if (event.type === 'text_chunk') storeHook.getState().updateLastMessage(event.content);
      if (event.type === 'search_event') storeHook.getState().setSearching(true);
    });
    await storeHook.getState().syncSessionMessages(sessionId).catch(() => {});
    return true;
  } catch (error) {
    storeHook.getState().markLastInterrupted();
    if (error.name !== 'AbortError') onError(error.message);
    return false;
  } finally {
    controllerRef.current = null;
    const latest = storeHook.getState();
    latest.setThinking(false);
    latest.setSearching(false);
    latest.refreshSessions().catch(() => {});
  }
}

export function useChatStream() {
  const controllerRef = useRef(null);
  const stopStream = useCallback(() => controllerRef.current?.abort(), []);
  useEffect(() => () => controllerRef.current?.abort(), []);

  const sendMessage = useCallback(async (text) => {
    await sendChatMessage(text, { controllerRef });
  }, []);

  return { sendMessage, stopStream };
}
