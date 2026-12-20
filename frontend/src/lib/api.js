export function apiUrl(path) {
  let base = import.meta.env?.VITE_BACKEND_URL || '';
  if (base && !/^https?:\/\//.test(base)) base = `${window.location.protocol}//${base}`;
  return `${base.replace(/\/$/, '')}${path}`;
}

export async function api(path, options) {
  const response = await fetch(apiUrl(path), options);
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(typeof body.detail === 'string' ? body.detail : 'Não foi possível acessar a conversa.');
  }
  return response.json();
}

export async function readChatStream(response, onEvent) {
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(typeof body.detail === 'string' ? body.detail : 'Não foi possível enviar a mensagem.');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let ended = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      let index;
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index).trimEnd();
        buffer = buffer.slice(index + 1);
        if (!line.startsWith('data: ')) continue;
        const data = line.slice(6);
        if (data === '[DONE]') continue;
        const event = JSON.parse(data);
        if (event.type === 'error') throw new Error(event.content);
        if (event.type === 'end') ended = true;
        onEvent(event);
      }
      if (done) break;
    }
    if (!ended) throw new Error('A resposta foi interrompida. Tente novamente.');
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
