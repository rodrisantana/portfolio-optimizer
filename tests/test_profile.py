import itertools

import pytest

from portfolio_optimizer.catalog import CRYPTO, EQUITY, FUND_KINDS, find
from portfolio_optimizer.profile import (
    ALLOCATION,
    MAX_SCORE,
    QUESTIONS,
    profile_from_score,
    questions,
    recommend,
    score_answers,
)

BASE = dict(horizon="gt20", objective="growth", reaction="hold", max_loss="35", experience="funds", income="stable",
            monthly_expenses=1200, liquid_savings=15000, monthly_saving=300, vehicle="any", gold="no", crypto="no")


def test_score_bounds():
    low = {q["id"]: min(q["options"], key=lambda o: o[1])[0] for q in QUESTIONS if q["type"] == "choice"}
    high = {q["id"]: max(q["options"], key=lambda o: o[1])[0] for q in QUESTIONS if q["type"] == "choice"}
    assert score_answers(low) == 0
    assert score_answers(high) == 100
    assert MAX_SCORE > 0


def test_allocations_sum_to_one():
    for alloc in ALLOCATION.values():
        assert sum(alloc.values()) == pytest.approx(1.0)


def test_horizon_caps_profile():
    assert profile_from_score(100, "lt3") == 1
    assert profile_from_score(100, "3to5") == 2
    assert profile_from_score(100, "gt20") == 5
    assert profile_from_score(0, "gt20") == 1


def test_short_horizon_lowers_profile_with_reason():
    r = recommend({**BASE, "horizon": "lt3"})
    assert r.profile == 1
    assert any("plazo" in x for x in r.reasons)


@pytest.mark.parametrize("vehicle,gold,crypto,horizon", list(itertools.product(
    ["funds", "etfs", "any"], ["yes", "no"], ["yes", "no"], ["lt3", "3to5", "5to10", "gt20"])))
def test_positions_cover_whole_portfolio(vehicle, gold, crypto, horizon):
    r = recommend({**BASE, "vehicle": vehicle, "gold": gold, "crypto": crypto, "horizon": horizon})
    assert sum(r.allocation.values()) == pytest.approx(1.0)
    assert sum(r.sleeves.values()) == pytest.approx(1.0, abs=1e-3)
    assert sum(p.weight for p in r.positions) == pytest.approx(1.0, abs=1e-3)
    for p in r.positions:
        assert find(p.symbol) is not None
        assert p.label


def test_crypto_only_for_dynamic_profiles():
    aggressive = recommend({**BASE, "crypto": "yes", "max_loss": "50", "reaction": "buy", "experience": "markets"})
    assert aggressive.profile >= 4 and aggressive.allocation.get(CRYPTO, 0) > 0
    cautious = recommend({**BASE, "crypto": "yes", "horizon": "3to5"})
    assert cautious.allocation.get(CRYPTO, 0) == 0
    assert any("bitcoin" in w.lower() for w in cautious.warnings)


def test_vehicle_preference():
    funds = recommend({**BASE, "vehicle": "funds"})
    equity = [p for p in funds.positions if find(p.symbol).asset_class == EQUITY]
    assert all(p.kind in FUND_KINDS for p in equity)
    etfs = recommend({**BASE, "vehicle": "etfs"})
    assert all(p.kind not in FUND_KINDS for p in etfs.positions)


def test_emergency_fund_warning():
    r = recommend({**BASE, "liquid_savings": 3000, "income": "unstable"})
    assert r.emergency_target == 9 * 1200
    assert r.investable_now == 0
    assert r.warnings and "10.800 €" in r.warnings[0]
    ok = recommend(BASE)
    assert ok.investable_now == 15000 - 6 * 1200 and not ok.warnings


def test_english_and_serialisable():
    r = recommend(BASE, lang="en")
    d = r.to_dict()
    assert d["profile_name"] == "Dynamic"
    assert isinstance(d["equity_bounds"], list) and d["positions"][0]["label"] == d["positions"][0]["sleeve"]
    assert questions("en")[0]["label"].startswith("When")
    assert all("options" in q or "default" in q for q in questions())
