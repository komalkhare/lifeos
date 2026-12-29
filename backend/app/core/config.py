from functools import lru_cache
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict

DEV_FALLBACK_SECRET = "dev-local-only-secret-change-in-production-64chars-min"


class Settings(BaseSettings):
    APP_NAME: str = "My Life OS"
    ENVIRONMENT: str = "development"
    TIMEZONE: str = "Asia/Kolkata"
    DATABASE_URL: str = "sqlite:///./life_os.db"

    SECRET_KEY: str = DEV_FALLBACK_SECRET
    ENABLE_AUTH: bool = False
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"
    AUTH_RATE_LIMIT_MAX_ATTEMPTS: int = 20
    AUTH_RATE_LIMIT_WINDOW_SECONDS: int = 60

    AI_PROVIDER: str = "rule_based"  # rule_based | ollama | openai_compatible
    OLLAMA_BASE_URL: str = "http://127.0.0.1:11434"
    OLLAMA_MODEL: str = "llama3.2"
    OPENAI_API_BASE: str = ""
    OPENAI_API_KEY: str = ""
    OPENAI_MODEL: str = "gpt-4o-mini"

    VAPID_PUBLIC_KEY: str = ""
    VAPID_PRIVATE_KEY: str = ""
    VAPID_SUBJECT: str = "mailto:admin@localhost"

    REMINDER_POLL_SECONDS: int = 20
    DISABLE_SCHEDULER: bool = False

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origins_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    def validate_production_safety(self) -> None:
        """Reject insecure default auth/secret configuration in production."""
        if self.ENVIRONMENT.strip().lower() != "production":
            return
        if not self.ENABLE_AUTH:
            raise RuntimeError("Production environment requires ENABLE_AUTH=true.")
        if self.SECRET_KEY == DEV_FALLBACK_SECRET or len(self.SECRET_KEY.strip()) < 32:
            raise RuntimeError("Production environment requires a unique 32+ character SECRET_KEY.")


@lru_cache
def get_settings() -> Settings:
    return Settings()
