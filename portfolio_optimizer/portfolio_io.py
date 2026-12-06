"""Import and export portfolios as CSV or Excel, whatever bank or broker they come from.

The parsing itself lives in ``tabular`` (no pandas); this module adds the DataFrame and Excel helpers.
"""

from __future__ import annotations

import io

import pandas as pd

from .catalog import Instrument, is_isin
from .myportfolio import cash_instrument
from .tabular import (  # noqa: F401  (re-exported)
    ACCOUNT_WORDS,
    COLUMN_ALIASES,
    TEMPLATE,
    _match_columns,
    _norm,
    parse_rows,
    read_rows,
    to_number,
)


def read_table(content: bytes, filename: str = "") -> pd.DataFrame:
    """CSV (comma, semicolon or tab) or Excel into a raw DataFrame."""
    return pd.DataFrame(read_rows(content, filename))


def parse_portfolio(content: bytes, filename: str = "", total_if_weights: float = 10_000.0) -> pd.DataFrame:
    """Normalised positions as a DataFrame: identifier, name, kind, value, cost, rate."""
    return pd.DataFrame(parse_rows(content, filename, total_if_weights))


def account_instrument(name: str, rate: float, kind: str = "Account") -> Instrument:
    """A remunerated account or deposit paying ``rate`` (TAE)."""
    return cash_instrument(name, rate, kind)


def export_portfolio(holdings: dict[str, tuple[float, float]], instruments: dict[str, Instrument]) -> pd.DataFrame:
    """Positions with their classification, ready to save as CSV / Excel and import again."""
    total = sum(v for v, _ in holdings.values()) or 1.0
    rows = []
    for label, (value, cost) in holdings.items():
        inst = instruments.get(label)
        if inst is None:
            continue
        rows.append({
            "ISIN o ticker": inst.isin if is_isin(inst.isin) else inst.symbol,
            "Nombre": inst.name, "Tipo": inst.kind, "Gestión": inst.management, "Clase": inst.asset_class,
            "Región": inst.region, "TER %": round(inst.ter * 100, 3),
            "TAE %": round(inst.rate * 100, 3) if inst.rate is not None else None,
            "Valor": round(value, 2), "Coste": round(cost, 2), "Peso %": round(100 * value / total, 2),
        })
    return pd.DataFrame(rows)


def to_excel_bytes(frames: dict[str, pd.DataFrame]) -> bytes:
    buf = io.BytesIO()
    with pd.ExcelWriter(buf, engine="openpyxl") as writer:
        for sheet, df in frames.items():
            df.to_excel(writer, sheet_name=sheet[:31], index=False)
    return buf.getvalue()
