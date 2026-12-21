"""Correctness & performance benchmark for FastAPI risk scoring engine."""

import time
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from app.risk.engine import detect_patterns, evaluate_velocity
from app.risk.models import (
    PatternAnalysisRequest,
    SyntheticTransactionEvent,
    VelocityRequest,
)


def main() -> None:
    base = datetime(2026, 12, 21, 2, 0, 0, tzinfo=timezone.utc)
    events = [
        SyntheticTransactionEvent(
            tx_id=f"tx_{i}",
            wallet_id="wal_bench_01",
            amount=Decimal("600.00") if i % 4 == 0 else Decimal("110.00"),
            status="failed" if i % 3 == 0 else "completed",
            timestamp=base + timedelta(minutes=i),
        )
        for i in range(10)
    ]

    vel_sample = evaluate_velocity(
        VelocityRequest(wallet_id="wal_bench_01", window_minutes=10, max_tx_threshold=3, events=events)
    )
    pat_sample = detect_patterns(
        PatternAnalysisRequest(wallet_id="wal_bench_01", baseline_avg_amount=Decimal("150.00"), events=events)
    )
    print(f"Sample velocity: peak={vel_sample.peak_tx_count_in_window}, score={vel_sample.velocity_score}, severity={vel_sample.severity}")
    print(f"Sample patterns: score={pat_sample.risk_score}, flags={len(pat_sample.flags)}, notice_present={bool(pat_sample.decision_support_notice)}")

    iterations = 2_000
    t0 = time.perf_counter()
    for _ in range(iterations):
        evaluate_velocity(VelocityRequest(wallet_id="wal_bench_01", window_minutes=10, max_tx_threshold=3, events=events))
    vel_ms = (time.perf_counter() - t0) * 1000

    t1 = time.perf_counter()
    for _ in range(iterations):
        detect_patterns(PatternAnalysisRequest(wallet_id="wal_bench_01", baseline_avg_amount=Decimal("150.00"), events=events))
    pat_ms = (time.perf_counter() - t1) * 1000

    print(f"Benchmark ({iterations:,} velocity checks): {vel_ms:.2f} ms")
    print(f"Benchmark ({iterations:,} pattern checks) : {pat_ms:.2f} ms")


if __name__ == "__main__":
    main()

