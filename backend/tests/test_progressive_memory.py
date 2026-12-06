import asyncio
import json
from uuid import uuid4
from types import SimpleNamespace

import httpx
import pytest
from sqlalchemy import select, text

from test_chat_stream import test_client, _fetch_messages
from test_chat_memory import install_model, send
from config import settings
from controllers import chat_controller
from models import memory_service, ollama_agent
from models.chat_context import build_context, message_cost
from models.session_model import ChatTurn, Message, SessionMemory
from schemas.chat_schema import ChatRequest


async def seed(factory, session_id=1, questions=None):
    questions = questions or ['Meu nome é Ana', 'Estudo álgebra', 'Preciso de exercícios']
    async with factory() as db:
        for question in questions:
            db.add_all([Message(session_id=session_id, role='user', content=question),
                        Message(session_id=session_id, role='model', content='Entendido.')])
        await db.commit()
        return await chat_controller._history(db, session_id)


async def read_memory(factory, session_id=1):
    async with factory() as db:
        return await db.get(SessionMemory, session_id)


def enable_small_batches(monkeypatch):
    monkeypatch.setattr(settings, 'MEMORY_TRIGGER_RATIO', 0.01)
    monkeypatch.setattr(settings, 'MEMORY_KEEP_TURNS', 1)


def test_progressive_summary_corrections_and_restart(monkeypatch, test_client):
    client, factory = test_client
    enable_small_batches(monkeypatch)
    calls = install_model(monkeypatch)
    prompts = []

    async def summarize(messages, model=None):
        payload = json.loads(messages[1]['content'])
        prompts.append(payload)
        async with factory() as db:
            assert await db.scalar(select(ChatTurn.request_id).where(ChatTurn.active_session_id == 1))
        return 'Nome: Ana. Estuda álgebra.' if len(prompts) == 1 else 'Nome corrigido: Beatriz. Estuda álgebra.'

    monkeypatch.setattr(memory_service, 'summarize_messages', summarize)
    original = asyncio.run(seed(factory))
    assert send(client, 'Corrigindo: meu nome é Beatriz').status_code == 200
    first = asyncio.run(read_memory(factory))
    assert first.version == 1
    assert first.last_summarized_message_id == original[3].id
    assert 'Nome: Ana' in str(calls[0])
    # Leave the correction in the recent window, then fold it into the next summary.
    send(client, 'Vamos continuar')
    send(client, 'Qual meu nome?')
    memory = asyncio.run(read_memory(factory))
    assert memory.version == 3
    assert 'Beatriz' in memory.summary
    assert any('Beatriz' in str(p['novos_turnos']) for p in prompts)
    assert prompts[1]['memoria_anterior'] == first.summary
    assert len(_fetch_messages(factory, 1)) == 12
    asyncio.run(__import__('main').startup_event())
    assert asyncio.run(read_memory(factory)).summary == memory.summary


@pytest.mark.parametrize('failure', ['exception', 'oversize', 'empty', 'timeout'])
def test_failed_compression_keeps_previous_memory_and_answers(monkeypatch, test_client, failure):
    client, factory = test_client
    enable_small_batches(monkeypatch)
    calls = install_model(monkeypatch)

    async def setup():
        history = await seed(factory)
        await memory_service.save_memory(factory, 1, 0, 'Nome: Ana.', history[1].id)
    asyncio.run(setup())

    async def broken(*args, **kwargs):
        if failure == 'exception':
            raise RuntimeError('offline')
        if failure == 'oversize':
            return 'x' * (settings.MEMORY_SUMMARY_TOKENS + 1)
        if failure == 'timeout':
            await asyncio.sleep(1)
        return ''
    monkeypatch.setattr(settings, 'MEMORY_TIMEOUT_SECONDS', 0.01)
    monkeypatch.setattr(memory_service, 'summarize_messages', broken)
    response = send(client, 'Continue')
    assert 'Entendido.' in response.text
    memory = asyncio.run(read_memory(factory))
    assert memory.summary == 'Nome: Ana.' and memory.version == 1
    assert 'Nome: Ana.' in str(calls[0])


def test_fts_retrieves_original_formula_and_isolates_sessions(test_client):
    _, factory = test_client

    async def run():
        history = await seed(factory, questions=['A fórmula de Bhaskara é x=(-b±√(b²-4ac))/(2a)', 'Outro tema'])
        await seed(factory, session_id=2, questions=['Bhaskara: segredo da outra sessão'])
        async with factory() as db:
            failed = Message(session_id=1, role='user', content='Bhaskara: pergunta interrompida')
            db.add(failed)
            await db.flush()
            db.add(ChatTurn(request_id=str(uuid4()), session_id=1, user_message_id=failed.id, status='interrupted'))
            await db.commit()
        results = await memory_service.retrieve(factory, 1, 'Qual era a fórmula de Bhaskara?', {m.id for m in history})
        assert any('x=(-b' in item for item in results)
        assert 'segredo' not in str(results) and 'interrompida' not in str(results)
        assert await memory_service.retrieve(factory, 1, '" OR * NOT (', {m.id for m in history}) == []
    asyncio.run(run())


def test_search_backfills_old_messages_and_tracks_updates(test_client):
    _, factory = test_client

    async def run():
        history = await seed(factory, questions=['Referência singular de fotossíntese'])
        async with factory() as db:
            # Simulate an index being installed on an existing database.
            await db.execute(text("DROP TABLE message_search"))
            await memory_service.initialize_search(await db.connection())
            await db.commit()
        ids = {m.id for m in history}
        assert await memory_service.retrieve(factory, 1, 'fotossintese', ids)
        async with factory() as db:
            message = await db.get(Message, history[0].id)
            message.content = 'Agora estudamos mitocôndria'
            await db.commit()
        assert not await memory_service.retrieve(factory, 1, 'fotossintese', ids)
        assert await memory_service.retrieve(factory, 1, 'mitocondria', ids)
    asyncio.run(run())


def test_version_conflicts_do_not_overwrite_memory(test_client):
    _, factory = test_client

    async def run():
        assert await memory_service.save_memory(factory, 1, 0, 'Primeira', 2)
        assert not await memory_service.save_memory(factory, 1, 0, 'Conflito', 4)
        assert await memory_service.save_memory(factory, 1, 1, 'Atualizada', 6)
        assert not await memory_service.save_memory(factory, 1, 1, 'Obsoleta', 4)
        memory = await read_memory(factory)
        assert (memory.summary, memory.version, memory.last_summarized_message_id) == ('Atualizada', 2, 6)
    asyncio.run(run())


def test_context_budget_with_summary_and_retrieval(monkeypatch):
    monkeypatch.setattr(settings, 'OLLAMA_CONTEXT_TOKENS', 1600)
    monkeypatch.setattr(settings, 'OLLAMA_RESPONSE_TOKENS', 100)
    history = [Message(id=i, role='user' if i % 2 else 'model', content='Histórico ' * 10) for i in range(1, 25)]
    context = build_context(history, 'Continue', 'Objetivo: estudar álgebra.', 18, ['Fórmula: x²=4', 'x' * 10000])
    assert sum(message_cost(m) for m in context) <= 1244
    assert context[-1] == {'role': 'user', 'content': 'Continue'}
    assert 'Objetivo: estudar álgebra.' in str(context)
    assert 'x' * 10000 not in str(context)


def test_disabled_memory_makes_no_summary_calls(monkeypatch, test_client):
    _, factory = test_client
    monkeypatch.setattr(settings, 'MEMORY_ENABLED', False)

    async def forbidden(*args, **kwargs):
        raise AssertionError('Memory must not run')
    monkeypatch.setattr(memory_service, 'summarize_messages', forbidden)
    monkeypatch.setattr(memory_service, 'retrieve', forbidden)

    async def run():
        history = await seed(factory)
        assert await memory_service.prepare_context(factory, 1, history, 'Oi') == build_context(history, 'Oi')
    asyncio.run(run())


def test_summary_adapter_rejects_truncation(monkeypatch):
    client_class = httpx.AsyncClient

    def handler(request):
        payload = json.loads(request.content)
        assert payload['stream'] is False
        assert payload['options']['temperature'] == 0
        return httpx.Response(200, json={'done': True, 'done_reason': 'length', 'message': {'content': 'Parcial'}})
    monkeypatch.setattr(ollama_agent.httpx, 'AsyncClient',
                        lambda **kwargs: client_class(transport=httpx.MockTransport(handler), **kwargs))
    with pytest.raises(ValueError):
        asyncio.run(ollama_agent.summarize_messages([{'role': 'user', 'content': 'Resuma'}]))


def test_large_backlog_compresses_in_bounded_batches(monkeypatch, test_client):
    _, factory = test_client
    enable_small_batches(monkeypatch)
    prompts = []

    async def summarize(messages, model=None):
        assert sum(message_cost(m) for m in messages) <= settings.OLLAMA_CONTEXT_TOKENS - settings.MEMORY_SUMMARY_TOKENS - 256
        prompts.append(json.loads(messages[1]['content']))
        return 'Objetivo: praticar equações.'
    monkeypatch.setattr(memory_service, 'summarize_messages', summarize)

    async def run():
        history = await seed(factory, questions=[f'Exercício {i}: ' + 'equação ' * 100 for i in range(30)])
        await memory_service.prepare_context(factory, 1, history, 'Continue')
        memory = await read_memory(factory)
        assert memory.version == settings.MEMORY_MAX_BATCHES
        assert memory.last_summarized_message_id < history[-3].id
        assert prompts[1]['memoria_anterior'] == memory.summary
        first_batch = str(prompts[0]['novos_turnos'])
        second_batch = str(prompts[1]['novos_turnos'])
        assert 'Exercício 0:' in first_batch and 'Exercício 0:' not in second_batch
    asyncio.run(run())


def test_cancel_during_summary_releases_session(monkeypatch, test_client):
    _, factory = test_client
    enable_small_batches(monkeypatch)

    async def run():
        await seed(factory)
        entered = asyncio.Event()

        async def summarize(*args, **kwargs):
            entered.set()
            await asyncio.Event().wait()
        monkeypatch.setattr(memory_service, 'summarize_messages', summarize)

        async def connected():
            return False

        async def consume():
            response = await chat_controller._build_sse_response(
                ChatRequest(session_id=1, message='Cancelar durante resumo'),
                SimpleNamespace(is_disconnected=connected))
            return [item async for item in response.body_iterator]

        task = asyncio.create_task(consume())
        await asyncio.wait_for(entered.wait(), timeout=5)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        async with factory() as db:
            turns = list((await db.scalars(select(ChatTurn))).all())
            assert len(turns) == 1
            assert turns[0].status == 'interrupted'
            assert turns[0].active_session_id is None
            assert await db.get(SessionMemory, 1) is None
    asyncio.run(run())
