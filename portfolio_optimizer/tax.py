"""Spanish savings income tax (IRPF, base del ahorro). Dependency-free so the web API stays light."""

from __future__ import annotations

SAVINGS_BRACKETS_ES = ((6_000, 0.19), (50_000, 0.21), (200_000, 0.23), (300_000, 0.27), (float("inf"), 0.30))


def spanish_savings_tax(gain: float) -> float:
    """Progressive tax on a net capital gain under the Spanish savings base."""
    if gain <= 0:
        return 0.0
    tax, lower = 0.0, 0.0
    for upper, rate in SAVINGS_BRACKETS_ES:
        if gain <= lower:
            break
        tax += (min(gain, upper) - lower) * rate
        lower = upper
    return tax
