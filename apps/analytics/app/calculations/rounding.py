"""Explicit Decimal rounding policies for FinCore calculations.

NO binary floating-point arithmetic is permitted for money.
- `ROUND_HALF_EVEN` (banker's rounding): default for interest accrual, statements,
  and ledger balancing to avoid cumulative upward bias.
- `ROUND_HALF_UP` (commercial rounding): used explicitly for customer-facing
  transaction fee schedules where half-cents round up.
"""

from decimal import ROUND_HALF_EVEN, ROUND_HALF_UP, Decimal, InvalidOperation

MONEY_QUANT = Decimal("0.01")
LEDGER_QUANT = Decimal("0.0001")


def parse_exact_decimal(value: object, field_name: str = "amount") -> Decimal:
    """Parse a Decimal, str, or int strictly rejecting binary float inputs."""
    if isinstance(value, bool):
        raise ValueError(f"{field_name} must not be a boolean.")
    if isinstance(value, float):
        raise ValueError(
            f"{field_name} must not be a binary float; pass Decimal or string."
        )
    try:
        dec = Decimal(value) if not isinstance(value, Decimal) else value
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise ValueError(f"{field_name} is not a valid decimal value.") from exc
    if not dec.is_finite():
        raise ValueError(f"{field_name} must be finite.")
    return dec


def round_money(
    value: Decimal,
    *,
    quant: Decimal = MONEY_QUANT,
    mode: str = ROUND_HALF_EVEN,
) -> Decimal:
    """Quantize a Decimal value using an explicit rounding policy."""
    if mode not in (ROUND_HALF_EVEN, ROUND_HALF_UP):
        raise ValueError(f"Unsupported rounding mode: {mode}")
    return value.quantize(quant, rounding=mode)

