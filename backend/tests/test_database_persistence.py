import asyncio
import os
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from config import BACKEND_DIR, DEFAULT_DATABASE_PATH, Settings
from controllers import chat_controller
from database import Base, configure_sqlite_engine, ensure_database_parent
import main
from test_chat_memory import install_model, send


def test_settings_resolves_explicit_database_path_independently_of_cwd(monkeypatch, tmp_path):
    other_cwd = tmp_path / "other_cwd"
    other_cwd.mkdir()
    monkeypatch.chdir(other_cwd)

    default_cfg = Settings(_env_file=None)
    assert default_cfg.resolved_database_path == DEFAULT_DATABASE_PATH
    assert default_cfg.resolved_database_path.parent == BACKEND_DIR
    assert default_cfg.sqlalchemy_database_url == f"sqlite+aiosqlite:///{DEFAULT_DATABASE_PATH.as_posix()}"

    docker_cfg = Settings(_env_file=None, DATABASE_PATH="/app/data/artemis.db")
    assert docker_cfg.resolved_database_path.as_posix().endswith("/app/data/artemis.db")
    assert docker_cfg.sqlalchemy_database_url.endswith("/app/data/artemis.db")


def test_sqlite_persists_across_engine_recreation_and_enables_wal(monkeypatch, tmp_path):
    nested_db = tmp_path / "data" / "nested" / "artemis.db"
    db_url = f"sqlite+aiosqlite:///{nested_db.as_posix()}"
    ensure_database_parent(db_url)
    assert nested_db.parent.is_dir()

    def build_runtime():
        eng = create_async_engine(db_url, connect_args={"check_same_thread": False})
        configure_sqlite_engine(eng)
        factory = async_sessionmaker(bind=eng, class_=AsyncSession, expire_on_commit=False)
        return eng, factory

    # First backend lifecycle: create session and persist two turns
    engine_1, factory_1 = build_runtime()
    monkeypatch.setattr(main, "engine", engine_1)
    monkeypatch.setattr(chat_controller, "AsyncSessionLocal", factory_1)

    with TestClient(main.app) as client_1:
        install_model(monkeypatch)
        created = client_1.post("/api/sessions")
        assert created.status_code == 201
        session_id = created.json()["id"]

        assert send(client_1, "Meu nome é Matheus", session=session_id).status_code == 200
        assert send(client_1, "Qual o meu nome?", session=session_id).status_code == 200

    async def check_wal_and_dispose(eng):
        async with eng.connect() as conn:
            mode = await conn.scalar(text("PRAGMA journal_mode;"))
            assert str(mode).lower() == "wal"
        await eng.dispose()

    asyncio.run(check_wal_and_dispose(engine_1))
    assert nested_db.exists()

    # Second backend lifecycle (simulating container/process restart on same volume)
    engine_2, factory_2 = build_runtime()
    monkeypatch.setattr(main, "engine", engine_2)
    monkeypatch.setattr(chat_controller, "AsyncSessionLocal", factory_2)

    with TestClient(main.app) as client_2:
        sessions = client_2.get("/api/sessions")
        assert sessions.status_code == 200
        listed = sessions.json()
        assert any(s["id"] == session_id and s["title"] == "Meu nome é Matheus" for s in listed)

        messages = client_2.get(f"/api/sessions/{session_id}/messages")
        assert messages.status_code == 200
        history = messages.json()
        assert [(m["role"], m["content"], m["status"]) for m in history] == [
            ("user", "Meu nome é Matheus", "complete"),
            ("model", "Entendido.", "complete"),
            ("user", "Qual o meu nome?", "complete"),
            ("model", "Entendido.", "complete"),
        ]

    asyncio.run(engine_2.dispose())


def test_docker_configuration_uses_explicit_persistent_artemis_db_volume():
    repo_root = BACKEND_DIR.parent
    compose_text = (repo_root / "docker-compose.yml").read_text(encoding="utf-8")
    dockerfile_text = (BACKEND_DIR / "Dockerfile").read_text(encoding="utf-8")
    env_docker_text = (BACKEND_DIR / ".env.docker").read_text(encoding="utf-8")
    dockerignore_text = (BACKEND_DIR / ".dockerignore").read_text(encoding="utf-8")

    # Must not bind-mount a single SQLite file directly (breaks on missing file & misses WAL/SHM)
    assert "./backend/artemis.db:/app/artemis.db" not in compose_text
    assert "artemis_db_data:/app/data" in compose_text
    assert "DATABASE_PATH: /app/data/artemis.db" in compose_text
    assert "DATABASE_PATH=/app/data/artemis.db" in dockerfile_text
    assert "DATABASE_PATH=/app/data/artemis.db" in env_docker_text
    assert "artemis.db" in dockerignore_text
    assert "LEGACY_DATABASE_PATH: /legacy-backend/artemis.db" in compose_text
