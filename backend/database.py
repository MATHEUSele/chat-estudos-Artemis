from pathlib import Path
import os
import sqlite3
import tempfile
from sqlalchemy import event
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from sqlalchemy.orm import declarative_base
from config import settings


def ensure_database_parent(db_url: str) -> None:
    if not db_url.startswith("sqlite") or ":memory:" in db_url:
        return
    parsed = make_url(db_url)
    if parsed.database:
        Path(parsed.database).expanduser().resolve().parent.mkdir(parents=True, exist_ok=True)


def acquire_migration_lock(lock_path: Path) -> int:
    for _ in range(2):
        try:
            fd = os.open(lock_path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            os.write(fd, str(os.getpid()).encode("ascii"))
            return fd
        except FileExistsError as exc:
            try:
                owner_pid = int(lock_path.read_text(encoding="ascii").strip())
            except (OSError, ValueError) as read_error:
                raise RuntimeError(f"Lock de migração inválido: {lock_path}") from read_error
            try:
                os.kill(owner_pid, 0)
            except OSError:
                lock_path.unlink(missing_ok=True)
                continue
            raise RuntimeError(f"Outra migração do ArtemisDB já está em andamento: {lock_path}") from exc
    raise RuntimeError(f"Não foi possível adquirir o lock de migração: {lock_path}")


def acquire_sqlite_migration_lock(lock_path: Path) -> sqlite3.Connection:
    """Acquire a process-safe SQLite lock released automatically on process exit."""
    lock_db = sqlite3.connect(lock_path, timeout=0.1)
    try:
        lock_db.execute("BEGIN EXCLUSIVE")
        return lock_db
    except sqlite3.OperationalError as exc:
        lock_db.close()
        raise RuntimeError(f"Outra migraÃ§Ã£o do ArtemisDB jÃ¡ estÃ¡ em andamento: {lock_path}") from exc


def migrate_legacy_database(target_path: Path, legacy_path: str | None) -> None:
    if not legacy_path:
        return
    source = Path(legacy_path).expanduser()
    if not source.is_absolute():
        source = (Path(__file__).resolve().parent / source).resolve()
    target = target_path.expanduser().resolve()
    if source.resolve() == target or not source.is_file():
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    lock_path = target.with_name(target.name + ".migration.lock")
    migration_lock_db = acquire_sqlite_migration_lock(lock_path)

    try:
        if target.exists():
            existing_db = sqlite3.connect(target)
            try:
                has_schema = existing_db.execute(
                    "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name IN ('messages', 'chat_sessions')"
                ).fetchone()[0] == 2
            except sqlite3.DatabaseError:
                has_schema = False
            finally:
                existing_db.close()
            if has_schema:
                return
            raise RuntimeError(
                f"O banco de destino já existe, mas não possui um esquema ArtemisDB válido: {target}"
            )

        with tempfile.TemporaryDirectory(dir=target.parent) as temp_dir:
            temp_dir_path = Path(temp_dir)
            temporary_target = temp_dir_path / target.name
            source_lock_db = sqlite3.connect(source, timeout=5)
            source_db = sqlite3.connect(source, timeout=5)
            target_db = sqlite3.connect(temporary_target)
            try:
                # Hold a writer lock while SQLite snapshots the legacy database,
                # preventing a concurrent process from changing db/WAL state.
                source_lock_db.execute("BEGIN IMMEDIATE")
                source_db.backup(target_db)
            finally:
                source_lock_db.rollback()
                source_lock_db.close()
                target_db.close()
                source_db.close()
            temporary_target.replace(target)
    finally:
        migration_lock_db.rollback()
        migration_lock_db.close()


def configure_sqlite_engine(target_engine) -> None:
    @event.listens_for(target_engine.sync_engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        try:
            cursor.execute("PRAGMA journal_mode=WAL;")
            cursor.execute("PRAGMA synchronous=NORMAL;")
            cursor.execute("PRAGMA foreign_keys=ON;")
            cursor.execute("PRAGMA busy_timeout=5000;")
        finally:
            cursor.close()


SQLALCHEMY_DATABASE_URL = settings.sqlalchemy_database_url
if SQLALCHEMY_DATABASE_URL.startswith("sqlite") and settings.LEGACY_DATABASE_PATH:
    database_path = Path(make_url(SQLALCHEMY_DATABASE_URL).database).expanduser()
    migrate_legacy_database(database_path, settings.LEGACY_DATABASE_PATH)
ensure_database_parent(SQLALCHEMY_DATABASE_URL)

engine = create_async_engine(
    SQLALCHEMY_DATABASE_URL,
    connect_args={"check_same_thread": False},
    echo=False,
)

if SQLALCHEMY_DATABASE_URL.startswith("sqlite"):
    configure_sqlite_engine(engine)

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
)

Base = declarative_base()


async def get_db():
    async with AsyncSessionLocal() as session:
        yield session
