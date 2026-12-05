import asyncio
import json
from types import SimpleNamespace
from uuid import uuid4

import httpx
import pytest
from test_chat_stream import test_client, _fetch_messages, _parse_sse_events
from controllers import chat_controller
from models.session_model import Message, ChatTurn
from models.chat_context import build_context, message_cost
from models import ollama_agent
from config import settings
from schemas.chat_schema import ChatRequest
import main


def install_model(monkeypatch, fail=False):
    calls = []

    async def stream(messages, model=None):
        calls.append(messages)
        yield json.dumps({"type": "text_chunk", "content": "Entendido."})
        yield json.dumps({"type": "error" if fail else "end", "content": "Falha" if fail else ""})

    monkeypatch.setattr(chat_controller, "stream_chat_response", stream)
    return calls


def send(client, text, session=1, **extra):
    return client.post('/api/chat/stream', json={"session_id": session, "message": text, **extra})


def test_memory_isolation_and_reload(monkeypatch, test_client):
    client, _ = test_client
    calls = install_model(monkeypatch)
    assert send(client, "Meu nome é Ana").status_code == 200
    assert send(client, "Qual meu nome?").status_code == 200
    assert calls[1][1:] == [
        {"role": "user", "content": "Meu nome é Ana"},
        {"role": "assistant", "content": "Entendido."},
        {"role": "user", "content": "Qual meu nome?"},
    ]
    assert send(client, "Outra conversa", session=2).status_code == 200
    assert len(calls[2]) == 2
    history = client.get('/api/sessions/1/messages').json()
    assert len(history) == 4
    assert history[0]['content'] == 'Meu nome é Ana'
    assert all(m['status'] == 'complete' for m in history)
    sessions = client.get('/api/sessions').json()
    assert next(s for s in sessions if s['id'] == 1)['title'] == 'Meu nome é Ana'
    assert send(client, "Oi", session=9999).status_code == 404


def test_request_id_replays_without_duplicate(monkeypatch, test_client):
    client, factory = test_client
    calls = install_model(monkeypatch)
    request_id = str(uuid4())
    first = send(client, "Oi", request_id=request_id)
    second = send(client, "Oi", request_id=request_id)
    assert first.status_code == second.status_code == 200
    assert [json.loads(e) for e in _parse_sse_events(first.text)[:-1]] == [
        json.loads(e) for e in _parse_sse_events(second.text)[:-1]]
    assert len(calls) == 1
    assert len(_fetch_messages(factory, 1)) == 2
    assert send(client, "Outro texto", request_id=request_id).status_code == 409
    assert send(client, "Oi", session=2, request_id=request_id).status_code == 409


def test_partial_response_excluded_and_session_released(monkeypatch, test_client):
    client, factory = test_client
    install_model(monkeypatch, fail=True)
    request_id = str(uuid4())
    send(client, "Pergunta falhou", request_id=request_id)
    assert len(_fetch_messages(factory, 1)) == 1
    assert client.get('/api/sessions/1/messages').json()[0]['status'] == 'interrupted'
    assert send(client, "Pergunta falhou", request_id=request_id).status_code == 409
    calls = install_model(monkeypatch)
    send(client, "Nova pergunta")
    assert len(calls[0]) == 2


def test_pending_turn_blocks_second_send_without_persisting(monkeypatch, test_client):
    client, factory = test_client
    calls = install_model(monkeypatch)

    async def seed():
        async with factory() as db:
            message = Message(session_id=1, role='user', content='Em andamento')
            db.add(message)
            await db.flush()
            db.add(ChatTurn(request_id=str(uuid4()), session_id=1, active_session_id=1,
                            user_message_id=message.id, status='pending'))
            await db.commit()
    asyncio.run(seed())
    assert send(client, 'Segunda').status_code == 409
    assert len(_fetch_messages(factory, 1)) == 1
    assert calls == []


def test_context_budget_preserves_recent_pairs(monkeypatch):
    monkeypatch.setattr(settings, 'OLLAMA_CONTEXT_TOKENS', 1200)
    monkeypatch.setattr(settings, 'OLLAMA_RESPONSE_TOKENS', 100)
    history = [Message(role='user', content='a' * 800), Message(role='model', content='b' * 800),
               Message(role='user', content='Recente'), Message(role='model', content='Resposta recente')]
    context = build_context(history, 'E agora?')
    assert [m['content'] for m in context[1:]] == ['Recente', 'Resposta recente', 'E agora?']
    assert sum(message_cost(m) for m in context) <= 844
    with pytest.raises(ValueError):
        build_context([], 'á' * 1000)


def test_long_message_not_saved(monkeypatch, test_client):
    client, factory = test_client
    assert send(client, 'x' * 100000).status_code == 422
    assert _fetch_messages(factory, 1) == []


def test_disconnect_releases_turn_without_partial_history(monkeypatch, test_client):
    client, factory = test_client
    install_model(monkeypatch)

    async def disconnected():
        return True

    async def consume():
        response = await chat_controller._build_sse_response(
            ChatRequest(session_id=1, message='Conexão perdida'),
            SimpleNamespace(is_disconnected=disconnected),
        )
        return [event async for event in response.body_iterator]

    assert asyncio.run(consume()) == []
    assert client.get('/api/sessions/1/messages').json()[0]['status'] == 'interrupted'
    assert len(_fetch_messages(factory, 1)) == 1
    assert send(client, 'Tentar de novo').status_code == 200


def test_startup_preserves_legacy_sessions_and_recovers_pending(test_client):
    client, factory = test_client

    async def seed_and_restart():
        async with factory() as db:
            legacy = Message(session_id=42, role='user', content='Histórico antigo')
            db.add(legacy)
            await db.flush()
            db.add(ChatTurn(request_id=str(uuid4()), session_id=42, active_session_id=42,
                            user_message_id=legacy.id, status='pending'))
            await db.commit()
        await main.startup_event()
        await main.startup_event()  # Recovery is idempotent.

    asyncio.run(seed_and_restart())
    assert any(s['id'] == 42 for s in client.get('/api/sessions').json())
    history = client.get('/api/sessions/42/messages').json()
    assert len(history) == 1
    assert history[0]['content'] == 'Histórico antigo'
    assert history[0]['status'] == 'interrupted'


@pytest.mark.parametrize('tail', [
    {'done': True}, {'error': 'Model unavailable'}, None,
])
def test_ollama_chat_protocol_and_incomplete_stream(monkeypatch, tail):
    captured = []
    messages = [{'role': 'user', 'content': 'Olá'}]

    def handler(request):
        assert request.url.path == '/api/chat'
        captured.append(json.loads(request.content))
        lines = [json.dumps({'message': {'role': 'assistant', 'content': 'Olá!'}, 'done': False})]
        if tail is not None:
            lines.append(json.dumps(tail))
        return httpx.Response(200, text='\n'.join(lines))

    client_class = httpx.AsyncClient
    monkeypatch.setattr(ollama_agent.httpx, 'AsyncClient',
                        lambda **kwargs: client_class(transport=httpx.MockTransport(handler), **kwargs))

    async def collect():
        return [json.loads(chunk) async for chunk in ollama_agent.stream_chat_response(messages)]
    events = asyncio.run(collect())
    assert captured[0]['messages'] == messages
    assert captured[0]['options']['num_ctx'] == settings.OLLAMA_CONTEXT_TOKENS
    assert events[0] == {'type': 'text_chunk', 'content': 'Olá!'}
    assert events[-1]['type'] == ('end' if tail == {'done': True} else 'error')
