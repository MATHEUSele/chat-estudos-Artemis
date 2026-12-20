import json
import logging
from typing import Optional
from uuid import UUID, uuid4

import anyio
from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import ValidationError
from sqlalchemy import select, or_
from sqlalchemy.exc import IntegrityError
from database import AsyncSessionLocal
from models.chat_context import build_context
from models.memory_service import prepare_context
from models.ollama_agent import stream_chat_response
from models.session_model import ChatSession, ChatTurn, Message
from schemas.chat_schema import ChatRequest, ChatStreamEvent

router = APIRouter()
logger = logging.getLogger(__name__)
SSE_OPENAPI_RESPONSE = {200: {"description": "Stream SSE de eventos de chat", "content": {
    "text/event-stream": {"schema": ChatStreamEvent.model_json_schema()}}}}


def _format_sse(payload):
    return f"data: {payload}\n\n"


async def _history(db, session_id):
    return list((await db.scalars(
        select(Message).outerjoin(ChatTurn, ChatTurn.user_message_id == Message.id)
        .where(Message.session_id == session_id)
        .where(or_(ChatTurn.request_id.is_(None), ChatTurn.status == "complete"))
        .order_by(Message.id)
    )).all())


@router.post("/api/sessions", status_code=201, tags=["Sessions"])
async def create_session():
    async with AsyncSessionLocal() as db:
        session = ChatSession()
        db.add(session)
        await db.commit()
        return {"id": session.id, "title": "Nova conversa", "created_at": session.created_at}


@router.get("/api/sessions", tags=["Sessions"])
async def list_sessions():
    async with AsyncSessionLocal() as db:
        title = (select(Message.content).where(Message.session_id == ChatSession.id)
                 .where(Message.role == "user").order_by(Message.id).limit(1).scalar_subquery())
        rows = await db.execute(select(ChatSession, title).order_by(ChatSession.id.desc()))
        return [{"id": s.id, "title": (text or "Nova conversa")[:80], "created_at": s.created_at}
                for s, text in rows]


@router.get("/api/sessions/{session_id}/messages", tags=["Sessions"])
async def session_messages(session_id: int):
    async with AsyncSessionLocal() as db:
        if not await db.get(ChatSession, session_id):
            raise HTTPException(404, "Conversa não encontrada.")
        rows = await db.execute(
            select(Message, ChatTurn.status)
            .outerjoin(ChatTurn, ChatTurn.user_message_id == Message.id)
            .where(Message.session_id == session_id).order_by(Message.id)
        )
        return [{"id": m.id, "role": m.role, "content": m.content,
                 "status": status or "complete"} for m, status in rows]


async def _finish_turn(request_id, status, content=""):
    async with AsyncSessionLocal() as db:
        turn = await db.get(ChatTurn, request_id)
        if turn.status != "pending":
            return
        if status == "complete":
            message = Message(session_id=turn.session_id, role="model", content=content)
            db.add(message)
            await db.flush()
            turn.assistant_message_id = message.id
        turn.status = status
        turn.active_session_id = None
        await db.commit()


async def _build_sse_response(chat_request: ChatRequest, request: Request):
    request_id = str(chat_request.request_id or uuid4())
    user_text = chat_request.latest_user_message.content
    replay = None
    async with AsyncSessionLocal() as db:
        if not await db.get(ChatSession, chat_request.session_id):
            raise HTTPException(404, "Conversa não encontrada. Crie uma sessão primeiro.")
        previous = await db.get(ChatTurn, request_id)
        if previous:
            saved_user = await db.get(Message, previous.user_message_id)
            if (previous.session_id != chat_request.session_id or saved_user.content != user_text
                    or previous.model != chat_request.model):
                raise HTTPException(409, "request_id já usado em outra solicitação.")
            if previous.status != "complete":
                raise HTTPException(409, "Solicitação em andamento ou interrompida. Reenvie com um novo request_id.")
            replay = (await db.get(Message, previous.assistant_message_id)).content
        else:
            try:
                build_context([], user_text)  # Validate before persisting or reserving the session.
            except ValueError as exc:
                raise HTTPException(422, str(exc)) from exc
            message = Message(session_id=chat_request.session_id, role="user", content=user_text)
            db.add(message)
            await db.flush()
            db.add(ChatTurn(request_id=request_id, session_id=chat_request.session_id,
                            active_session_id=chat_request.session_id, user_message_id=message.id,
                            model=chat_request.model, status="pending"))
            try:
                await db.commit()
            except IntegrityError as exc:
                await db.rollback()
                raise HTTPException(409, "Já existe uma resposta em andamento nesta conversa.") from exc

    async def event_generator():
        if replay is not None:
            yield ChatStreamEvent(type="text_chunk", content=replay).to_sse()
            yield ChatStreamEvent(type="end").to_sse()
            yield _format_sse("[DONE]")
            return
        full_response = ""
        completed = False
        try:
            if await request.is_disconnected():
                return
            yield ": preparando contexto\n\n"
            # The pending ChatTurn now holds the session lock, including during compression.
            async with AsyncSessionLocal() as db:
                history = await _history(db, chat_request.session_id)
            try:
                context = await prepare_context(AsyncSessionLocal, chat_request.session_id,
                                                history, user_text, model=chat_request.model)
            except Exception:
                logger.warning("Memória indisponível; usando histórico recente.", exc_info=True)
                context = build_context(history, user_text)
            async for chunk in stream_chat_response(context, model=chat_request.model):
                if await request.is_disconnected():
                    return
                data = json.loads(chunk)
                if data.get("type") == "text_chunk":
                    full_response += data.get("content", "")
                elif data.get("type") == "error":
                    yield _format_sse(chunk)
                    break
                elif data.get("type") == "end":
                    if not full_response:
                        raise RuntimeError("O modelo retornou uma resposta vazia.")
                    await _finish_turn(request_id, "complete", full_response)
                    completed = True
                    yield _format_sse(chunk)
                    break
                yield _format_sse(chunk)
            else:
                raise RuntimeError("Resposta interrompida antes da conclusão.")
        except Exception:
            logger.exception("Erro no stream SSE")
            yield ChatStreamEvent(type="error", content="Não foi possível concluir a resposta. Tente novamente.").to_sse()
        finally:
            if not completed:
                with anyio.CancelScope(shield=True):
                    await _finish_turn(request_id, "interrupted")
        yield _format_sse("[DONE]")

    return StreamingResponse(event_generator(), media_type="text/event-stream", headers={
        "Cache-Control": "no-cache", "Connection": "keep-alive", "X-Accel-Buffering": "no",
    })


@router.get("/api/chat/stream", tags=["Chat"], responses=SSE_OPENAPI_RESPONSE)
async def stream_chat_get(
    request: Request,
    message: str = Query(..., min_length=1),
    session_id: int = Query(default=1, ge=1),
    model: Optional[str] = Query(default=None, min_length=1),
    request_id: Optional[UUID] = Query(default=None),
):
    try:
        payload = ChatRequest(message=message, session_id=session_id, model=model, request_id=request_id)
    except ValidationError as exc:
        raise HTTPException(422, detail=exc.errors(include_context=False)) from exc
    return await _build_sse_response(payload, request)


@router.post("/api/chat/stream", tags=["Chat"], responses=SSE_OPENAPI_RESPONSE)
async def stream_chat_post(request: Request, payload: ChatRequest):
    return await _build_sse_response(payload, request)
