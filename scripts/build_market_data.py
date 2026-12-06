"""Build the weekly price file the web API reads (portfolio_optimizer/market_data.json).

The API never downloads prices: a GitHub Action runs this script once a week and commits the result.
Every catalogue product gets one weekly series in euros (Friday close, dividends reinvested). Funds
without enough history of their own are simulated from their reference index minus the fee
difference, the same rule the Streamlit app uses (see ``data.load_prices``).

    python scripts/build_market_data.py            # download fresh prices (needs Yahoo access)
    python scripts/build_market_data.py --offline  # rebuild from data/cache only
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import date
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from portfolio_optimizer import catalog, data  # noqa: E402

OUT = ROOT / "portfolio_optimizer" / "market_data.json"
START = "2008-01-01"


def _offline() -> None:
    """Serve everything from data/cache, whatever its age, and never call Yahoo."""
    fetch = data.fetch_history

    def cached(symbol: str, refresh: bool = False, max_age_days: int = 1):
        if not data._cache_file(symbol).exists():
            raise ValueError(f"{symbol} is not in the local cache")
        return fetch(symbol, refresh=False, max_age_days=36500)

    def resolve(identifier: str) -> str:
        identifier = identifier.strip()
        if not catalog.is_isin(identifier):
            return identifier.upper()
        mapping = json.loads((data.CACHE_DIR / "isin_map.json").read_text())
        if identifier not in mapping:
            raise ValueError(f"{identifier} is not in the local ISIN map")
        return mapping[identifier]

    data.fetch_history = cached
    data.resolve_symbol = resolve


def _sig(x: float) -> float:
    return float(f"{x:.6g}")


def build(offline: bool) -> dict:
    if offline:
        _offline()
    series: dict[str, pd.Series] = {}
    simulated: dict[str, dict] = {}
    skipped: dict[str, str] = {}
    for inst in catalog.CATALOG:
        if inst.rate is not None:
            continue
        try:
            pdata = data.load_prices([inst.symbol], base_currency="EUR", start=START)
        except Exception as exc:  # one bad product must not stop the weekly refresh
            skipped[inst.symbol] = str(exc)[:200]
            continue
        s = pdata.prices[inst.symbol].dropna()
        weekly = s.resample("W-FRI").last().dropna()
        if len(weekly) < 52:
            skipped[inst.symbol] = "less than a year of data"
            continue
        series[inst.symbol] = weekly
        if inst.symbol in pdata.synthetic:
            simulated[inst.symbol] = {"proxy": pdata.synthetic[inst.symbol], "own_since": None}
        elif inst.symbol in pdata.backfilled:
            own, _ = data.fetch_history(pdata.resolved[inst.symbol])
            simulated[inst.symbol] = {"proxy": pdata.backfilled[inst.symbol],
                                      "own_since": own.index[0].strftime("%Y-%m-%d")}
    frame = pd.DataFrame(series).sort_index()
    frame = frame[frame.index <= pd.Timestamp(date.today())]
    counts = frame.notna().sum(axis=1)
    while len(frame) and counts.iloc[-1] < 0.8 * counts.max():   # a week only some markets have closed yet
        frame, counts = frame.iloc[:-1], counts.iloc[:-1]
    dates = [d.strftime("%Y-%m-%d") for d in frame.index]
    out = {}
    for sym in frame.columns:
        col = frame[sym].ffill(limit=2)
        first = col.first_valid_index()
        vals = col.loc[first:]
        out[sym] = {"start": dates.index(first.strftime("%Y-%m-%d")),
                    "prices": [_sig(v) if pd.notna(v) else None for v in vals]}
    return {"updated": dates[-1], "frequency": "weekly", "currency": "EUR", "dates": dates,
            "series": out, "simulated": simulated, "skipped": skipped}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--offline", action="store_true")
    args = ap.parse_args()
    result = build(args.offline)
    if OUT.exists() and not args.offline:
        before = len(json.loads(OUT.read_text())["series"])
        if len(result["series"]) < 0.9 * before:   # Yahoo failed for many products: keep last week's file
            sys.exit(f"Only {len(result['series'])} series (had {before}); not overwriting.")
    OUT.write_text(json.dumps(result, separators=(",", ":")))
    print(f"{len(result['series'])} series up to {result['updated']}, {OUT.stat().st_size // 1024} KB")
    for sym, why in result["skipped"].items():
        print(f"skipped {sym}: {why}")


if __name__ == "__main__":
    main()
