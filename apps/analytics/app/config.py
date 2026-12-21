from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings loaded from environment variables (safe local defaults)."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "fincore-analytics"
    app_version: str = "0.1.0"
    app_env: str = "local"
    simulated_mode: bool = True
    analytics_cors_origins: str = "http://localhost:3000,http://localhost:4000"

    @property
    def cors_origins(self) -> list[str]:
        return [
            origin.strip()
            for origin in self.analytics_cors_origins.split(",")
            if origin.strip()
        ]


settings = Settings()

