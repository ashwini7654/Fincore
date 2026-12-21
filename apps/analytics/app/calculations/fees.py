"""Exact Decimal fee calculation using explicit rounding policy."""

from decimal import ROUND_HALF_EVEN, ROUND_HALF_UP

from app.calculations.models import FeeRequest, FeeResult
from app.calculations.rounding import MONEY_QUANT, round_money


def calculate_fee(req: FeeRequest) -> FeeResult:
    """Calculate transaction fee with optional floor/cap using Decimal only."""
    if req.max_fee is not None and req.max_fee < req.min_fee:
        raise ValueError("max_fee cannot be less than min_fee.")

    mode = ROUND_HALF_UP if req.rounding == "HALF_UP" else ROUND_HALF_EVEN
    gross = round_money(req.amount, quant=MONEY_QUANT, mode=mode)
    raw_fee = (gross * req.rate) + req.fixed_fee
    fee = round_money(raw_fee, quant=MONEY_QUANT, mode=mode)

    capped = False
    if fee < req.min_fee:
        fee = round_money(req.min_fee, quant=MONEY_QUANT, mode=mode)
        capped = True
    if req.max_fee is not None and fee > req.max_fee:
        fee = round_money(req.max_fee, quant=MONEY_QUANT, mode=mode)
        capped = True

    net = round_money(gross - fee, quant=MONEY_QUANT, mode=mode)
    if net < 0:
        raise ValueError("Calculated fee exceeds gross transaction amount.")

    return FeeResult(
        gross_amount=gross,
        fee_amount=fee,
        net_amount=net,
        currency=req.currency,
        rounding_used=req.rounding,
        capped=capped,
    )

