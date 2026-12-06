"""HTTP API for the web client (FastAPI, deployable as a Vercel Python function).

Only the light, offline parts of the engine are exposed here: the profile questionnaire, the model
portfolio, the catalogue, the life-goal calculators, the portfolio analysis and the optimiser lab. None of
them download market data (the lab reads the weekly price file shipped with the package), so responses
are fast and the function bundle stays small (FastAPI + NumPy).

Run locally:  uvicorn api.index:app --reload
"""

from __future__ import annotations

import base64
import binascii
import os
import sys
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from portfolio_optimizer import __version__, chat, goals, lab  # noqa: E402
from portfolio_optimizer.catalog import CATALOG, find  # noqa: E402
from portfolio_optimizer.myportfolio import Position as MyPosition  # noqa: E402
from portfolio_optimizer.myportfolio import analyse, rebalance  # noqa: E402
from portfolio_optimizer.profile import QUESTIONS, questions, recommend  # noqa: E402
from portfolio_optimizer.tabular import TEMPLATE, parse_rows  # noqa: E402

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


class HoldingIn(BaseModel):
    identifier: str = Field("", max_length=40)
    name: str = Field("", max_length=120)
    value: float = Field(ge=0, le=1e9)
    cost: float = Field(0.0, ge=0, le=1e9)
    kind: Literal["", "Account", "Deposit"] = ""
    rate: float | None = Field(None, ge=-0.05, le=0.5)


class AnalyseIn(BaseModel):
    positions: list[HoldingIn] = Field(min_length=1, max_length=100)
    monthly: float = Field(0.0, ge=0, le=1e7)
    lang: Lang = "es"


class RebalanceIn(BaseModel):
    positions: list[HoldingIn] = Field(min_length=1, max_length=100)
    target: dict[str, float]
    suggestions: dict[str, str] = Field(default_factory=dict)
    new_cash: float = Field(0.0, ge=-1e9, le=1e9)
    allow_sells: bool = False
    lang: Lang = "es"


class LabIn(BaseModel):
    positions: list[HoldingIn] = Field(min_length=1, max_length=20)
    strategies: list[Literal[lab.STRATEGIES]] = Field(  # type: ignore[valid-type]
        default_factory=lambda: ["min_variance", "max_sharpe", "equal_weight"], max_length=6)
    max_weight: float = Field(1.0, ge=0.05, le=1.0)
    start_year: int | None = Field(None, ge=2000, le=2100)
    rebalance: Literal[lab.REBALANCE] = "quarterly"  # type: ignore[valid-type]
    initial: float = Field(10_000.0, gt=0, le=1e8)
    monthly: float = Field(0.0, ge=0, le=1e6)
    cost_bps: float = Field(10.0, ge=0, le=200)
    walk_forward_years: float | None = Field(None, ge=1, le=10)
    lang: Lang = "es"


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=2000)


class ChatIn(BaseModel):
    messages: list[ChatMessage] = Field(min_length=1, max_length=30)
    page: str = Field("/", max_length=40)
    context: str = Field("", max_length=1500)
    lang: Lang = "es"


class ImportIn(BaseModel):
    filename: str = Field(max_length=200)
    content_base64: str = Field(max_length=2_800_000)  # about 2 MB of file


def _positions(items: list[HoldingIn]) -> list[MyPosition]:
    return [MyPosition(h.identifier.strip(), h.name.strip(), h.value, h.cost, h.kind, h.rate) for h in items]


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


@app.post("/api/portfolio/analyse")
def post_analyse(b: AnalyseIn) -> dict:
    try:
        return analyse(_positions(b.positions), b.lang, b.monthly)
    except ValueError as e:
        raise HTTPException(422, str(e)) from None


@app.post("/api/portfolio/rebalance")
def post_rebalance(b: RebalanceIn) -> dict:
    if len(b.target) > 10 or any(not 0 <= w <= 1 for w in b.target.values()):
        raise HTTPException(422, "target must map up to 10 asset classes to weights between 0 and 1")
    try:
        return rebalance(_positions(b.positions), b.target, b.suggestions, b.new_cash, b.allow_sells, b.lang)
    except ValueError as e:
        raise HTTPException(422, str(e)) from None


@app.post("/api/portfolio/import")
def post_import(b: ImportIn) -> dict:
    try:
        content = base64.b64decode(b.content_base64, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(422, "The file could not be decoded") from None
    try:
        rows = parse_rows(content, b.filename)
    except ValueError as e:
        raise HTTPException(422, str(e)) from None
    except Exception:
        raise HTTPException(422, "The file could not be read. Use CSV or .xlsx with a header row.") from None
    return {"positions": rows[:100], "truncated": len(rows) > 100}


@app.get("/api/portfolio/template")
def get_template() -> dict:
    return {"filename": "plantilla-cartera.csv", "content": TEMPLATE}


@app.post("/api/lab")
def post_lab(b: LabIn) -> dict:
    try:
        return lab.run(_positions(b.positions), b.lang, list(dict.fromkeys(b.strategies)), b.max_weight,
                       b.start_year, b.rebalance, b.initial, b.monthly, b.cost_bps, b.walk_forward_years)
    except ValueError as e:
        raise HTTPException(422, str(e)) from None


@app.get("/api/lab/info")
def get_lab_info() -> dict:
    m = lab.market()
    return {"updated": m.updated, "start": str(m.dates[0]), "products": len(m.series),
            "strategies": list(lab.STRATEGIES), "walk_forward": list(lab.WALK_FORWARD)}


@app.get("/api/chat/status")
def get_chat_status() -> dict:
    return {"enabled": chat.enabled(), "per_day": chat.LIMITER.per_visitor}


@app.post("/api/chat")
def post_chat(b: ChatIn, request: Request) -> dict:
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    ip = forwarded or request.headers.get("x-real-ip", "") or (request.client.host if request.client else "")
    try:
        return chat.ask([m.model_dump() for m in b.messages], b.lang, b.page, b.context, ip)
    except chat.ChatError as e:
        raise HTTPException(e.status, str(e)) from None
