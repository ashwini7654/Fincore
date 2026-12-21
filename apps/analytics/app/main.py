from datetime import datetime, timezone

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from app.config import settings


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    environment: str
    simulated_mode: bool
    timestamp: str


app = FastAPI(
    title="FinCore Analytics Service",
    version=settings.app_version,
    description=(
        "Financial calculations, risk analytics, and AI/retrieval service "
        "(synthetic data only)."
    ),
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health", response_model=HealthResponse, tags=["health"])
async def health_check() -> HealthResponse:
    """Return service liveness metadata."""
    return HealthResponse(
        status="ok",
        service=settings.app_name,
        version=settings.app_version,
        environment=settings.app_env,
        simulated_mode=settings.simulated_mode,
        timestamp=datetime.now(timezone.utc).isoformat(),
    )

