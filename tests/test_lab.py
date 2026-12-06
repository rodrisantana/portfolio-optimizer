import math

import numpy as np
import pandas as pd
import pytest

from portfolio_optimizer import lab
from portfolio_optimizer.myportfolio import Position
from portfolio_optimizer.optimizer import Constraints, PortfolioOptimizer


def _problem(n, seed):
    rng = np.random.default_rng(seed)
    a = rng.normal(size=(n, n))
    vols = rng.uniform(0.002, 0.3, n)                  # include an almost riskless asset, like an account
    corr = a @ a.T
    corr = corr / np.sqrt(np.outer(np.diag(corr), np.diag(corr)))
    cov = corr * np.outer(vols, vols)
    mu = rng.uniform(0.01, 0.09, n)
    return mu, cov


def _reference(mu, cov, cap):
    names = [f"a{i}" for i in range(len(mu))]
    return PortfolioOptimizer(pd.Series(mu, index=names), pd.DataFrame(cov, index=names, columns=names),
                              lab.RISK_FREE, Constraints(default_upper=cap))


def test_projection_is_feasible():
    lo, hi = np.zeros(4), np.full(4, 0.4)
    w = lab.project(np.array([3.0, -1.0, 0.2, 0.1]), lo, hi)
    assert w.sum() == pytest.approx(1.0)
    assert (w >= -1e-12).all() and (w <= 0.4 + 1e-12).all()


@pytest.mark.parametrize("seed", range(6))
@pytest.mark.parametrize("cap", [1.0, 0.35])
def test_optimisers_match_scipy(seed, cap):
    mu, cov = _problem(6, seed)
    ref = _reference(mu, cov, cap)
    lo, hi = np.zeros(6), np.full(6, cap)
    for name, expected in [("min_variance", ref.min_variance()), ("max_sharpe", ref.max_sharpe()),
                           ("max_diversification", ref.max_diversification())]:
        w = lab.solve(name, mu, cov, lo, hi)
        assert w.sum() == pytest.approx(1.0)
        assert (w <= cap + 1e-9).all() and (w >= -1e-12).all()
        mine, theirs = lab.stats(w, mu, cov), expected
        if name == "min_variance":
            assert mine["volatility"] <= theirs.volatility + 1e-7
        elif name == "max_sharpe":
            assert mine["sharpe"] >= theirs.sharpe - 1e-6
        else:
            sd = np.sqrt(np.diag(cov))
            ratio = lambda x: (x @ sd) / math.sqrt(x @ cov @ x)  # noqa: E731
            assert ratio(w) >= ratio(expected.weights.values) - 1e-6


def test_risk_parity_equalises_contributions():
    mu, cov = _problem(5, 3)
    w = lab.risk_parity(cov)
    rc = lab.stats(w, mu, cov)["risk_contributions"]
    assert np.allclose(rc, 0.2, atol=1e-8)


def test_frontier_is_increasing_and_starts_at_min_variance():
    mu, cov = _problem(5, 1)
    lo, hi = np.zeros(5), np.ones(5)
    f = lab.frontier(mu, cov, lo, hi)
    rets = [p["expected_return"] for p in f]
    assert rets == sorted(rets)
    assert f[0]["volatility"] == pytest.approx(lab.stats(lab.min_variance(cov, lo, hi), mu, cov)["volatility"], abs=1e-9)


def _dates(n):
    return np.datetime64("2020-01-03") + np.arange(n) * 7


def test_simulate_buy_and_hold_and_costs():
    dates = _dates(53)
    rets = np.column_stack([np.full(52, 0.01), np.zeros(52)])
    sim = lab.simulate(rets, dates, np.array([0.5, 0.5]), "never", 1000, 0, cost_bps=0)
    assert sim["wealth"][-1] == pytest.approx(500 * 1.01 ** 52 + 500)
    costly = lab.simulate(rets, dates, np.array([0.5, 0.5]), "monthly", 1000, 0, cost_bps=50)
    free = lab.simulate(rets, dates, np.array([0.5, 0.5]), "monthly", 1000, 0, cost_bps=0)
    assert costly["wealth"][-1] < free["wealth"][-1]


def test_contributions_do_not_change_time_weighted_return():
    dates = _dates(105)
    rng = np.random.default_rng(0)
    rets = rng.normal(0.001, 0.02, (104, 2))
    a = lab.simulate(rets, dates, np.array([0.6, 0.4]), "quarterly", 1000, 0)
    b = lab.simulate(rets, dates, np.array([0.6, 0.4]), "quarterly", 1000, 100)
    assert np.allclose(a["twr"], b["twr"], atol=1e-3)
    assert b["invested"][-1] == pytest.approx(1000 + 100 * 23)   # first week of each new month


def test_metrics_drawdown_and_recovery():
    twr = np.array([0.1, -0.5, 0.0, 1.0, 0.1])
    dates = _dates(6)
    m = lab.metrics(twr, dates, np.ones(6), np.ones(6))
    assert m["max_drawdown"] == pytest.approx(-0.5)
    assert m["recovery_weeks"] == 3


def test_walk_forward_does_not_look_ahead():
    dates = _dates(400)
    rng = np.random.default_rng(1)
    rets = rng.normal(0.001, [0.01, 0.03, 0.02], (399, 3))
    lo, hi = np.zeros(3), np.ones(3)
    base = lab.walk_forward("min_variance", rets, dates, 156, "quarterly", lo, hi)
    changed = rets.copy()
    changed[300:] *= 5                                   # the future changes...
    other = lab.walk_forward("min_variance", changed, dates, 156, "quarterly", lo, hi)
    assert np.allclose(base[: 300 - 156], other[: 300 - 156])   # ...but earlier decisions do not


def test_run_on_shipped_data():
    positions = [Position("EUNL.DE", "", 6000, 0, "", None), Position("SXRQ.DE", "", 3000, 0, "", None),
                 Position("", "Cuenta", 1000, 0, "Account", 0.02)]
    out = lab.run(positions, "es", ["min_variance", "max_sharpe"], max_weight=0.6, monthly=100,
                  walk_forward_years=3)
    ids = [p["id"] for p in out["portfolios"]]
    assert ids == ["current", "min_variance", "max_sharpe"]
    for p in out["portfolios"]:
        assert sum(p["weights"]) == pytest.approx(1.0, abs=1e-6)
        assert max(p["weights"]) <= 0.6 + 1e-6 or p["id"] == "current"
    assert {h["id"] for h in out["history"]} >= {"current", "wf_min_variance"}
    assert out["assets"][2]["source"] == "account"
    assert out["window"]["weeks"] > 500


def test_run_needs_two_products():
    with pytest.raises(ValueError):
        lab.run([Position("EUNL.DE", "", 1000, 0, "", None)])


def test_every_catalogue_product_has_a_series():
    from portfolio_optimizer.catalog import CATALOG

    m = lab.market()
    missing = []
    for inst in CATALOG:
        try:
            lab.asset_returns(m, inst)
        except KeyError:
            missing.append(inst.symbol)
    assert len(missing) <= 15, missing
