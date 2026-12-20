from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import Field, model_validator

BACKEND_DIR = Path(__file__).resolve().parent
DEFAULT_DATABASE_PATH = BACKEND_DIR / "artemis.db"


class Settings(BaseSettings):
    # Banco de dados SQLite (caminho explícito independente do CWD)
    DATABASE_PATH: str = str(DEFAULT_DATABASE_PATH)
    DATABASE_URL: str | None = None
    LEGACY_DATABASE_PATH: str | None = None

    # Motor de IA — Ollama (rodando no host Windows ou container)
    OLLAMA_BASE_URL: str = "http://localhost:11434"
    OLLAMA_MODEL: str = "qwen2.5:0.5b"
    OLLAMA_CONTEXT_TOKENS: int = Field(default=8192, ge=1024)
    OLLAMA_RESPONSE_TOKENS: int = Field(default=1024, ge=1)
    MEMORY_ENABLED: bool = True
    MEMORY_SUMMARY_TOKENS: int = Field(default=1024, ge=128)
    MEMORY_RETRIEVAL_TOKENS: int = Field(default=1024, ge=0)
    MEMORY_TRIGGER_RATIO: float = Field(default=0.75, gt=0, le=1)
    MEMORY_KEEP_TURNS: int = Field(default=4, ge=1)
    MEMORY_MAX_BATCHES: int = Field(default=2, ge=1, le=10)
    MEMORY_TIMEOUT_SECONDS: float = Field(default=30, gt=0, le=120)

    @model_validator(mode="after")
    def validate_context_budget(self):
        if self.OLLAMA_RESPONSE_TOKENS + 256 >= self.OLLAMA_CONTEXT_TOKENS:
            raise ValueError("Reserve espaço para o histórico além da resposta.")
        return self

    # URLs do frontend permitidas para CORS
    FRONTEND_URL: str = "http://localhost:5173"
    FRONTEND_URLS: str = "http://localhost:5173,http://localhost,https://matheusele.github.io"

    # Rate limit por IP (SlowAPI)
    RATE_LIMIT: str = "5/minute"

    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
    )

    @property
    def resolved_database_path(self) -> Path:
        raw_path = Path(self.DATABASE_PATH).expanduser()
        if not raw_path.is_absolute():
            raw_path = (BACKEND_DIR / raw_path).resolve()
        return raw_path

    @property
    def sqlalchemy_database_url(self) -> str:
        if self.DATABASE_URL and self.DATABASE_URL.strip():
            return self.DATABASE_URL.strip()
        return f"sqlite+aiosqlite:///{self.resolved_database_path.as_posix()}"

    @property
    def cors_origins(self) -> list[str]:
        origins = [item.strip() for item in self.FRONTEND_URLS.split(",") if item.strip()]
        primary = self.FRONTEND_URL.strip()
        if primary and primary not in origins:
            origins.insert(0, primary)
        return origins


settings = Settings()
