"""Correctness & performance benchmark for Decimal financial calculations.

Run:
    python scripts/benchmark_calculations.py
"""

import time
from decimal import Decimal

from app.calculations.fees import calculate_fee
from app.calculations.interest import calculate_interest
from app.calculations.models import FeeRequest, InterestRequest


def main() -> None:
    iterations = 10_000

    # 1. Correctness proof: Decimal vs binary float drift
    float_sum = 0.1 + 0.2
    decimal_sum = Decimal("0.1") + Decimal("0.2")
    print(f"Float 0.1 + 0.2  : {float_sum!r} (drift={float_sum != 0.3})")
    print(f"Decimal 0.1 + 0.2: {decimal_sum!r} (exact={decimal_sum == Decimal('0.3')})")

    # 2. Sample outputs
    fee_sample = calculate_fee(
        FeeRequest(
            amount=Decimal("100.00"),
            rate=Decimal("0.025"),
            fixed_fee=Decimal("0.30"),
            rounding="HALF_UP",
        )
    )
    interest_sample = calculate_interest(
        InterestRequest(
            principal=Decimal("10000.00"),
            annual_rate=Decimal("0.045"),
            days=30,
            compound_daily=True,
            rounding="HALF_EVEN",
        )
    )
    print(f"Sample fee     : {fee_sample.model_dump()}")
    print(f"Sample interest: {interest_sample.model_dump()}")

    # 3. Performance benchmark
    fee_req = FeeRequest(
        amount=Decimal("249.99"),
        rate=Decimal("0.029"),
        fixed_fee=Decimal("0.30"),
        rounding="HALF_UP",
    )
    t0 = time.perf_counter()
    for _ in range(iterations):
        calculate_fee(fee_req)
    fee_ms = (time.perf_counter() - t0) * 1000

    int_req = InterestRequest(
        principal=Decimal("15000.00"),
        annual_rate=Decimal("0.0425"),
        days=90,
        compound_daily=True,
        rounding="HALF_EVEN",
    )
    t1 = time.perf_counter()
    for _ in range(iterations):
        calculate_interest(int_req)
    int_ms = (time.perf_counter() - t1) * 1000

    print(f"Benchmark ({iterations:,} fee calcs)     : {fee_ms:.2f} ms")
    print(f"Benchmark ({iterations:,} interest calcs): {int_ms:.2f} ms")


if __name__ == "__main__":
    main()
