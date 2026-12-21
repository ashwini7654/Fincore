"""FinCore FastAPI Risk Analytics & AI Model/Retrieval Service."""

import uuid
from datetime import datetime, timezone

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.ai_service.router import router as ai_router
from app.ai_service.runtime import AiRuntimeService
from app.config import settings
from app.risk.router import router as risk_router


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    environment: str
    simulated_mode: bool
    timestamp: str


class ReadinessResponse(BaseModel):
    status: str
    ai_enabled: bool
    ai_provider: str
    max_concurrency: int
    timestamp: str


def create_app(*, ai_runtime: AiRuntimeService | None = None) -> FastAPI:
    application = FastAPI(
        title="FinCore Analytics & AI Service",
        version=settings.app_version,
        description=(
            "Risk analytics (decision support only, not proof of fraud) and "
            "grounded AI model/retrieval service using synthetic data."
        ),
    )

    application.state.ai_runtime = ai_runtime or AiRuntimeService(
        timeout_seconds=settings.ai_timeout_seconds,
        max_retries=settings.ai_max_retries,
        retry_base_delay_seconds=settings.ai_retry_base_delay_seconds,
        max_concurrency=settings.ai_max_concurrency,
        rate_limit_per_minute=settings.ai_rate_limit_per_minute,
        fallback_enabled=settings.ai_fallback_enabled,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @application.middleware("http")
    async def attach_correlation_id(request: Request, call_next):
        incoming = request.headers.get("x-correlation-id", "").strip()
        corr_id = incoming if 4 <= len(incoming) <= 64 else str(uuid.uuid4())
        request.state.correlation_id = corr_id
        response = await call_next(request)
        response.headers["X-Correlation-Id"] = corr_id
        return response

    @application.exception_handler(RequestValidationError)
    async def validation_error_handler(request: Request, exc: RequestValidationError):
        safe_errors = [
            {
                "field": ".".join(str(p) for p in err.get("loc", [])),
                "message": str(err.get("msg", "Invalid value")),
            }
            for err in exc.errors()
        ]
        return JSONResponse(
            status_code=422,
            content={
                "error": {
                    "code": "VALIDATION_ERROR",
                    "message": "Request validation failed.",
                    "details": safe_errors,
                    "correlation_id": getattr(request.state, "correlation_id", ""),
                }
            },
        )

    @application.exception_handler(Exception)
    async def safe_unhandled_error_handler(request: Request, _exc: Exception):
        return JSONResponse(
            status_code=500,
            content={
                "error": {
                    "code": "INTERNAL_SERVER_ERROR",
                    "message": "An unexpected error occurred.",
                    "correlation_id": getattr(request.state, "correlation_id", ""),
                }
            },
        )

    @application.get("/health", response_model=HealthResponse, tags=["health"])
    async def health_check() -> HealthResponse:
        return HealthResponse(
            status="ok",
            service=settings.app_name,
            version=settings.app_version,
            environment=settings.app_env,
            simulated_mode=settings.simulated_mode,
            timestamp=datetime.now(timezone.utc).isoformat(),
        )

    @application.get("/ready", response_model=ReadinessResponse, tags=["health"])
    async def readiness_check() -> ReadinessResponse:
        rt: AiRuntimeService = application.state.ai_runtime
        return ReadinessResponse(
            status="ready",
            ai_enabled=settings.ai_enabled,
            ai_provider=rt.model_provider.name,
            max_concurrency=rt.max_concurrency,
            timestamp=datetime.now(timezone.utc).isoformat(),
        )

    @application.get("/metrics", tags=["observability"])
    async def metrics_snapshot() -> dict[str, int | float]:
        rt: AiRuntimeService = application.state.ai_runtime
        return rt.metrics.snapshot()

    application.include_router(risk_router)
    application.include_router(ai_router)
    return application


app = create_app()
