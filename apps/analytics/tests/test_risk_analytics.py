"""Pytest + HTTPX tests for FastAPI risk analytics endpoints."""

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import create_app


@pytest.mark.anyio
async def test_health_ready_and_correlation_id() -> None:
    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        h = await client.get("/health", headers={"X-Correlation-Id": "corr-health-001"})
        assert h.status_code == 200
        assert h.headers["x-correlation-id"] == "corr-health-001"
        assert h.json()["status"] == "ok"

        r = await client.get("/ready")
        assert r.status_code == 200
        assert r.json()["status"] == "ready"


@pytest.mark.anyio
async def test_velocity_and_pattern_detection_include_decision_support_notice() -> None:
    app = create_app()
    events = [
        {"tx_id": "t1", "wallet_id": "wal_1", "amount": "500.00", "status": "failed", "timestamp": "2026-12-21T02:00:00Z"},
        {"tx_id": "t2", "wallet_id": "wal_1", "amount": "500.00", "status": "failed", "timestamp": "2026-12-21T02:01:00Z"},
        {"tx_id": "t3", "wallet_id": "wal_1", "amount": "50.00", "status": "completed", "timestamp": "2026-12-21T02:02:00Z"},
        {"tx_id": "t4", "wallet_id": "wal_1", "amount": "50.00", "status": "completed", "timestamp": "2026-12-21T02:03:00Z"},
    ]

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        vel = await client.post(
            "/api/v1/risk/velocity",
            json={"wallet_id": "wal_1", "window_minutes": 10, "max_tx_threshold": 3, "events": events},
        )
        assert vel.status_code == 200
        data = vel.json()
        assert data["peak_tx_count_in_window"] == 4
        assert data["threshold_exceeded"] is True
        assert "not proof of fraud" in data["decision_support_notice"].lower()

        pat = await client.post(
            "/api/v1/risk/patterns",
            json={"wallet_id": "wal_1", "baseline_avg_amount": "100.00", "events": events},
        )
        assert pat.status_code == 200
        pdata = pat.json()
        rule_names = {f["rule_name"] for f in pdata["flags"]}
        assert "AMOUNT_SPIKE_VS_BASELINE" in rule_names
        assert "REPEATED_FAILED_ATTEMPTS" in rule_names
        assert "OFF_HOURS_ACTIVITY_BURST" in rule_names
        assert "not proof of fraud" in pdata["decision_support_notice"].lower()


@pytest.mark.anyio
async def test_risk_rejects_float_money_and_enforces_ops_role_boundary() -> None:
    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        bad = await client.post(
            "/api/v1/risk/velocity",
            json={
                "wallet_id": "wal_1",
                "events": [
                    {"tx_id": "t1", "wallet_id": "wal_1", "amount": 12.34, "timestamp": "2026-12-21T02:00:00Z"}
                ],
            },
        )
        assert bad.status_code == 422
        assert bad.json()["error"]["code"] == "VALIDATION_ERROR"

        # Customer blocked from ops flags & report
        assert (await client.get("/api/v1/risk/flags", headers={"X-User-Role": "customer"})).status_code == 403
        assert (await client.get("/api/v1/risk/report", headers={"X-User-Role": "customer"})).status_code == 403

        # Ops analyst allowed
        report = await client.get("/api/v1/risk/report", headers={"X-User-Role": "ops_analyst"})
        assert report.status_code == 200
        assert "not proof of fraud" in report.json()["decision_support_notice"].lower()

