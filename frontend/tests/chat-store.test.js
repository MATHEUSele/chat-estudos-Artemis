import test from 'node:test';
import assert from 'node:assert/strict';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
    clear: () => { map.clear(); },
  };
}

function createSseResponse(chunks) {
  const payload = chunks.map(c => `data: ${typeof c === 'string' ? c : JSON.stringify(c)}\n\n`).join('');
  return new Response(payload, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

test('initialize deduplicates concurrent calls, persists session_id, and reloads saved session', async () => {
  globalThis.localStorage = createMemoryStorage();
  let createdCount = 0;

  globalThis.fetch = async (url, options = {}) => {
    const method = options.method || 'GET';
    if (url === '/api/sessions' && method === 'GET') {
      return new Response(JSON.stringify(createdCount ? [{ id: 7, title: 'Conversa salva' }, { id: 3, title: 'Antiga' }] : []), { status: 200 });
    }
    if (url === '/api/sessions' && method === 'POST') {
      createdCount += 1;
      return new Response(JSON.stringify({ id: 7, title: 'Nova conversa' }), { status: 201 });
    }
    if (url === '/api/sessions/7/messages') {
      return new Response(JSON.stringify([{ id: 1, role: 'user', content: 'Olá', status: 'complete' }]), { status: 200 });
    }
    if (url === '/api/sessions/3/messages') {
      return new Response(JSON.stringify([{ id: 2, role: 'user', content: 'Sessão 3', status: 'complete' }]), { status: 200 });
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  };

  const { createChatStore } = await import('../src/store/chatStore.js');

  const store1 = createChatStore();
  const [idA, idB] = await Promise.all([
    store1.getState().initialize(),
    store1.getState().initialize(),
  ]);
  assert.equal(idA, 7);
  assert.equal(idB, 7);
  assert.equal(createdCount, 1);
  assert.equal(store1.getState().activeSessionId, 7);
  assert.equal(globalThis.localStorage.getItem('artemis-session'), '7');

  await store1.getState().openSession(3);
  assert.equal(store1.getState().activeSessionId, 3);
  assert.equal(globalThis.localStorage.getItem('artemis-session'), '3');

  const storeAfterReload = createChatStore();
  await storeAfterReload.getState().initialize();
  assert.equal(storeAfterReload.getState().activeSessionId, 3);
  assert.deepEqual(storeAfterReload.getState().messages.map(m => m.content), ['Sessão 3']);
});

test('sendChatMessage reuses the same session_id across multiple turns and syncs SQLite messages', async () => {
  globalThis.localStorage = createMemoryStorage();
  globalThis.localStorage.setItem('artemis-session', '12');

  const dbMessages = [];
  const streamPayloads = [];

  globalThis.fetch = async (url, options = {}) => {
    const method = options.method || 'GET';
    if (url === '/api/sessions' && method === 'GET') {
      return new Response(JSON.stringify([{ id: 12, title: dbMessages[0]?.content || 'Nova conversa' }]), { status: 200 });
    }
    if (url === '/api/sessions/12/messages' && method === 'GET') {
      return new Response(JSON.stringify(dbMessages), { status: 200 });
    }
    if (url === '/api/chat/stream' && method === 'POST') {
      const body = JSON.parse(options.body);
      streamPayloads.push(body);
      dbMessages.push(
        { id: dbMessages.length + 1, role: 'user', content: body.message, status: 'complete' },
        { id: dbMessages.length + 2, role: 'model', content: `Eco: ${body.message}`, status: 'complete' },
      );
      return createSseResponse([
        { type: 'text_chunk', content: `Eco: ${body.message}` },
        { type: 'end', content: '' },
        '[DONE]',
      ]);
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  };

  const { createChatStore } = await import('../src/store/chatStore.js');
  const { sendChatMessage } = await import('../src/hooks/useChatStream.js');
  const store = createChatStore();

  await sendChatMessage('Primeira mensagem', { storeHook: store, onError: () => {} });
  await sendChatMessage('Segunda mensagem', { storeHook: store, onError: () => {} });

  assert.equal(streamPayloads.length, 2);
  assert.equal(streamPayloads[0].session_id, 12);
  assert.equal(streamPayloads[1].session_id, 12);
  assert.notEqual(streamPayloads[0].request_id, streamPayloads[1].request_id);
  assert.equal(store.getState().activeSessionId, 12);
  assert.equal(globalThis.localStorage.getItem('artemis-session'), '12');
  assert.deepEqual(
    store.getState().messages.map(m => [m.role, m.content]),
    [
      ['user', 'Primeira mensagem'],
      ['model', 'Eco: Primeira mensagem'],
      ['user', 'Segunda mensagem'],
      ['model', 'Eco: Segunda mensagem'],
    ],
  );
});

test('markLastInterrupted marks user turn interrupted and removes empty model placeholder', async () => {
  globalThis.localStorage = createMemoryStorage();
  const { createChatStore } = await import('../src/store/chatStore.js');
  const store = createChatStore();

  store.getState().addMessage({ role: 'user', content: 'Pergunta sem resposta', status: 'pending' });
  store.getState().addMessage({ role: 'model', content: '' });
  store.getState().markLastInterrupted();

  const messages = store.getState().messages;
  assert.equal(messages.length, 1);
  assert.equal(messages[0].role, 'user');
  assert.equal(messages[0].status, 'interrupted');
});
