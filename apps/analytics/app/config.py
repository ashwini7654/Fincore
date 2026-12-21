from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings loaded from environment variables (safe local defaults)."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "fincore-analytics"
    app_version: str = "0.6.0"
    app_env: str = "local"
    simulated_mode: bool = True
    analytics_cors_origins: str = "http://localhost:3000,http://localhost:4000"

    # AI model & retrieval runtime limits
    ai_enabled: bool = True
    ai_provider: str = "mock"
    ai_timeout_seconds: float = 2.0
    ai_max_retries: int = 2
    ai_retry_base_delay_seconds: float = 0.02
    ai_max_concurrency: int = 8
    ai_rate_limit_per_minute: int = 30
    ai_fallback_enabled: bool = True

    @property
    def cors_origins(self) -> list[str]:
        return [
            origin.strip()
            for origin in self.analytics_cors_origins.split(",")
            if origin.strip()
        ]


settings = Settings()
