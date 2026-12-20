from contextlib import asynccontextmanager
import logging
from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
from config import settings
from database import engine, Base, ensure_database_parent
from sqlalchemy import text, update
from models.session_model import ChatTurn
from models.memory_service import initialize_search

# Setup Logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Setup Rate Limiter (parametrizável via RATE_LIMIT no .env)
limiter = Limiter(key_func=get_remote_address, headers_enabled=True)


async def startup_event():
    ensure_database_parent(str(engine.url))
    # Cria o banco de dados e as tabelas
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        # Preserve conversations written before explicit sessions were implemented.
        await conn.execute(text("""
            INSERT INTO chat_sessions (id, created_at)
            SELECT session_id, MIN(created_at) FROM messages
            WHERE session_id NOT IN (SELECT id FROM chat_sessions)
            GROUP BY session_id
        """))
        # Local deployment uses a single backend process. Recover after a crash.
        await conn.execute(update(ChatTurn).where(ChatTurn.status == "pending")
                           .values(status="interrupted", active_session_id=None))
        try:
            async with conn.begin_nested():
                await initialize_search(conn)
        except Exception:
            logger.warning("SQLite FTS5 indisponível; o chat seguirá sem busca histórica.", exc_info=True)
    logger.info("Banco de dados SQLite inicializado com sucesso em %s.", engine.url.database)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    await startup_event()
    yield


app = FastAPI(title="Artemis 2.0 API", lifespan=lifespan)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

# CORS Setup (configurável via FRONTEND_URLS / FRONTEND_URL)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/health")
@limiter.limit(lambda: settings.RATE_LIMIT)
async def health_check(request: Request, response: Response):
    return {"status": "ok", "message": "Artemis Backend Online"}

from controllers import chat_controller

# Incluir controllers
app.include_router(chat_controller.router)
