"""Opt-in live Ollama smoke test using fictional data and a temporary database.

Run from repository root: backend/venv/Scripts/python.exe backend/tests/manual_memory_smoke.py
"""
import asyncio
import json
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from config import settings
from database import Base
from models.chat_context import message_cost
from models.memory_service import initialize_search, prepare_context
from models.ollama_agent import stream_chat_response
from models.session_model import Message, SessionMemory


async def run():
    settings.MEMORY_TRIGGER_RATIO = 0.01
    settings.MEMORY_KEEP_TURNS = 1
    with tempfile.TemporaryDirectory(prefix='artemis-memory-smoke-') as folder:
        engine = create_async_engine('sqlite+aiosqlite:///' + str(Path(folder) / 'smoke.db'))
        factory = async_sessionmaker(engine, expire_on_commit=False)
        try:
            async with engine.begin() as conn:
                await conn.run_sync(Base.metadata.create_all)
                await initialize_search(conn)
            for questions, query in [
                (['Meu nome é Marina. Minha meta é passar na prova de álgebra.',
                  'A fórmula de Bhaskara é x=(-b±√(b²-4ac))/(2a).',
                  'Tenho dificuldade para calcular o discriminante delta.',
                  'Hoje quero praticar equações.'], 'Qual é meu nome e minha meta?'),
                (['Correção: meu nome é Beatriz, não Marina.',
                  'Podemos continuar os estudos.'], 'Qual é meu nome corrigido? E qual era a fórmula de Bhaskara?'),
            ]:
                async with factory() as db:
                    for question in questions:
                        db.add_all([Message(session_id=1, role='user', content=question),
                                    Message(session_id=1, role='model', content='Entendido.')])
                    await db.commit()
                    history = list((await db.scalars(select(Message).order_by(Message.id))).all())
                start = time.monotonic()
                context = await prepare_context(factory, 1, history, query)
                async with factory() as db:
                    memory = await db.get(SessionMemory, 1)
                answer = ''
                async for chunk in stream_chat_response(context):
                    event = json.loads(chunk)
                    if event['type'] == 'error':
                        raise RuntimeError(event['content'])
                    if event['type'] == 'text_chunk':
                        answer += event['content']
                print(json.dumps({'summary': memory.summary if memory else None,
                                  'version': memory.version if memory else None,
                                  'context_estimate': sum(message_cost(m) for m in context),
                                  'retrieved': [m['content'] for m in context if m['content'].startswith('Trecho original')],
                                  'answer': answer, 'seconds': round(time.monotonic() - start, 2)},
                                 ensure_ascii=True), flush=True)
                assert memory is not None, 'Ollama did not produce a valid summary'
        finally:
            await engine.dispose()


if __name__ == '__main__':
    asyncio.run(run())
