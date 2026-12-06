"""Optimiser and backtest for the web API.

Light on purpose: numpy only, no pandas or SciPy, so the serverless function starts fast. Prices come
from ``market_data.json`` (weekly closes in euros, refreshed by ``scripts/build_market_data.py``); the
API never downloads anything.

Estimates
---------
* Expected returns are the long-term capital market assumptions (``assumptions.expected_return``),
  never past returns: a fund that did well in the last ten years is not expected to keep doing so.
* Risk (covariance) comes from weekly history with Ledoit-Wolf shrinkage, annualised.

Optimisers work on the capped simplex ``{w : lo <= w_i <= hi, sum(w) = 1}`` with a primal active-set
QP solver. The problems are convex and tiny (a few to twenty products), so this matches SciPy in
about a millisecond per solve.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import numpy as np

from .assumptions import DEFAULT_CMA, expected_return, median_growth
from .catalog import Instrument, parse_proxy
from .labels import label
from .myportfolio import Position, primary_class, resolve

DATA_PATH = Path(__file__).with_name("market_data.json")
PPY = 52                                   # weekly data
MIN_WEEKS_OPTIMISE = 3 * PPY               # three years of common history to estimate risk
MIN_WEEKS_BACKTEST = PPY
RISK_FREE = DEFAULT_CMA["Money market"]
MIN_VOL = 0.002

STRATEGIES = ("min_variance", "max_sharpe", "max_diversification", "risk_parity", "inverse_volatility",
              "equal_weight")
WALK_FORWARD = ("min_variance", "max_diversification", "risk_parity", "inverse_volatility", "equal_weight")
REBALANCE = ("monthly", "quarterly", "annual", "never")

NAMES = {
    "current": ("Tu reparto", "Your mix"),
    "min_variance": ("Menos riesgo", "Lowest risk"),
    "max_sharpe": ("Mejor rentabilidad por riesgo", "Best return per unit of risk"),
    "max_diversification": ("Más diversificada", "Most diversified"),
    "risk_parity": ("Riesgo repartido", "Equal risk"),
    "inverse_volatility": ("Más peso a lo estable", "Weighted by stability"),
    "equal_weight": ("Mismo peso a todo", "Equal weights"),
}
EXPLAIN = {
    "min_variance": ("La combinación de estos productos que menos ha oscilado.",
                     "The mix of these products that has swung the least."),
    "max_sharpe": ("La que más rentabilidad espera por cada punto de riesgo que asumes.",
                   "The mix with the highest expected return for each unit of risk."),
    "max_diversification": ("Busca productos que no se muevan a la vez, para que unos compensen a otros.",
                            "Looks for products that do not move together, so they offset each other."),
    "risk_parity": ("Cada producto aporta el mismo riesgo: lo más volátil pesa menos.",
                    "Each product adds the same risk: the more volatile, the smaller its weight."),
    "inverse_volatility": ("Pesos inversos a la volatilidad de cada producto. Sencilla y robusta.",
                           "Weights inverse to each product's volatility. Simple and robust."),
    "equal_weight": ("El mismo dinero en cada producto. Sirve de referencia.",
                     "The same money in every product. A useful yardstick."),
}


def _t(lang: str, pair: tuple[str, str]) -> str:
    return pair[0] if lang == "es" else pair[1]


# --------------------------------------------------------------------------- data


@dataclass
class Market:
    dates: np.ndarray                      # datetime64[D], weekly (Fridays)
    series: dict[str, np.ndarray]          # symbol -> prices aligned to ``dates`` (nan before it starts)
    simulated: dict[str, dict]
    updated: str


@lru_cache(maxsize=1)
def market(path: str | None = None) -> Market:
    raw = json.loads(Path(path or DATA_PATH).read_text())
    dates = np.array(raw["dates"], dtype="datetime64[D]")
    series = {}
    for sym, s in raw["series"].items():
        arr = np.full(len(dates), np.nan)
        vals = np.array([np.nan if v is None else v for v in s["prices"]], dtype=float)
        arr[s["start"]: s["start"] + len(vals)] = vals
        series[sym] = arr
    return Market(dates, series, raw.get("simulated", {}), raw["updated"])


def _returns(prices: np.ndarray) -> np.ndarray:
    r = prices[1:] / prices[:-1] - 1.0
    return np.where(np.isfinite(r), r, np.nan)


def account_returns(m: Market, rate: float, window: int = 13) -> np.ndarray:
    """Weekly returns of an account paying ``rate`` today, moving with euro cash rates in the past.

    Same rule as ``data.account_series``: trailing €STR (the XEON ETF) plus a constant spread so that
    today's rate equals ``rate``, never below zero.
    """
    x = m.series["XEON.DE"]
    trailing = np.full(len(x), np.nan)
    trailing[window:] = (x[window:] / x[:-window]) ** (PPY / window) - 1
    first = np.flatnonzero(np.isfinite(trailing))
    trailing[: first[0]] = trailing[first[0]]
    current = float(x[-1] / x[-1 - PPY] - 1)
    annual = np.clip(trailing + (rate - current), 0.0, None)
    return (annual / PPY)[1:]


def asset_returns(m: Market, inst: Instrument) -> tuple[np.ndarray, dict]:
    """Weekly returns (length len(dates) - 1, nan before data) and where they come from."""
    if inst.rate is not None:
        return account_returns(m, inst.rate), {"source": "account"}
    if inst.symbol in m.series:
        sim = m.simulated.get(inst.symbol)
        if sim is None:
            return _returns(m.series[inst.symbol]), {"source": "real"}
        return _returns(m.series[inst.symbol]), {"source": "proxy", "proxy": sim["proxy"],
                                                 "own_since": sim.get("own_since")}
    if not inst.proxy:
        raise KeyError(inst.symbol)
    weights = parse_proxy(inst.proxy)
    missing = [s for s in weights if s not in m.series]
    if missing:
        raise KeyError(",".join(missing))
    rets = sum(w * _returns(m.series[s]) for s, w in weights.items())
    from .catalog import describe

    proxy_ter = sum(w * describe(s).ter for s, w in weights.items())
    return rets - (inst.ter - proxy_ter) / PPY, {"source": "proxy", "proxy": inst.proxy, "own_since": None}


# --------------------------------------------------------------------------- estimation


def ledoit_wolf(x: np.ndarray) -> np.ndarray:
    """Ledoit-Wolf (2004) shrinkage towards constant correlation; same maths as ``estimators``."""
    t, n = x.shape
    xc = x - x.mean(axis=0)
    s = xc.T @ xc / t
    var = np.diag(s)
    std = np.sqrt(np.maximum(var, 1e-18))
    if n == 1:
        return s
    corr = s / np.outer(std, std)
    r_bar = (corr.sum() - n) / (n * (n - 1))
    f = r_bar * np.outer(std, std)
    np.fill_diagonal(f, var)
    y = xc ** 2
    pi_mat = y.T @ y / t - s ** 2
    theta = (xc ** 3).T @ xc / t - var[:, None] * s
    np.fill_diagonal(theta, 0.0)
    rho = np.trace(pi_mat) + r_bar * ((std[None, :] / std[:, None]) * theta).sum()
    gamma = np.linalg.norm(s - f, "fro") ** 2
    delta = float(np.clip((pi_mat.sum() - rho) / gamma / t, 0.0, 1.0)) if gamma > 0 else 0.0
    return delta * f + (1 - delta) * s


def covariance(weekly: np.ndarray) -> np.ndarray:
    """Annualised shrunk covariance with a volatility floor (accounts are almost riskless)."""
    cov = ledoit_wolf(weekly) * PPY
    sd = np.sqrt(np.clip(np.diag(cov), 0.0, None))
    new = np.maximum(sd, MIN_VOL)
    scale = np.where(sd > 0, new / np.where(sd > 0, sd, 1.0), 1.0)
    cov = cov * np.outer(scale, scale)
    zero = sd == 0
    cov[zero, :] = 0.0
    cov[:, zero] = 0.0
    cov[zero, zero] = MIN_VOL ** 2
    return (cov + cov.T) / 2


# --------------------------------------------------------------------------- optimisers


def project(v: np.ndarray, lo: np.ndarray, hi: np.ndarray) -> np.ndarray:
    """Euclidean projection onto {lo <= w <= hi, sum(w) = 1} by bisection on the shift."""
    a, b = float(np.min(v - hi)) - 1.0, float(np.max(v - lo)) + 1.0
    for _ in range(100):
        tau = (a + b) / 2
        if np.clip(v - tau, lo, hi).sum() > 1.0:
            a = tau
        else:
            b = tau
    return np.clip(v - (a + b) / 2, lo, hi)


def _qp(cov: np.ndarray, lin: np.ndarray, lo: np.ndarray, hi: np.ndarray) -> np.ndarray:
    """min 0.5 w'Σw - lin'w subject to sum(w) = 1 and lo <= w <= hi, by a primal active-set method.

    Exact (up to round-off) and fast for the handful of products a person holds, even when one is
    almost riskless and the problem is badly conditioned.
    """
    n = len(lin)
    w = project(np.full(n, 1.0 / n), lo, hi)
    side = np.where(w <= lo + 1e-12, -1, np.where(w >= hi - 1e-12, 1, 0))   # -1 at lower, +1 at upper
    for _ in range(50 * n + 50):
        free = side == 0
        g = cov @ w - lin
        if free.any():
            f = np.flatnonzero(free)
            k = len(f)
            kkt = np.zeros((k + 1, k + 1))
            kkt[:k, :k] = cov[np.ix_(f, f)]
            kkt[:k, k] = kkt[k, :k] = 1.0
            fixed = np.flatnonzero(~free)
            rhs = np.concatenate([lin[f] - cov[np.ix_(f, fixed)] @ w[fixed], [1.0 - w[fixed].sum()]])
            sol = np.linalg.lstsq(kkt, rhs, rcond=None)[0]
            d = np.zeros(n)
            d[f] = sol[:k] - w[f]
            nu = sol[k]
        else:
            d = np.zeros(n)
            low = [-g[i] for i in range(n) if side[i] == -1]
            up = [-g[i] for i in range(n) if side[i] == 1]
            a, b = (max(low) if low else -np.inf), (min(up) if up else np.inf)
            nu = (a + b) / 2 if np.isfinite(a) and np.isfinite(b) else (a if np.isfinite(a) else b)
        if np.abs(d).max() <= 1e-13:
            mult = np.where(side == -1, g + nu, np.where(side == 1, -(g + nu), np.inf))
            j = int(np.argmin(mult))
            if mult[j] >= -1e-12:
                return w
            side[j] = 0
            continue
        alpha, block = 1.0, -1
        for i in np.flatnonzero(free):
            if d[i] < -1e-15 and (lo[i] - w[i]) / d[i] < alpha:
                alpha, block = (lo[i] - w[i]) / d[i], i
            elif d[i] > 1e-15 and (hi[i] - w[i]) / d[i] < alpha:
                alpha, block = (hi[i] - w[i]) / d[i], i
        w = w + max(alpha, 0.0) * d
        if block >= 0:
            side[block] = -1 if d[block] < 0 else 1
            w[block] = lo[block] if d[block] < 0 else hi[block]
    return w


def _clean(w: np.ndarray, lo: np.ndarray, hi: np.ndarray) -> np.ndarray:
    w = np.where(w < 1e-5, 0.0, w)
    return project(w, lo, hi) if w.sum() > 0 else w


def min_variance(cov: np.ndarray, lo: np.ndarray, hi: np.ndarray) -> np.ndarray:
    return _clean(_qp(cov, np.zeros(len(cov)), lo, hi), lo, hi)


def max_ratio(mu: np.ndarray, cov: np.ndarray, lo: np.ndarray, hi: np.ndarray, rf: float) -> np.ndarray:
    """Highest (w'mu - rf) / sqrt(w'Σw): search the frontier w(λ) = argmax w'mu - λ/2 w'Σw over λ."""
    def ratio(w):
        return (w @ mu - rf) / math.sqrt(max(w @ cov @ w, 1e-18))

    def at(log_lam):
        return _qp(cov * math.exp(log_lam), mu, lo, hi)

    grid = np.linspace(-4, 9, 27)
    cands = [at(g) for g in grid]
    scores = [ratio(w) for w in cands]
    i = int(np.argmax(scores))
    a, b = grid[max(i - 1, 0)], grid[min(i + 1, len(grid) - 1)]
    g = (math.sqrt(5) - 1) / 2
    c, d = b - g * (b - a), a + g * (b - a)
    wc, wd = at(c), at(d)
    for _ in range(30):
        if ratio(wc) > ratio(wd):
            b, d, wd = d, c, wc
            c = b - g * (b - a)
            wc = at(c)
        else:
            a, c, wc = c, d, wd
            d = a + g * (b - a)
            wd = at(d)
    best = max([cands[i], wc, wd], key=ratio)
    return _clean(best, lo, hi)


def risk_parity(cov: np.ndarray, budgets: np.ndarray | None = None) -> np.ndarray:
    """Equal risk contributions (long-only): Newton's method on Spinu's convex form

    min 0.5 y'Σy - b'log(y), y > 0, then w = y / sum(y).
    """
    n = len(cov)
    b = np.full(n, 1.0 / n) if budgets is None else budgets / budgets.sum()
    y = 1.0 / np.sqrt(np.diag(cov))
    y *= math.sqrt(1.0 / (y @ cov @ y))

    def f(z):
        return 0.5 * z @ cov @ z - b @ np.log(z)

    for _ in range(100):
        grad = cov @ y - b / y
        if np.abs(grad * y).max() < 1e-12:
            break
        step = np.linalg.solve(cov + np.diag(b / y ** 2), grad)
        t = 1.0
        while np.any(y - t * step <= 0) or f(y - t * step) > f(y) - 1e-4 * t * grad @ step:
            t /= 2
            if t < 1e-12:
                break
        y = y - t * step
    return y / y.sum()


def solve(strategy: str, mu: np.ndarray, cov: np.ndarray, lo: np.ndarray, hi: np.ndarray,
          rf: float = RISK_FREE) -> np.ndarray:
    n = len(mu)
    if strategy == "min_variance":
        return min_variance(cov, lo, hi)
    if strategy == "max_sharpe":
        return max_ratio(mu, cov, lo, hi, rf)
    if strategy == "max_diversification":
        return max_ratio(np.sqrt(np.diag(cov)), cov, lo, hi, 0.0)
    if strategy == "risk_parity":
        return risk_parity(cov)
    if strategy == "inverse_volatility":
        iv = 1.0 / np.sqrt(np.diag(cov))
        return iv / iv.sum()
    if strategy == "equal_weight":
        return np.full(n, 1.0 / n)
    raise ValueError(f"Unknown strategy {strategy!r}")


def frontier(mu: np.ndarray, cov: np.ndarray, lo: np.ndarray, hi: np.ndarray, points: int = 25) -> list[dict]:
    """Efficient frontier as (volatility, return) pairs, from lowest risk to highest return."""
    out = []
    lowest = min_variance(cov, lo, hi)
    for w in [lowest] + [_qp(cov * math.exp(x), mu, lo, hi) for x in np.linspace(14, -6, points * 3)]:
        r, v = float(w @ mu), float(math.sqrt(max(w @ cov @ w, 0.0)))
        if not out or (r > out[-1]["expected_return"] + 1e-4 and v > out[-1]["volatility"] - 1e-9):
            out.append({"expected_return": r, "volatility": v})
    if len(out) > points:
        idx = np.linspace(0, len(out) - 1, points).round().astype(int)
        out = [out[i] for i in sorted(set(idx))]
    return out


def stats(w: np.ndarray, mu: np.ndarray, cov: np.ndarray, rf: float = RISK_FREE) -> dict:
    r = float(w @ mu)
    v = float(math.sqrt(max(w @ cov @ w, 0.0)))
    rc = w * (cov @ w) / (v * v) if v > 0 else np.zeros_like(w)
    return {"expected_return": r, "volatility": v, "sharpe": (r - rf) / v if v > 0 else 0.0,
            "median_growth": median_growth(r, v), "risk_contributions": [float(x) for x in rc]}


# --------------------------------------------------------------------------- backtest


def _period_starts(dates: np.ndarray, rule: str) -> np.ndarray:
    """Boolean mask: this week is the first of a new month / quarter / year."""
    months = dates.astype("datetime64[M]").astype(int)
    if rule == "never":
        return np.zeros(len(dates), dtype=bool)
    key = {"monthly": months, "quarterly": months // 3, "annual": months // 12}[rule]
    mask = np.zeros(len(dates), dtype=bool)
    mask[1:] = key[1:] != key[:-1]
    return mask


def simulate(rets: np.ndarray, dates: np.ndarray, targets: np.ndarray, rebalance: str = "quarterly",
             initial: float = 10_000.0, monthly: float = 0.0, cost_bps: float = 10.0) -> dict:
    """Weekly simulation with drifting weights.

    ``rets`` has shape (T, n): the return of week t, earned between ``dates[t]`` and ``dates[t+1]``.
    ``targets`` is (n,) for fixed weights or (T, n) for weights that change at each rebalance.
    Contributions arrive on the first week of each month and are invested at target weights.
    Trading costs are charged on the value traded at each rebalance.

    Returns wealth after each week, money put in, and time-weighted returns for the statistics.
    """
    t_len, n = rets.shape
    tgt = np.broadcast_to(targets, (t_len, n)) if targets.ndim == 1 else targets
    reb = _period_starts(dates[:-1], rebalance) if rebalance != "never" else np.zeros(t_len, dtype=bool)
    new_month = _period_starts(dates[:-1], "monthly")
    cost = cost_bps / 10_000
    hold = tgt[0] * initial * (1 - cost)
    invested = initial
    wealth, put_in, twr = np.empty(t_len + 1), np.empty(t_len + 1), np.empty(t_len)
    wealth[0], put_in[0] = hold.sum(), invested
    for t in range(t_len):
        value = hold.sum()
        if reb[t] and t > 0:
            want = tgt[t] * value
            traded = np.abs(want - hold).sum() / 2
            hold = tgt[t] * (value - traded * cost)
        if monthly and new_month[t] and t > 0:
            hold = hold + tgt[t] * monthly
            invested += monthly
        start = hold.sum()
        hold = hold * (1 + rets[t])
        twr[t] = hold.sum() / start - 1 if start > 0 else 0.0
        wealth[t + 1], put_in[t + 1] = hold.sum(), invested
    return {"wealth": wealth, "invested": put_in, "twr": twr}


def metrics(twr: np.ndarray, dates: np.ndarray, wealth: np.ndarray, invested: np.ndarray) -> dict:
    index = np.concatenate([[1.0], np.cumprod(1 + twr)])
    years = (dates[-1] - dates[0]).astype(int) / 365.25
    cagr = index[-1] ** (1 / years) - 1 if years > 0 else 0.0
    peak = np.maximum.accumulate(index)
    dd = index / peak - 1
    trough = int(np.argmin(dd))
    peak_at = int(np.argmax(index[: trough + 1])) if trough else 0
    rec = np.flatnonzero(index[trough:] >= index[peak_at])
    recovery = int(rec[0]) + trough - peak_at if len(rec) else None
    yr = dates.astype("datetime64[Y]").astype(int) + 1970
    years_ret = {}
    for y in np.unique(yr[1:]):
        idx = np.flatnonzero(yr == y)
        a = max(idx[0] - 1, 0)
        b = idx[-1]
        if b - a >= 40:                                # only (almost) full calendar years
            years_ret[int(y)] = float(index[b] / index[a] - 1)
    worst = min(years_ret.items(), key=lambda kv: kv[1]) if years_ret else None
    best = max(years_ret.items(), key=lambda kv: kv[1]) if years_ret else None
    return {
        "cagr": float(cagr),
        "volatility": float(np.std(twr, ddof=1) * math.sqrt(PPY)) if len(twr) > 1 else 0.0,
        "max_drawdown": float(dd.min()),
        "drawdown_start": str(dates[peak_at]),
        "drawdown_bottom": str(dates[trough]),
        "recovery_weeks": recovery,
        "worst_year": {"year": worst[0], "return": worst[1]} if worst else None,
        "best_year": {"year": best[0], "return": best[1]} if best else None,
        "final_value": float(wealth[-1]),
        "invested": float(invested[-1]),
        "years": float(years),
    }


def walk_forward(strategy: str, rets: np.ndarray, dates: np.ndarray, lookback: int, rebalance: str,
                 lo: np.ndarray, hi: np.ndarray) -> np.ndarray:
    """Target weights week by week, re-estimated at each rebalance with only the trailing ``lookback`` weeks."""
    t_len, n = rets.shape
    reb = _period_starts(dates[:-1], "quarterly" if rebalance == "never" else rebalance)
    out = np.empty((t_len - lookback, n))
    current = None
    for t in range(lookback, t_len):
        if current is None or reb[t]:
            cov = covariance(rets[t - lookback: t])
            current = solve(strategy, np.zeros(n), cov, lo, hi)
        out[t - lookback] = current
    return out


# --------------------------------------------------------------------------- orchestration


def _downsample(dates: np.ndarray, *arrays: np.ndarray, every: int = 4):
    """Keep every 4th week (about monthly) plus the last point, so the response stays small."""
    idx = np.unique(np.concatenate([np.arange(0, len(dates), every), [len(dates) - 1]]))
    return [str(d) for d in dates[idx]], [[round(float(x), 2) for x in a[idx]] for a in arrays]


def prepare(positions: list[Position], lang: str = "es", start_year: int | None = None,
            m: Market | None = None) -> dict:
    """Resolve products, merge duplicates and build the common weekly return matrix."""
    m = m or market()
    merged: dict[str, dict] = {}
    warnings: list[str] = []
    for p in positions:
        inst, recognised = resolve(p)
        key = f"{inst.symbol}|{inst.rate}" if inst.rate is not None else inst.symbol
        if key in merged:
            merged[key]["value"] += max(p.value, 0.0)
            continue
        try:
            r, src = asset_returns(m, inst)
        except KeyError:
            warnings.append(_t(lang, (f"Sin datos para {p.name or p.identifier}: no entra en el cálculo.",
                                      f"No data for {p.name or p.identifier}: left out.")))
            continue
        if not recognised:
            src = {**src, "guessed": True}
        merged[key] = {"inst": inst, "returns": r, "source": src, "value": max(p.value, 0.0),
                       "name": p.name or inst.name}
    if not merged:
        raise ValueError(_t(lang, ("Ninguno de los productos tiene datos.", "None of the products has data.")))
    assets = list(merged.values())
    rets = np.column_stack([a["returns"] for a in assets])
    ok = np.isfinite(rets).all(axis=1)
    first = int(np.flatnonzero(ok)[0]) if ok.any() else len(ok)
    if start_year:
        first = max(first, int(np.searchsorted(m.dates, np.datetime64(f"{start_year}-01-01"))))
    rets = rets[first:]
    rets = np.where(np.isfinite(rets), rets, 0.0)       # isolated holidays
    dates = m.dates[first:]
    limiting = max(assets, key=lambda a: int(np.flatnonzero(np.isfinite(a["returns"]))[0]))
    return {"assets": assets, "rets": rets, "dates": dates, "warnings": warnings, "updated": m.updated,
            "limiting": limiting["name"]}


def _asset_row(a: dict, weekly: np.ndarray, lang: str) -> dict:
    inst = a["inst"]
    return {
        "key": inst.symbol, "name": inst.name if inst.rate is None else a["name"], "short": inst.display,
        "kind": inst.kind, "kind_label": label(inst.kind, lang),
        "asset_class": primary_class(inst), "class_label": label(primary_class(inst), lang),
        "expected_return": expected_return(inst),
        "volatility": float(max(np.std(weekly, ddof=1) * math.sqrt(PPY), 0.0)) if len(weekly) > 2 else 0.0,
        "history_return": float(np.prod(1 + weekly) ** (PPY / len(weekly)) - 1) if len(weekly) else 0.0,
        **a["source"],
    }


def run(positions: list[Position], lang: str = "es", strategies: list[str] | None = None,
        max_weight: float = 1.0, start_year: int | None = None, rebalance: str = "quarterly",
        initial: float = 10_000.0, monthly: float = 0.0, cost_bps: float = 10.0,
        walk_forward_years: float | None = None, m: Market | None = None) -> dict:
    """Everything the web page shows in one call: alternatives, frontier and history."""
    prep = prepare(positions, lang, start_year, m)
    assets, rets, dates = prep["assets"], prep["rets"], prep["dates"]
    n = len(assets)
    weeks = len(rets)
    if n < 2:
        raise ValueError(_t(lang, ("Elige al menos dos productos con datos para poder compararlos.",
                                   "Pick at least two products with data to compare them.")))
    if weeks < MIN_WEEKS_BACKTEST:
        raise ValueError(_t(lang, ("Hay menos de un año de historia común entre estos productos.",
                                   "These products share less than a year of history.")))
    strategies = [s for s in (strategies or ["min_variance", "max_sharpe", "equal_weight"]) if s in STRATEGIES]
    hi_cap = min(1.0, max(max_weight, 1.0 / n))
    lo, hi = np.zeros(n), np.full(n, hi_cap)
    mu = np.array([expected_return(a["inst"]) for a in assets])
    cov = covariance(rets)
    notes = []
    if weeks < MIN_WEEKS_OPTIMISE:
        notes.append(_t(lang, ("Menos de tres años de historia común: el riesgo estimado es poco fiable.",
                               "Less than three years of shared history: the risk estimate is shaky.")))
    if max_weight < 1.0 / n:
        notes.append(_t(lang, (f"Con {n} productos el máximo por producto no puede bajar del {100 / n:.0f} %.",
                               f"With {n} products the cap cannot go below {100 / n:.0f}%.")))

    values = np.array([a["value"] for a in assets])
    portfolios = []
    if values.sum() > 0:
        w = values / values.sum()
        portfolios.append({"id": "current", "name": _t(lang, NAMES["current"]), "explain": "",
                           "weights": w, **stats(w, mu, cov)})
    for s in strategies:
        w = solve(s, mu, cov, lo, hi)
        portfolios.append({"id": s, "name": _t(lang, NAMES[s]), "explain": _t(lang, EXPLAIN[s]),
                           "weights": w, **stats(w, mu, cov)})

    # history: every portfolio with fixed weights over the whole window
    history = []
    for p in portfolios:
        sim = simulate(rets, dates, p["weights"], rebalance, initial, monthly, cost_bps)
        history.append({"id": p["id"], "name": p["name"], "walk_forward": False, **sim})
    # honest version: weights re-estimated with past data only
    wf_start = None
    if walk_forward_years:
        lookback = int(round(walk_forward_years * PPY))
        if weeks - lookback >= MIN_WEEKS_BACKTEST:
            wf_start = lookback
            if values.sum() > 0:                            # the user's own mix over the same weeks, as a yardstick
                sim = simulate(rets[lookback:], dates[lookback:], values / values.sum(), rebalance, initial, monthly,
                               cost_bps)
                history.append({"id": "wf_current", "name": _t(lang, NAMES["current"]), "walk_forward": True, **sim})
            for s in [s for s in strategies if s in WALK_FORWARD]:
                tg = walk_forward(s, rets, dates, lookback, rebalance, lo, hi)
                sim = simulate(rets[lookback:], dates[lookback:], tg, rebalance, initial, monthly, cost_bps)
                history.append({"id": f"wf_{s}", "name": _t(lang, NAMES[s]) + _t(lang, (" (sin mirar el futuro)",
                                                                                     " (no look-ahead)")),
                                "walk_forward": True, **sim})
        else:
            notes.append(_t(lang, ("No hay historia suficiente para la prueba sin mirar el futuro con esa ventana.",
                                   "Not enough history for the no-look-ahead test with that window.")))

    hist_out = []
    for h in history:
        d = dates if not h["walk_forward"] else dates[wf_start:]
        ds, (wealth, invested) = _downsample(d, h["wealth"], h["invested"])
        hist_out.append({"id": h["id"], "name": h["name"], "walk_forward": h["walk_forward"], "dates": ds,
                         "wealth": wealth, "invested": invested,
                         "metrics": metrics(h["twr"], d, h["wealth"], h["invested"])})

    sd = np.sqrt(np.diag(cov))
    corr = cov / np.outer(sd, sd)
    return {
        "updated": prep["updated"],
        "window": {"start": str(dates[0]), "end": str(dates[-1]), "weeks": weeks, "limiting": prep["limiting"]},
        "risk_free": RISK_FREE,
        "max_weight": hi_cap,
        "assets": [_asset_row(a, rets[:, i], lang) for i, a in enumerate(assets)],
        "portfolios": [{**p, "weights": [round(float(x), 6) for x in p["weights"]]} for p in portfolios],
        "frontier": frontier(mu, cov, lo, hi),
        "correlation": [[round(float(x), 3) for x in row] for row in corr],
        "history": hist_out,
        "notes": notes,
        "warnings": prep["warnings"],
    }
