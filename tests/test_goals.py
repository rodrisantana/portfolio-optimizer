import pytest

from portfolio_optimizer import goals as g


def test_future_value_and_required_monthly_are_inverse():
    fv = g.future_value(1000, 200, 0.05, 120)
    assert g.required_monthly(fv, 1000, 10, 0.05) == pytest.approx(200, rel=1e-9)
    assert g.future_value(0, 100, 0.0, 12) == 1200
    assert g.required_monthly(500, 1000, 5, 0.03) == 0


def test_months_to_target():
    assert g.months_to_target(1200, 0, 100, 0.0) == 12
    assert g.months_to_target(100, 200, 0, 0.0) == 0
    assert g.months_to_target(1e9, 0, 1, 0.0) is None


def test_emergency_fund():
    ef = g.emergency_fund(1000, "unstable", current=4000, monthly_saving=500)
    assert ef["target"] == 9000 and ef["gap"] == 5000 and ef["months_to_complete"] == 10
    assert g.emergency_fund(1000, "very_stable", 5000)["complete"]


def test_mortgage_payment_known_value():
    # 200,000 at 3% over 30 years: 843.21 €/month (standard French amortisation)
    assert g.mortgage_payment(200_000, 0.03, 360) == pytest.approx(843.21, abs=0.01)
    assert g.mortgage_payment(1200, 0.0, 12) == 100


def test_fixed_schedule_repays_loan():
    m = g.mortgage(150_000, 25, "fixed", fixed_rate=0.025)
    assert m["schedule"][-1]["balance"] == pytest.approx(0, abs=0.05)
    assert sum(r["principal"] for r in m["schedule"]) == pytest.approx(150_000, abs=1)
    assert m["first_payment"] == m["max_payment"]


def test_variable_and_mixed_rates():
    path = g.rate_path(5, "variable", euribor=[0.02, 0.03], spread=0.01)
    assert path == pytest.approx([0.03, 0.04, 0.04, 0.04, 0.04])
    mixed = g.rate_path(15, "mixed", fixed_rate=0.025, euribor=0.03, spread=0.008, fixed_years=10)
    assert mixed[9] == 0.025 and mixed[10] == pytest.approx(0.038)
    m = g.mortgage(200_000, 30, "variable", euribor=[0.02] * 3 + [0.04], spread=0.007)
    assert m["max_payment"] > m["first_payment"]
    assert m["schedule"][-1]["balance"] == pytest.approx(0, abs=0.05)
    with pytest.raises(ValueError):
        g.rate_path(5, "other")


def test_home_affordability_limits():
    a = g.home_affordability(2500, savings=200_000, annual_rate=0.03, years=30)
    assert a["max_payment"] == 875
    assert g.mortgage_payment(a["max_loan"], 0.03, 360) == pytest.approx(875, abs=0.01)
    assert a["limited_by"] == "income"
    b = g.home_affordability(2500, savings=31_000, annual_rate=0.03, years=30)
    assert b["limited_by"] == "savings" and b["max_price"] == pytest.approx(100_000)


def test_down_payment_plan():
    p = g.down_payment_plan(250_000, 20_000, 1000, annual_return=0.0, years=4)
    assert p["cash_needed"] == pytest.approx(250_000 * 0.31)
    assert p["months_to_save"] == 58
    assert p["monthly_needed"] == pytest.approx((77_500 - 20_000) / 48, abs=0.01)


def test_prepay_vs_invest():
    low_rate = g.prepay_vs_invest(150_000, 0.015, 20, 20_000, invest_return=0.06)
    assert low_rate["better"] == "invest" and low_rate["months_saved"] > 0 and low_rate["interest_saved"] > 0
    high_rate = g.prepay_vs_invest(150_000, 0.06, 20, 20_000, invest_return=0.03)
    assert high_rate["better"] == "prepay"


def test_car_purchase():
    c = g.car_purchase(20_000, loan_rate=0.08, years=5, opening_fee=400, invest_return=0.04)
    assert c["better"] == "cash"
    assert c["apr"] > 0.08  # fee and monthly compounding push the TAE above the nominal rate
    assert g.loan_apr(12_000, 1000, 12) == pytest.approx(0, abs=1e-6)


def test_retirement_plan():
    r = g.retirement_plan(age=30, retire_age=67, life_expectancy=90, desired_income=2000, public_pension=1200,
                          current_savings=10_000, monthly_saving=300, real_return=0.04, real_return_retired=0.02)
    assert r["monthly_gap"] == 800
    assert r["capital_needed"] == pytest.approx(800 * 12 * 23 * 0.8, rel=0.15)
    assert g.future_value(10_000, r["monthly_saving_needed"], 0.04, 37 * 12) == pytest.approx(r["capital_needed"], rel=1e-4)
    assert r["on_track"] == (r["projected_capital"] >= r["capital_needed"])
    with pytest.raises(ValueError):
        g.retirement_plan(age=70, retire_age=67)


def test_retirement_survival():
    safe = g.retirement_survival(500_000, 1000, 30, mean=0.045, vol=0.10, n_paths=2000)
    risky = g.retirement_survival(500_000, 3500, 30, mean=0.045, vol=0.10, n_paths=2000)
    assert safe["success_probability"] > 0.9 > risky["success_probability"]
    assert len(safe["median_path_yearly"]) == 30
    assert risky["median_years_if_depleted"] is not None
    certain = g.retirement_survival(110_000, 1000, 10, mean=0.0, vol=1e-9, n_paths=10)
    assert certain["success_probability"] == 0


def test_plan_goals():
    plan = g.plan_goals([{"name": "car", "amount": 15_000, "years": 3},
                         {"name": "home", "amount": 60_000, "years": 6}],
                        monthly_saving=1200, current_savings=10_000, monthly_expenses=1000)
    names = [r["name"] for r in plan["goals"]]
    assert names == ["emergency_fund", "car", "home"]
    assert plan["goals"][0]["monthly_needed"] == 0 and plan["goals"][0]["saved"] == 6000
    assert plan["goals"][1]["saved"] == 4000  # what is left after the emergency fund goes to the first goal
    short = g.plan_goals([], monthly_saving=500, current_savings=2000, monthly_expenses=1000)
    assert short["goals"][0]["monthly_needed"] == pytest.approx(4000 / 12, abs=0.01)
    assert plan["goals"][1]["expected_return"] == 0.02 and plan["goals"][2]["expected_return"] == 0.045
    assert plan["feasible"] == (plan["monthly_needed"] <= 1200)
    assert g.return_for_horizon(30) == 0.06
