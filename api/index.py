"""HTTP API for the web client (FastAPI, deployable as a Vercel Python function).

Only the light, offline parts of the engine are exposed here: the profile questionnaire, the model
portfolio, the catalogue and the life-goal calculators. None of them download market data, so responses
are fast and the function bundle stays small (FastAPI + NumPy).

Run locally:  uvicorn api.index:app --reload
"""

from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from portfolio_optimizer import __version__, goals  # noqa: E402
from portfolio_optimizer.catalog import CATALOG, find  # noqa: E402
from portfolio_optimizer.profile import QUESTIONS, questions, recommend  # noqa: E402

Lang = Literal["es", "en"]
Money = Field(ge=0, le=1e8)
Rate = Field(ge=-0.5, le=0.5)

app = FastAPI(title="Portfolio Optimizer API", version=__version__, docs_url="/api/docs",
              openapi_url="/api/openapi.json", redoc_url=None)
# Same-origin on Vercel needs no CORS; extra origins (local dev) come from an env var, never "*".
_origins = [o.strip() for o in os.environ.get("ALLOWED_ORIGINS", "http://localhost:3000").split(",") if o.strip()]
app.add_middleware(CORSMiddleware, allow_origins=_origins, allow_methods=["GET", "POST"], allow_headers=["*"])


# --------------------------------------------------------------------------- models
class Answers(BaseModel):
    horizon: str
    objective: str
    reaction: str
    max_loss: str
    experience: str
    income: str
    monthly_expenses: float = Money
    liquid_savings: float = Money
    monthly_saving: float = Money
    vehicle: str = "any"
    gold: str = "no"
    crypto: str = "no"


class RecommendIn(BaseModel):
    answers: Answers
    lang: Lang = "es"


class EmergencyIn(BaseModel):
    monthly_expenses: float = Money
    income: Literal["unstable", "stable", "very_stable"] = "stable"
    current: float = Field(0.0, ge=0, le=1e8)
    monthly_saving: float = Field(0.0, ge=0, le=1e7)


class MortgageIn(BaseModel):
    principal: float = Field(gt=0, le=1e8)
    years: int = Field(30, ge=1, le=40)
    kind: Literal["fixed", "variable", "mixed"] = "fixed"
    fixed_rate: float = Field(0.027, ge=0, le=0.2)
    euribor: float | list[float] = 0.022
    spread: float = Field(0.006, ge=0, le=0.1)
    fixed_years: int = Field(10, ge=0, le=40)


class AffordabilityIn(BaseModel):
    net_monthly_income: float = Money
    other_debts: float = Field(0.0, ge=0, le=1e7)
    savings: float = Field(0.0, ge=0, le=1e8)
    annual_rate: float = Field(0.027, ge=0, le=0.2)
    years: int = Field(30, ge=1, le=40)
    max_ratio: float = Field(goals.MAX_DEBT_RATIO, gt=0, le=0.6)
    ltv: float = Field(goals.DEFAULT_LTV, gt=0, le=1)
    costs: float = Field(goals.DEFAULT_PURCHASE_COSTS, ge=0, le=0.3)


class DownPaymentIn(BaseModel):
    price: float = Field(gt=0, le=1e8)
    current_savings: float = Money
    monthly_saving: float = Field(ge=0, le=1e7)
    annual_return: float = Field(0.02, ge=-0.2, le=0.2)
    ltv: float = Field(goals.DEFAULT_LTV, ge=0, le=1)
    costs: float = Field(goals.DEFAULT_PURCHASE_COSTS, ge=0, le=0.3)
    years: float | None = Field(None, gt=0, le=50)


class PrepayIn(BaseModel):
    balance: float = Field(gt=0, le=1e8)
    annual_rate: float = Field(ge=0, le=0.2)
    years_left: int = Field(ge=1, le=40)
    extra: float = Field(gt=0, le=1e8)
    invest_return: float = Field(0.06, ge=-0.2, le=0.3)


class CarIn(BaseModel):
    price: float = Field(gt=0, le=1e7)
    loan_rate: float = Field(0.079, ge=0, le=0.4)
    years: int = Field(5, ge=1, le=10)
    opening_fee: float = Field(0.0, ge=0, le=1e6)
    invest_return: float = Field(0.04, ge=-0.2, le=0.3)


class RetirementIn(BaseModel):
    age: int = Field(ge=16, le=80)
    retire_age: int = Field(67, ge=40, le=90)
    life_expectancy: int = Field(90, ge=60, le=110)
    desired_income: float = Field(2000, ge=0, le=1e6)
    public_pension: float = Field(1200, ge=0, le=1e6)
    current_savings: float = Money
    monthly_saving: float = Field(ge=0, le=1e7)
    real_return: float = Rate
    real_return_retired: float = Rate


class SurvivalIn(BaseModel):
    capital: float = Field(gt=0, le=1e9)
    monthly_withdrawal: float = Field(ge=0, le=1e7)
    years: int = Field(ge=1, le=60)
    mean: float = Field(0.045, ge=-0.5, le=0.5)
    vol: float = Field(0.10, ge=0, le=1)
    n_paths: int = Field(5000, ge=100, le=20000)


class Goal(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    amount: float = Field(gt=0, le=1e8)
    years: float = Field(gt=0, le=60)
    saved: float = Field(0.0, ge=0, le=1e8)


class PlanIn(BaseModel):
    goals: list[Goal] = Field(default_factory=list, max_length=20)
    monthly_saving: float = Field(ge=0, le=1e7)
    current_savings: float = Field(0.0, ge=0, le=1e9)
    monthly_expenses: float = Field(0.0, ge=0, le=1e7)
    income: Literal["unstable", "stable", "very_stable"] = "stable"


# --------------------------------------------------------------------------- routes
@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "version": __version__}


@app.get("/api/questions")
def get_questions(lang: Lang = "es") -> list[dict]:
    return questions(lang)


@app.post("/api/recommend")
def post_recommend(body: RecommendIn) -> dict:
    answers = body.answers.model_dump()
    valid = {q["id"]: {o[0] for o in q["options"]} for q in QUESTIONS if q["type"] == "choice"}
    bad = [k for k, opts in valid.items() if str(answers.get(k)) not in opts]
    if bad:
        raise HTTPException(422, f"Invalid answer for: {', '.join(bad)}")
    return recommend(answers, body.lang).to_dict()


def _instrument(i) -> dict:
    return {"symbol": i.symbol, "name": i.name, "short": i.short or i.name, "kind": i.kind,
            "asset_class": i.asset_class, "region": i.region, "category": i.category,
            "management": i.management, "ter": i.ter, "isin": i.isin, "rate": i.rate}


@app.get("/api/instruments")
def get_instruments(q: str = Query("", max_length=60), limit: int = Query(50, ge=1, le=200)) -> list[dict]:
    q = q.strip().lower()
    hits = [i for i in CATALOG
            if not q or any(q in (s or "").lower() for s in (i.symbol, i.name, i.short, i.isin, i.category))]
    return [_instrument(i) for i in hits[:limit]]


@app.get("/api/instruments/{key}")
def get_instrument(key: str) -> dict:
    inst = find(key)
    if inst is None:
        raise HTTPException(404, "Instrument not in the catalogue")
    return _instrument(inst)


@app.post("/api/goals/emergency")
def post_emergency(b: EmergencyIn) -> dict:
    return goals.emergency_fund(b.monthly_expenses, b.income, b.current, b.monthly_saving)


@app.post("/api/goals/mortgage")
def post_mortgage(b: MortgageIn) -> dict:
    if isinstance(b.euribor, list) and not (1 <= len(b.euribor) <= 40):
        raise HTTPException(422, "euribor path must have 1 to 40 values")
    return goals.mortgage(**b.model_dump())


@app.post("/api/goals/affordability")
def post_affordability(b: AffordabilityIn) -> dict:
    return goals.home_affordability(**b.model_dump())


@app.post("/api/goals/down-payment")
def post_down_payment(b: DownPaymentIn) -> dict:
    return goals.down_payment_plan(**b.model_dump())


@app.post("/api/goals/prepay-vs-invest")
def post_prepay(b: PrepayIn) -> dict:
    return goals.prepay_vs_invest(**b.model_dump())


@app.post("/api/goals/car")
def post_car(b: CarIn) -> dict:
    if b.opening_fee >= b.price:
        raise HTTPException(422, "opening_fee must be below the price")
    return goals.car_purchase(**b.model_dump())


@app.post("/api/goals/retirement")
def post_retirement(b: RetirementIn) -> dict:
    if not b.age < b.retire_age < b.life_expectancy:
        raise HTTPException(422, "Ages must satisfy age < retire_age < life_expectancy")
    return goals.retirement_plan(**b.model_dump())


@app.post("/api/goals/retirement/survival")
def post_survival(b: SurvivalIn) -> dict:
    return goals.retirement_survival(**b.model_dump(), seed=None)


@app.post("/api/goals/plan")
def post_plan(b: PlanIn) -> dict:
    return goals.plan_goals([g.model_dump() for g in b.goals], b.monthly_saving, b.current_savings,
                            b.monthly_expenses, b.income)
