"""Investor profile questionnaire and model-portfolio builder.

The questionnaire follows the logic of the suitability tests banks run under
MiFID II (horizon, objective, loss tolerance, experience, financial
situation), turns the answers into a risk profile from 1 (very conservative)
to 5 (aggressive) and maps that profile to a strategic allocation. Each sleeve
of the allocation is then filled with the cheapest suitable product of the
catalogue, according to the investor's preferences (funds or ETFs, index-only
or not).

The output is an educational model portfolio, not investment advice: every
number comes with the reason behind it so the user can judge and adjust it.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field

from .catalog import CATALOG, COMMODITIES, CRYPTO, EQUITY, FIXED_INCOME, FUND_KINDS, MONEY_MARKET, Instrument, find
from .labels import label as kind_label

# --------------------------------------------------------------------------- questionnaire
# Each question: id, type ("choice" or "number"), options as (value, score, label_en, label_es).
QUESTIONS: list[dict] = [
    {"id": "horizon", "type": "choice", "label_en": "When will you need most of this money?",
     "label_es": "¿Cuándo necesitarás la mayor parte de este dinero?",
     "options": [("lt3", 0, "In less than 3 years", "En menos de 3 años"),
                 ("3to5", 1, "In 3 to 5 years", "Entre 3 y 5 años"),
                 ("5to10", 2, "In 5 to 10 years", "Entre 5 y 10 años"),
                 ("10to20", 3, "In 10 to 20 years", "Entre 10 y 20 años"),
                 ("gt20", 4, "In more than 20 years", "En más de 20 años")]},
    {"id": "objective", "type": "choice", "label_en": "What is your main goal?",
     "label_es": "¿Cuál es tu objetivo principal?",
     "options": [("preserve", 0, "Keep what I have safe", "Conservar lo que tengo"),
                 ("income", 1, "Beat inflation with little volatility", "Ganar a la inflación con poca volatilidad"),
                 ("balanced", 2, "Grow steadily, accepting some ups and downs",
                  "Crecer de forma estable, aceptando altibajos"),
                 ("growth", 3, "Maximise long-term growth", "Maximizar el crecimiento a largo plazo")]},
    {"id": "reaction", "type": "choice",
     "label_en": "Your portfolio falls 25% in a few months. What do you do?",
     "label_es": "Tu cartera cae un 25 % en pocos meses. ¿Qué haces?",
     "options": [("sell_all", 0, "Sell everything", "Lo vendo todo"),
                 ("sell_part", 1, "Sell part of it", "Vendo una parte"),
                 ("hold", 2, "Nothing, I wait", "Nada, espero"),
                 ("buy", 3, "Buy more at lower prices", "Compro más, está barato")]},
    {"id": "max_loss", "type": "choice",
     "label_en": "What is the largest yearly loss you could live with?",
     "label_es": "¿Cuál es la mayor pérdida en un año que podrías soportar?",
     "options": [("5", 0, "5%", "5 %"), ("10", 1, "10%", "10 %"), ("20", 2, "20%", "20 %"),
                 ("35", 3, "35%", "35 %"), ("50", 4, "More than 35%", "Más de un 35 %")]},
    {"id": "experience", "type": "choice", "label_en": "What have you invested in before?",
     "label_es": "¿En qué has invertido antes?",
     "options": [("none", 0, "Nothing, only savings accounts", "Nada, solo cuentas de ahorro"),
                 ("funds", 1, "Funds or deposits", "Fondos o depósitos"),
                 ("markets", 2, "ETFs or shares for years", "ETFs o acciones durante años")]},
    {"id": "income", "type": "choice", "label_en": "How stable is your income?",
     "label_es": "¿Cómo de estables son tus ingresos?",
     "options": [("unstable", 0, "Variable or uncertain", "Variables o inciertos"),
                 ("stable", 1, "Stable", "Estables"),
                 ("very_stable", 2, "Very stable (e.g. permanent contract, civil servant)",
                  "Muy estables (contrato indefinido, funcionario...)")]},
    {"id": "monthly_expenses", "type": "number", "label_en": "Your monthly expenses",
     "label_es": "Tus gastos mensuales", "default": 1200},
    {"id": "liquid_savings", "type": "number", "label_en": "Money you have now, cash and investments",
     "label_es": "Dinero que tienes ahora, en cuenta e invertido", "default": 10000},
    {"id": "monthly_saving", "type": "number", "label_en": "How much can you invest each month",
     "label_es": "Cuánto puedes invertir cada mes", "default": 300},
    {"id": "vehicle", "type": "choice", "label_en": "Which products do you prefer?",
     "label_es": "¿Qué productos prefieres?",
     "options": [("funds", 0, "Index funds (tax-free switches in Spain)", "Fondos indexados (traspasos sin impuestos)"),
                 ("etfs", 0, "ETFs (lowest costs, traded on exchange)", "ETFs (costes mínimos, cotizan en bolsa)"),
                 ("any", 0, "Whatever is cheapest", "Lo más barato")]},
    {"id": "gold", "type": "choice", "label_en": "Include a small allocation to gold?",
     "label_es": "¿Incluir una pequeña parte en oro?",
     "options": [("yes", 0, "Yes", "Sí"), ("no", 0, "No", "No")]},
    {"id": "crypto", "type": "choice", "label_en": "Include a small allocation to bitcoin?",
     "label_es": "¿Incluir una pequeña parte en bitcoin?",
     "options": [("no", 0, "No", "No"), ("yes", 0, "Yes, up to 5%", "Sí, hasta un 5 %")]},
]
SCORED = ("horizon", "objective", "reaction", "max_loss", "experience", "income")
MAX_SCORE = sum(max(o[1] for o in q["options"]) for q in QUESTIONS if q["id"] in SCORED)

PROFILE_NAMES = {
    1: ("Very conservative", "Muy conservador"),
    2: ("Conservative", "Conservador"),
    3: ("Moderate", "Moderado"),
    4: ("Dynamic", "Dinámico"),
    5: ("Aggressive", "Agresivo"),
}
# Strategic allocation per profile: equity, fixed income, money market (gold is carved out of fixed income).
ALLOCATION = {
    1: {EQUITY: 0.15, FIXED_INCOME: 0.45, MONEY_MARKET: 0.40},
    2: {EQUITY: 0.35, FIXED_INCOME: 0.45, MONEY_MARKET: 0.20},
    3: {EQUITY: 0.55, FIXED_INCOME: 0.35, MONEY_MARKET: 0.10},
    4: {EQUITY: 0.75, FIXED_INCOME: 0.20, MONEY_MARKET: 0.05},
    5: {EQUITY: 0.90, FIXED_INCOME: 0.10, MONEY_MARKET: 0.00},
}
# A short horizon caps the profile whatever the risk appetite: there is no time to recover from a crash.
HORIZON_CAP = {"lt3": 1, "3to5": 2, "5to10": 4, "10to20": 5, "gt20": 5}
EMERGENCY_MONTHS = {"unstable": 9, "stable": 6, "very_stable": 3}

# Sleeves: name -> (asset class, region filter, category filter). Filled with the cheapest match.
SLEEVES = {
    "Global equity": (EQUITY, {"Global"}, {"Broad"}),
    "Emerging markets": (EQUITY, {"Emerging"}, {"Broad"}),
    "Small caps": (EQUITY, {"Global"}, {"Small cap"}),
    "Euro government bonds": (FIXED_INCOME, {"Eurozone", "Global"}, {"Govt"}),
    "Global bonds (EUR hedged)": (FIXED_INCOME, {"Global"}, {"Aggregate"}),
    "Short-term bonds": (FIXED_INCOME, {"Eurozone", "Europe"}, {"Short-term"}),
    "Money market": (MONEY_MARKET, {"Eurozone"}, {"Cash"}),
    "Gold": (COMMODITIES, {"n/a"}, {"Gold"}),
    "Bitcoin": (CRYPTO, {"n/a"}, {"Bitcoin"}),
}


SLEEVE_NAMES_ES = {
    "Global equity": "Renta variable global",
    "Emerging markets": "Mercados emergentes",
    "Small caps": "Pequeñas empresas",
    "Euro government bonds": "Deuda pública euro",
    "Global bonds (EUR hedged)": "Renta fija global (cubierta a euros)",
    "Short-term bonds": "Renta fija a corto plazo",
    "Money market": "Monetario",
    "Gold": "Oro",
    "Bitcoin": "Bitcoin",
}


@dataclass
class Position:
    sleeve: str
    weight: float
    symbol: str
    name: str
    kind: str
    ter: float
    reason: str
    label: str = ""
    kind_label: str = ""


@dataclass
class Recommendation:
    score: float                       # 0-100
    profile: int                       # 1-5
    profile_name: str
    allocation: dict[str, float]       # by asset class, sums to 1
    sleeves: dict[str, float]          # by sleeve, sums to 1
    positions: list[Position]
    reasons: list[str]
    warnings: list[str]
    emergency_target: float            # € that should stay liquid before investing
    investable_now: float              # € available to invest today after the emergency fund
    weighted_ter: float
    equity_bounds: tuple[float, float]  # range the optimiser may use for this profile
    notes: list[str] = field(default_factory=list)
    lang: str = "es"

    def to_dict(self) -> dict:
        d = asdict(self)
        d["equity_bounds"] = list(self.equity_bounds)
        d["allocation_labels"] = {k: kind_label(k, self.lang) for k in self.allocation}
        d["suggestions"] = suggestions(self)
        d.pop("lang")
        return d


def suggestions(rec: Recommendation) -> dict[str, str]:
    """Product to buy for each asset class when the user holds none: the one with the largest weight."""
    out: dict[str, tuple[float, str]] = {}
    for p in rec.positions:
        inst = find(p.symbol)
        if inst is None:
            continue
        if p.weight > out.get(inst.asset_class, (0.0, ""))[0]:
            out[inst.asset_class] = (p.weight, p.symbol)
    return {k: v[1] for k, v in out.items()}


def _option(question_id: str, value: str):
    q = next(q for q in QUESTIONS if q["id"] == question_id)
    for opt in q["options"]:
        if opt[0] == value:
            return opt
    raise ValueError(f"Invalid answer {value!r} for {question_id!r}")


def score_answers(answers: dict) -> float:
    """Risk score from 0 to 100 (higher = more risk capacity and appetite)."""
    total = sum(_option(q, str(answers[q]))[1] for q in SCORED)
    return 100.0 * total / MAX_SCORE


def profile_from_score(score: float, horizon: str) -> int:
    raw = 1 + min(4, int(score // 20))
    return min(raw, HORIZON_CAP[horizon])


def _candidates(asset_class: str, regions: set[str], categories: set[str], vehicle: str) -> list[Instrument]:
    pool = [i for i in CATALOG if i.asset_class == asset_class and i.region in regions and i.category in categories
            and i.management == "Passive" and "us" not in i.tags and i.rate is None and i.kind != "Spot"]
    if asset_class == EQUITY and regions == {"Global"} and categories == {"Broad"}:
        # emerging markets get their own sleeve, so all-world indices would count them twice
        pool = [i for i in pool if not any(k in i.name for k in ("ACWI", "All-World"))]
    if vehicle == "funds":
        funds = [i for i in pool if i.kind in FUND_KINDS]
        pool = funds or pool          # gold, bitcoin and some bonds only exist as ETC / ETF
    elif vehicle == "etfs":
        listed = [i for i in pool if i.kind in ("ETF", "ETC", "ETN")]
        pool = listed or pool
    return sorted(pool, key=lambda i: (i.ter, i.symbol))


def _t(lang: str, en: str, es: str) -> str:
    return es if lang == "es" else en


def _eur(x: float, lang: str) -> str:
    s = f"{x:,.0f}"
    return (s.replace(",", ".") if lang == "es" else s) + " €"


def recommend(answers: dict, lang: str = "es") -> Recommendation:
    """Build an educational model portfolio from the questionnaire answers."""
    score = score_answers(answers)
    horizon = str(answers["horizon"])
    profile = profile_from_score(score, horizon)
    raw_profile = 1 + min(4, int(score // 20))
    reasons: list[str] = []
    warnings: list[str] = []
    notes: list[str] = []

    reasons.append(_t(lang, f"Your answers give a risk score of {score:.0f}/100.",
                      f"Tus respuestas dan una puntuación de riesgo de {score:.0f}/100."))
    if raw_profile > profile:
        reasons.append(_t(lang, "Your horizon is short, so the profile is lowered: a crash would leave no time to recover.",
                          "Tu plazo es corto, así que se rebaja el perfil: una caída no daría tiempo a recuperarse."))

    alloc = dict(ALLOCATION[profile])
    gold = 0.05 if str(answers.get("gold", "no")) == "yes" and profile >= 2 else 0.0
    crypto = 0.0
    if str(answers.get("crypto", "no")) == "yes":
        if profile >= 4:
            crypto = 0.05 if profile == 5 else 0.03
        else:
            warnings.append(_t(lang, "Bitcoin was left out: it does not fit a profile below Dynamic.",
                               "Se deja fuera el bitcoin: no encaja en un perfil por debajo de Dinámico."))
    if gold:
        alloc[FIXED_INCOME] -= gold
        alloc[COMMODITIES] = gold
    if crypto:
        alloc[EQUITY] -= crypto
        alloc[CRYPTO] = crypto

    eq = alloc[EQUITY]
    sleeves: dict[str, float] = {}
    if profile >= 4:
        sleeves["Global equity"], sleeves["Emerging markets"], sleeves["Small caps"] = eq * 0.78, eq * 0.12, eq * 0.10
    else:
        sleeves["Global equity"], sleeves["Emerging markets"] = eq * 0.88, eq * 0.12
    fi = alloc[FIXED_INCOME]
    if profile <= 2:
        sleeves["Short-term bonds"], sleeves["Euro government bonds"] = fi * 0.5, fi * 0.5
    else:
        sleeves["Euro government bonds"], sleeves["Global bonds (EUR hedged)"] = fi * 0.5, fi * 0.5
    if alloc.get(MONEY_MARKET, 0) > 0:
        sleeves["Money market"] = alloc[MONEY_MARKET]
    if gold:
        sleeves["Gold"] = gold
    if crypto:
        sleeves["Bitcoin"] = crypto
    sleeves = {k: round(v, 4) for k, v in sleeves.items() if v > 0}

    vehicle = str(answers.get("vehicle", "any"))
    positions = []
    for sleeve, weight in sleeves.items():
        ac, regions, cats = SLEEVES[sleeve]
        cands = _candidates(ac, regions, cats, vehicle)
        if not cands:
            continue
        pick = cands[0]
        why = _t(lang, f"cheapest {pick.kind.lower()} for this part (TER {pick.ter:.2%})",
                 f"el producto más barato para esta parte (TER {pick.ter * 100:.2f} %)")
        label = SLEEVE_NAMES_ES.get(sleeve, sleeve) if lang == "es" else sleeve
        positions.append(Position(sleeve, weight, pick.symbol, pick.name, pick.kind, pick.ter, why, label,
                                  kind_label(pick.kind, lang)))
    if vehicle == "funds" and any(p.kind not in FUND_KINDS for p in positions):
        notes.append(_t(lang, "Gold and bitcoin have no index fund, so they use an ETC/ETN (no tax-free switch).",
                        "El oro y el bitcoin no tienen fondo indexado: se usa un ETC/ETN (sin traspaso fiscal)."))

    expenses = float(answers.get("monthly_expenses") or 0)
    savings = float(answers.get("liquid_savings") or 0)
    months = EMERGENCY_MONTHS[str(answers["income"])]
    emergency = months * expenses
    investable = max(0.0, savings - emergency)
    e_txt, short_txt, inv_txt = _eur(emergency, lang), _eur(emergency - savings, lang), _eur(investable, lang)
    if savings < emergency:
        warnings.append(_t(
            lang, f"Build an emergency fund first: {months} months of expenses ({e_txt}) in a savings account or "
                  f"money market fund. You are {short_txt} short.",
            f"Primero crea un colchón de emergencia: {months} meses de gastos ({e_txt}) en una cuenta remunerada "
            f"o un monetario. Te faltan {short_txt}."))
    else:
        reasons.append(_t(lang, f"Keep {e_txt} ({months} months of expenses) as an emergency fund; {inv_txt} can be "
                                "invested.",
                          f"Deja {e_txt} ({months} meses de gastos) como colchón; puedes invertir {inv_txt}."))

    reasons.append(_t(lang, f"Profile {profile} keeps about {eq:.0%} in equities, spread worldwide to avoid depending "
                            "on one country.",
                      f"El perfil {profile} mantiene alrededor de un {eq * 100:.0f} % en renta variable, repartida por "
                      "todo el mundo para no depender de un solo país."))
    if alloc.get(FIXED_INCOME, 0) > 0:
        reasons.append(_t(lang, "Bonds cushion the falls of equities and give a more predictable return.",
                          "La renta fija amortigua las caídas de la renta variable y da una rentabilidad más "
                          "predecible."))
    weighted_ter = sum(p.weight * p.ter for p in positions)
    lo, hi = max(0.0, eq - 0.10), min(1.0, eq + 0.10)
    return Recommendation(round(score, 1), profile, _t(lang, *PROFILE_NAMES[profile]), alloc, sleeves, positions,
                          reasons, warnings, round(emergency, 2), round(investable, 2), weighted_ter, (lo, hi), notes,
                          lang)


def questions(lang: str = "es") -> list[dict]:
    """Questionnaire in a display-ready form for the web client."""
    out = []
    for q in QUESTIONS:
        item = {"id": q["id"], "type": q["type"], "label": q["label_es"] if lang == "es" else q["label_en"]}
        if q["type"] == "choice":
            item["options"] = [{"value": v, "label": es if lang == "es" else en} for v, _, en, es in q["options"]]
        else:
            item["default"] = q.get("default", 0)
        out.append(item)
    return out
