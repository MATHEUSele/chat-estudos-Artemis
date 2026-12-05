import test from 'node:test';
import assert from 'node:assert/strict';
import { readChatStream } from '../src/lib/api.js';

function streamResponse(text) {
  const bytes = new TextEncoder().encode(text);
  return new Response(new ReadableStream({
    start(controller) {
      // Split every UTF-8 character and SSE frame across network reads.
      for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
      controller.close();
    },
  }));
}

test('parses streamed UTF-8 and completion across arbitrary network chunks', async () => {
  const events = [];
  await readChatStream(streamResponse('data: {"type":"text_chunk","content":"Olá!"}\n\ndata: {"type":"end"}\n\ndata: [DONE]\n\n'), e => events.push(e));
  assert.equal(events[0].content, 'Olá!');
  assert.equal(events[1].type, 'end');
});

test('EOF without completion is an interruption', async () => {
  await assert.rejects(readChatStream(streamResponse('data: {"type":"text_chunk","content":"Parcial"}\n\n'), () => {}), /interrompida/);
});

test('server error is surfaced instead of treated as completed', async () => {
  await assert.rejects(readChatStream(streamResponse('data: {"type":"error","content":"Ollama offline"}\n\n'), () => {}), /Ollama offline/);
});

test('HTTP validation error is surfaced', async () => {
  await assert.rejects(readChatStream(new Response(JSON.stringify({ detail: 'Mensagem muito longa' }), { status: 422 }), () => {}), /Mensagem muito longa/);
});
