import { useEffect, useRef, useCallback } from 'react';
import { useChatStore } from '../store/chatStore';
import { apiUrl, readChatStream } from '../lib/api';
import { toast } from 'sonner';

export function useChatStream() {
  const controllerRef = useRef(null);
  const stopStream = useCallback(() => controllerRef.current?.abort(), []);
  useEffect(() => () => controllerRef.current?.abort(), []);

  const sendMessage = useCallback(async (text) => {
    const store = useChatStore.getState();
    const trimmed = text?.trim();
    if (!trimmed || store.isThinking || store.isLoadingSession || !store.activeSessionId) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    store.setThinking(true);
    store.addMessage({ role: 'user', content: trimmed });
    store.addMessage({ role: 'model', content: '' });
    try {
      const response = await fetch(apiUrl('/api/chat/stream'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: trimmed, session_id: store.activeSessionId, request_id: crypto.randomUUID() }),
        signal: controller.signal,
      });
      await readChatStream(response, event => {
        if (event.type === 'text_chunk') store.updateLastMessage(event.content);
        if (event.type === 'search_event') store.setSearching(true);
      });
    } catch (error) {
      store.markLastInterrupted();
      if (error.name !== 'AbortError') toast.error(error.message);
    } finally {
      controllerRef.current = null;
      store.setThinking(false);
      store.setSearching(false);
      store.refreshSessions().catch(() => {});
    }
  }, []);

  return { sendMessage, stopStream };
}
