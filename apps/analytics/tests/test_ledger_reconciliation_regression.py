"""Deterministic Decimal ledger & penny-split rounding regression tests."""

from decimal import ROUND_HALF_EVEN, ROUND_HALF_UP, Decimal


def test_thousand_penny_split_preserves_exact_total() -> None:
    amount = Decimal("1000.00")
    share_count = 3
    per_share = (amount / Decimal(share_count)).quantize(Decimal("0.01"), rounding=ROUND_HALF_EVEN)
    remainder = amount - (per_share * Decimal(share_count))
    shares = [per_share, per_share, per_share + remainder]

    assert sum(shares, Decimal("0.00")) == amount
    assert shares == [Decimal("333.33"), Decimal("333.33"), Decimal("333.34")]


def test_bankers_vs_commercial_rounding_across_half_cents() -> None:
    half_cents = [Decimal("0.005"), Decimal("0.015"), Decimal("0.025"), Decimal("0.035")]
    half_up_sum = sum((v.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP) for v in half_cents), Decimal("0.00"))
    half_even_sum = sum((v.quantize(Decimal("0.01"), rounding=ROUND_HALF_EVEN) for v in half_cents), Decimal("0.00"))

    # HALF_UP always rounds up -> 0.01 + 0.02 + 0.03 + 0.04 = 0.10
    # HALF_EVEN eliminates upward bias -> 0.00 + 0.02 + 0.02 + 0.04 = 0.08 (exact sum of inputs!)
    assert half_up_sum == Decimal("0.10")
    assert half_even_sum == Decimal("0.08")
    assert half_even_sum == sum(half_cents, Decimal("0.00"))


def test_end_to_end_decimal_wallet_reconciliation_zero_drift() -> None:
    opening = Decimal("1500.00")
    credits = [Decimal("0.10") for _ in range(300)]  # +30.00
    debits = [Decimal("0.15") for _ in range(200)]   # -30.00
    fees = [Decimal("0.01") for _ in range(50)]      # -0.50

    closing = opening + sum(credits, Decimal("0.00")) - sum(debits, Decimal("0.00")) - sum(fees, Decimal("0.00"))
    assert closing == Decimal("1499.50")

