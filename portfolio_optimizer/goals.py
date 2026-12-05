"""Life goals: emergency fund, home purchase and mortgage, car, retirement and a combined savings plan.

All amounts are in euros. Rates are annual decimals (0.03 = 3%). Functions return plain dicts and lists so
the API can serialise them directly. Conventions follow the Spanish market: French amortisation, variable
mortgages revised yearly with Euribor plus a spread, banks lending up to 80% of the price and buyers paying
roughly 10-12% in taxes and fees on top.
"""

from __future__ import annotations

import numpy as np

from .profile import EMERGENCY_MONTHS
from .tax import spanish_savings_tax

DEFAULT_LTV = 0.80           # share of the price a bank usually lends
DEFAULT_PURCHASE_COSTS = 0.11  # transfer tax or VAT, notary, registry, agency
MAX_DEBT_RATIO = 0.35        # instalments over net income that banks usually accept


# --------------------------------------------------------------------------- savings arithmetic
def future_value(current: float, monthly: float, annual_return: float, months: int) -> float:
    """Value after `months` of contributions made at the end of each month."""
    r = (1 + annual_return) ** (1 / 12) - 1
    if abs(r) < 1e-12:
        return current + monthly * months
    g = (1 + r) ** months
    return current * g + monthly * (g - 1) / r


def required_monthly(target: float, current: float, years: float, annual_return: float) -> float:
    """Monthly contribution needed to reach `target` in `years`."""
    n = max(1, round(years * 12))
    r = (1 + annual_return) ** (1 / 12) - 1
    gap = target - current * (1 + r) ** n
    if gap <= 0:
        return 0.0
    return gap / n if abs(r) < 1e-12 else gap * r / ((1 + r) ** n - 1)


def months_to_target(target: float, current: float, monthly: float, annual_return: float,
                     max_months: int = 1200) -> int | None:
    """Months until savings reach `target`, or None if they never do within `max_months`."""
    if current >= target:
        return 0
    r = (1 + annual_return) ** (1 / 12) - 1
    value = current
    for m in range(1, max_months + 1):
        value = value * (1 + r) + monthly
        if value >= target:
            return m
    return None


def net_of_tax(final: float, contributed: float) -> float:
    """Value after paying Spanish savings tax on the gain when selling."""
    return final - spanish_savings_tax(final - contributed)


# --------------------------------------------------------------------------- emergency fund
def emergency_fund(monthly_expenses: float, income: str = "stable", current: float = 0.0,
                   monthly_saving: float = 0.0) -> dict:
    months = EMERGENCY_MONTHS.get(income, 6)
    target = months * monthly_expenses
    gap = max(0.0, target - current)
    return {
        "months": months,
        "target": round(target, 2),
        "gap": round(gap, 2),
        "complete": gap == 0,
        "months_to_complete": None if gap and monthly_saving <= 0 else int(np.ceil(gap / monthly_saving)) if gap else 0,
    }


# --------------------------------------------------------------------------- mortgage
def mortgage_payment(principal: float, annual_rate: float, months: int) -> float:
    """French amortisation instalment: A = P r / (1 - (1+r)^-n) with monthly rate r = annual / 12."""
    if months <= 0:
        return 0.0
    r = annual_rate / 12
    if abs(r) < 1e-12:
        return principal / months
    return principal * r / (1 - (1 + r) ** -months)


def rate_path(years: int, kind: str = "fixed", fixed_rate: float = 0.027, euribor: float | list[float] = 0.022,
              spread: float = 0.006, fixed_years: int = 10) -> list[float]:
    """Annual interest rate for each year of the loan.

    `fixed`: the same rate every year. `variable`: Euribor + spread, revised yearly. `mixed`: fixed for
    `fixed_years`, then variable. Euribor may be a single value or a yearly path (the last value is held).
    """
    if kind not in ("fixed", "variable", "mixed"):
        raise ValueError("kind must be fixed, variable or mixed")
    eur = [euribor] if np.isscalar(euribor) else list(euribor)
    variable = [max(0.0, eur[min(i, len(eur) - 1)] + spread) for i in range(years)]
    if kind == "fixed":
        return [fixed_rate] * years
    if kind == "variable":
        return variable
    return [fixed_rate if i < fixed_years else variable[i] for i in range(years)]


def amortization_schedule(principal: float, years: int, rates: list[float]) -> list[dict]:
    """Yearly schedule. The instalment is recalculated whenever the rate changes, as Spanish banks do."""
    balance, months_left, rows = principal, years * 12, []
    for year, rate in enumerate(rates[:years], start=1):
        payment = mortgage_payment(balance, rate, months_left)
        interest_y = principal_y = 0.0
        for _ in range(12):
            if balance <= 1e-9:
                break
            interest = balance * rate / 12
            amort = min(payment - interest, balance)
            balance -= amort
            interest_y += interest
            principal_y += amort
            months_left -= 1
        rows.append({"year": year, "rate": rate, "monthly_payment": round(payment, 2),
                     "interest": round(interest_y, 2), "principal": round(principal_y, 2),
                     "balance": round(max(balance, 0.0), 2)})
    return rows


def mortgage(principal: float, years: int = 30, kind: str = "fixed", fixed_rate: float = 0.027,
             euribor: float | list[float] = 0.022, spread: float = 0.006, fixed_years: int = 10) -> dict:
    rates = rate_path(years, kind, fixed_rate, euribor, spread, fixed_years)
    schedule = amortization_schedule(principal, years, rates)
    total_interest = sum(r["interest"] for r in schedule)
    return {
        "kind": kind,
        "principal": round(principal, 2),
        "years": years,
        "first_payment": schedule[0]["monthly_payment"] if schedule else 0.0,
        "max_payment": max((r["monthly_payment"] for r in schedule), default=0.0),
        "total_interest": round(total_interest, 2),
        "total_paid": round(principal + total_interest, 2),
        "schedule": schedule,
    }


def home_affordability(net_monthly_income: float, other_debts: float = 0.0, savings: float = 0.0,
                       annual_rate: float = 0.027, years: int = 30, max_ratio: float = MAX_DEBT_RATIO,
                       ltv: float = DEFAULT_LTV, costs: float = DEFAULT_PURCHASE_COSTS) -> dict:
    """Most expensive home you can afford given income (instalment cap) and savings (deposit + costs).

    Income limit: max loan = PV of the maximum instalment; price = loan / ltv.
    Savings limit: you need (1 - ltv + costs) of the price in cash, so price = savings / (1 - ltv + costs).
    """
    max_payment = max(0.0, net_monthly_income * max_ratio - other_debts)
    r, n = annual_rate / 12, years * 12
    max_loan = max_payment * n if abs(r) < 1e-12 else max_payment * (1 - (1 + r) ** -n) / r
    price_by_income = max_loan / ltv
    cash_share = 1 - ltv + costs
    price_by_savings = savings / cash_share if cash_share > 0 else float("inf")
    price = min(price_by_income, price_by_savings)
    return {
        "max_payment": round(max_payment, 2),
        "max_loan": round(max_loan, 2),
        "price_by_income": round(price_by_income, 2),
        "price_by_savings": round(price_by_savings, 2),
        "max_price": round(price, 2),
        "limited_by": "savings" if price_by_savings < price_by_income else "income",
        "cash_needed_share": cash_share,
    }


def down_payment_plan(price: float, current_savings: float, monthly_saving: float, annual_return: float = 0.02,
                      ltv: float = DEFAULT_LTV, costs: float = DEFAULT_PURCHASE_COSTS, years: float | None = None) -> dict:
    """Cash needed to buy (deposit + taxes and fees) and how long it takes to save it.

    Savings for a purchase within a few years belong in low-risk products, hence the low default return.
    """
    deposit = price * (1 - ltv)
    fees = price * costs
    needed = deposit + fees
    months = months_to_target(needed, current_savings, monthly_saving, annual_return)
    out = {
        "deposit": round(deposit, 2),
        "taxes_and_fees": round(fees, 2),
        "cash_needed": round(needed, 2),
        "loan": round(price * ltv, 2),
        "months_to_save": months,
    }
    if years is not None:
        out["monthly_needed"] = round(required_monthly(needed, current_savings, years, annual_return), 2)
    return out


def prepay_vs_invest(balance: float, annual_rate: float, years_left: int, extra: float,
                     invest_return: float = 0.06) -> dict:
    """Compare paying `extra` off the mortgage today (keeping the instalment, so the term shortens) with
    investing it. Both paths spend the same money each month, so the comparison is fair:

    - prepay: the loan ends earlier and the instalment is invested every month until the original end date;
    - invest: `extra` grows until the original end date and is then sold, paying Spanish savings tax.
    """
    n = years_left * 12
    payment = mortgage_payment(balance, annual_rate, n)
    new_balance = max(0.0, balance - extra)
    r = annual_rate / 12
    if new_balance == 0:
        months_new = 0
    elif abs(r) < 1e-12:
        months_new = int(np.ceil(new_balance / payment))
    else:
        months_new = int(np.ceil(-np.log(1 - new_balance * r / payment) / np.log(1 + r)))
    freed = n - months_new
    interest_before = payment * n - balance
    interest_after = payment * months_new - new_balance
    prepay_final = future_value(0.0, payment, invest_return, freed)
    prepay_net = net_of_tax(prepay_final, payment * freed)
    invest_final = future_value(extra, 0.0, invest_return, n)
    invest_net = net_of_tax(invest_final, extra)
    return {
        "monthly_payment": round(payment, 2),
        "months_saved": freed,
        "interest_saved": round(interest_before - interest_after, 2),
        "prepay_wealth": round(prepay_net, 2),
        "invest_wealth": round(invest_net, 2),
        "better": "prepay" if prepay_net >= invest_net else "invest",
        "difference": round(abs(prepay_net - invest_net), 2),
    }


# --------------------------------------------------------------------------- car
def loan_apr(amount: float, payment: float, months: int, fee: float = 0.0) -> float:
    """Annual percentage rate (TAE) that equates the cash received (amount - fee) with the instalments."""
    received = amount - fee
    lo, hi = 0.0, 1.0
    for _ in range(200):
        mid = (lo + hi) / 2
        pv = payment * months if mid == 0 else payment * (1 - (1 + mid) ** -months) / mid
        lo, hi = (mid, hi) if pv > received else (lo, mid)
    return (1 + (lo + hi) / 2) ** 12 - 1


def car_purchase(price: float, loan_rate: float = 0.079, years: int = 5, opening_fee: float = 0.0,
                 invest_return: float = 0.04) -> dict:
    """Paying cash versus financing, keeping the cash invested.

    - cash: you pay the car now and invest the instalment you no longer owe each month;
    - finance: the cash stays invested and the instalments come from your income.
    The comparison is the net value after `years`, after Spanish savings tax. Financing only wins when the
    invested money earns more, after tax, than the loan costs, which is rare with consumer loans.
    """
    n = years * 12
    payment = mortgage_payment(price, loan_rate, n)
    cash_net = net_of_tax(future_value(0.0, payment, invest_return, n), payment * n)
    finance_net = net_of_tax(future_value(price - opening_fee, 0.0, invest_return, n), price - opening_fee)
    return {
        "monthly_payment": round(payment, 2),
        "total_interest": round(payment * n - price, 2),
        "apr": round(loan_apr(price, payment, n, opening_fee), 5),
        "cash_wealth": round(cash_net, 2),
        "finance_wealth": round(finance_net, 2),
        "better": "cash" if cash_net >= finance_net else "finance",
        "difference": round(abs(cash_net - finance_net), 2),
    }


# --------------------------------------------------------------------------- retirement
def retirement_plan(age: int, retire_age: int = 67, life_expectancy: int = 90, desired_income: float = 2000,
                    public_pension: float = 1200, current_savings: float = 0.0, monthly_saving: float = 300,
                    real_return: float = 0.04, real_return_retired: float = 0.02) -> dict:
    """Capital needed to top up the public pension, in today's euros (real terms).

    Required capital is the present value at retirement of the monthly gap paid until `life_expectancy`:
    C = G (1 - (1+r)^-n) / r with r the monthly real return while retired.
    """
    if retire_age <= age:
        raise ValueError("retire_age must be greater than age")
    gap = max(0.0, desired_income - public_pension)
    n = max(0, (life_expectancy - retire_age) * 12)
    r = (1 + real_return_retired) ** (1 / 12) - 1
    capital = gap * n if abs(r) < 1e-12 else gap * (1 - (1 + r) ** -n) / r
    months = (retire_age - age) * 12
    projected = future_value(current_savings, monthly_saving, real_return, months)
    needed_monthly = required_monthly(capital, current_savings, months / 12, real_return)
    sustainable = projected * r / (1 - (1 + r) ** -n) if n and abs(r) > 1e-12 else projected / max(n, 1)
    return {
        "monthly_gap": round(gap, 2),
        "capital_needed": round(capital, 2),
        "projected_capital": round(projected, 2),
        "shortfall": round(max(0.0, capital - projected), 2),
        "monthly_saving_needed": round(needed_monthly, 2),
        "sustainable_income": round(public_pension + sustainable, 2),
        "on_track": projected >= capital,
        "years_to_retirement": retire_age - age,
        "years_in_retirement": life_expectancy - retire_age,
    }


def retirement_survival(capital: float, monthly_withdrawal: float, years: int, mean: float = 0.045,
                        vol: float = 0.10, n_paths: int = 5000, seed: int | None = 7) -> dict:
    """Monte Carlo probability that the capital lasts `years` with fixed real withdrawals.

    Returns are lognormal with arithmetic mean `mean` and volatility `vol` (real terms).
    """
    rng = np.random.default_rng(seed)
    s = float(np.sqrt(np.log1p((vol / (1 + mean)) ** 2)))  # same moment matching as montecarlo.lognormal_params
    m = float(np.log1p(mean)) - 0.5 * s * s
    n = years * 12
    shocks = np.exp(rng.normal(m / 12, s / np.sqrt(12), size=(n_paths, n)))
    wealth = np.full(n_paths, float(capital))
    alive = np.ones(n_paths, dtype=bool)
    depleted_month = np.full(n_paths, n)
    median_path = np.empty(n)
    for t in range(n):
        wealth = wealth * shocks[:, t] - monthly_withdrawal
        newly = alive & (wealth <= 0)
        depleted_month[newly] = t
        alive &= ~newly
        wealth = np.where(alive, wealth, 0.0)
        median_path[t] = np.median(wealth)
    yearly = median_path[11::12]
    return {
        "success_probability": round(float(alive.mean()), 4),
        "median_final": round(float(np.median(wealth)), 2),
        "p10_final": round(float(np.percentile(wealth, 10)), 2),
        "median_years_if_depleted": round(float(np.median(depleted_month[~alive]) / 12), 1) if (~alive).any() else None,
        "median_path_yearly": [round(float(x), 2) for x in yearly],
        "withdrawal_rate": round(monthly_withdrawal * 12 / capital, 4) if capital else None,
    }


# --------------------------------------------------------------------------- combined plan
# Expected annual return by horizon: money needed soon cannot take equity risk.
HORIZON_RETURNS = ((3, 0.02), (5, 0.03), (10, 0.045), (float("inf"), 0.06))


def return_for_horizon(years: float) -> float:
    for limit, ret in HORIZON_RETURNS:
        if years <= limit:
            return ret
    return HORIZON_RETURNS[-1][1]


def plan_goals(goals: list[dict], monthly_saving: float, current_savings: float = 0.0,
               monthly_expenses: float = 0.0, income: str = "stable") -> dict:
    """Split the monthly saving between goals.

    Each goal is {"name", "amount", "years", optional "saved"}. The emergency fund is funded first from the
    current savings; whatever is left is assigned to goals in the order given. Each goal uses a return that
    matches its horizon (see HORIZON_RETURNS).
    """
    ef = emergency_fund(monthly_expenses, income, current_savings) if monthly_expenses else None
    free = current_savings - (ef["target"] - ef["gap"] if ef else 0.0)
    rows, total = [], 0.0
    if ef:
        need = ef["gap"] / 12  # complete it within a year
        rows.append({"name": "emergency_fund", "amount": ef["target"], "years": 1, "saved": ef["target"] - ef["gap"],
                     "expected_return": 0.02, "monthly_needed": round(need, 2)})
        total += need
    for g in goals:
        saved = float(g.get("saved", 0.0))
        if saved == 0 and free > 0:
            saved = min(free, float(g["amount"]))
            free -= saved
        ret = return_for_horizon(float(g["years"]))
        need = required_monthly(float(g["amount"]), saved, float(g["years"]), ret)
        rows.append({"name": g["name"], "amount": float(g["amount"]), "years": float(g["years"]),
                     "saved": round(saved, 2), "expected_return": ret, "monthly_needed": round(need, 2)})
        total += need
    return {
        "goals": rows,
        "monthly_needed": round(total, 2),
        "monthly_available": round(monthly_saving, 2),
        "surplus": round(monthly_saving - total, 2),
        "feasible": total <= monthly_saving + 1e-9,
    }
