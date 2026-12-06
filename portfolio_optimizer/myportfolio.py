"""Analyse a real portfolio typed or imported by the user, without pandas (used by the web API).

A position is identified by a catalogue symbol or ISIN. Unknown products are classified from their name, and
cash accounts or deposits carry their own interest rate. Everything is in euros.
"""

from __future__ import annotations

from dataclasses import dataclass

from .assumptions import expected_return
from .catalog import CASH_KINDS, CATALOG, EQUITY, MONEY_MARKET, Instrument, find, is_isin
from .classify import guess_instrument
from .goals import future_value
from .labels import label
from .tax import spanish_savings_tax

DIMENSIONS = ("asset_class", "region", "management", "vehicle")


@dataclass
class Position:
    identifier: str = ""
    name: str = ""
    value: float = 0.0
    cost: float = 0.0          # 0 means unknown
    kind: str = ""             # "Account" / "Deposit" for cash, otherwise taken from the catalogue
    rate: float | None = None  # TAE for accounts and deposits


def cash_instrument(name: str, rate: float, kind: str = "Account") -> Instrument:
    """A remunerated account or deposit paying ``rate`` (TAE)."""
    kind = kind if kind in CASH_KINDS else "Account"
    return Instrument(name, name, kind, MONEY_MARKET, 0.0, "", "Eurozone", "Cash", "Passive", "XEON.DE",
                      rate=float(rate), short=name[:28])


def resolve(p: Position) -> tuple[Instrument, bool]:
    """Instrument for a position and whether it was found in the catalogue (False means guessed)."""
    if p.kind in CASH_KINDS or (not p.identifier and p.rate is not None):
        return cash_instrument(p.name or ("Depósito" if p.kind == "Deposit" else "Cuenta remunerada"),
                               p.rate or 0.0, p.kind or "Account"), True
    for key in (p.identifier, p.name):
        if key:
            inst = find(key.strip())
            if inst is not None:
                return inst, True
    if p.name:
        by_name = next((i for i in CATALOG if i.name.lower() == p.name.strip().lower()), None)
        if by_name is not None:
            return by_name, True
    ident = p.identifier.strip()
    guess = guess_instrument(ident or p.name, p.name or ident, isin=ident if is_isin(ident) else "")
    return guess, False


def _t(lang: str, es: str, en: str) -> str:
    return es if lang == "es" else en


def _eur(x: float, lang: str) -> str:
    s = f"{x:,.0f}"
    return (s.replace(",", ".") if lang == "es" else s) + " €"


def _breakdown(rows: list[tuple[Instrument, float]], dimension: str, lang: str) -> list[dict]:
    out: dict[str, float] = {}
    for inst, w in rows:
        if dimension == "asset_class":
            for cls, share in inst.exposures.items():
                out[cls] = out.get(cls, 0.0) + w * share
        elif dimension == "region":
            eq = inst.exposures.get(EQUITY, 0.0)
            if eq > 0:
                out[inst.region] = out.get(inst.region, 0.0) + w * eq
        elif dimension == "management":
            key = "Passive" if inst.kind in CASH_KINDS else inst.management
            out[key] = out.get(key, 0.0) + w
        else:
            out[inst.kind] = out.get(inst.kind, 0.0) + w
    total = sum(out.values())
    if dimension == "region" and total > 0:
        out = {k: v / total for k, v in out.items()}    # share of the equity sleeve
    return [{"key": k, "label": label(k, lang), "weight": round(v, 6)}
            for k, v in sorted(out.items(), key=lambda kv: -kv[1]) if v > 1e-9]


def analyse(positions: list[Position], lang: str = "es", monthly: float = 0.0) -> dict:
    items = [(p, *resolve(p)) for p in positions if p.value > 0]
    total = sum(p.value for p, _, _ in items)
    if total <= 0:
        raise ValueError("Add at least one position with a value above zero.")
    rows, weighted = [], []
    for p, inst, known in items:
        w = p.value / total
        gain = p.value - p.cost if p.cost > 0 else None
        er = expected_return(inst)
        weighted.append((inst, w))
        rows.append({
            "identifier": p.identifier or (inst.isin or inst.symbol if known and inst.kind not in CASH_KINDS else ""),
            "symbol": inst.symbol, "name": p.name or inst.name, "short": inst.short or inst.name,
            "kind": inst.kind, "kind_label": label(inst.kind, lang),
            "asset_class": inst.asset_class, "asset_class_label": label(inst.asset_class, lang),
            "region": inst.region, "region_label": label(inst.region, lang),
            "management": inst.management, "ter": inst.ter, "rate": inst.rate,
            "value": round(p.value, 2), "cost": round(p.cost, 2) if p.cost > 0 else None,
            "gain": round(gain, 2) if gain is not None else None,
            "gain_pct": round(gain / p.cost, 6) if gain is not None else None,
            "weight": round(w, 6), "expected_return": round(er, 6),
            "tax_free_switch": inst.tax_free_switch, "recognised": known,
        })
    with_cost = [r for r in rows if r["cost"]]
    cost = sum(r["cost"] for r in with_cost)
    gain = sum(r["gain"] for r in with_cost)
    # Selling everything today: gains and losses net out in the savings base.
    taxable = sum(r["gain"] for r in with_cost if r["kind"] not in CASH_KINDS)
    ter = sum(r["weight"] * r["ter"] for r in rows)
    er = sum(r["weight"] * r["expected_return"] for r in rows)
    breakdown = {d: _breakdown(weighted, d, lang) for d in DIMENSIONS}
    return {
        "total": round(total, 2),
        "cost": round(cost, 2) if with_cost else None,
        "gain": round(gain, 2) if with_cost else None,
        "gain_pct": round(gain / cost, 6) if with_cost and cost else None,
        "tax_if_sold": round(spanish_savings_tax(taxable), 2),
        "weighted_ter": round(ter, 6),
        "annual_fees": round(ter * total, 2),
        "expected_return": round(er, 6),
        "projection": [{"years": y, "value": round(future_value(total, monthly, er, y * 12), 2),
                        "contributed": round(total + monthly * 12 * y, 2)} for y in (5, 10, 20)],
        "positions": rows,
        "breakdown": breakdown,
        "insights": insights(rows, breakdown, ter, lang),
    }


def insights(rows: list[dict], breakdown: dict, ter: float, lang: str) -> list[dict]:
    """Plain-language observations, each with a tone: good, info or warn."""
    out: list[dict] = []

    def add(tone: str, es: str, en: str) -> None:
        out.append({"tone": tone, "text": _t(lang, es, en)})

    cls = {b["key"]: b["weight"] for b in breakdown["asset_class"]}
    region = {b["key"]: b["weight"] for b in breakdown["region"]}
    for r in rows:
        broad = r["region"] == "Global" and r["asset_class"] == EQUITY and "World" in r["name"] + r["short"]
        if r["weight"] > 0.4 and r["kind"] not in CASH_KINDS and not broad and r["asset_class"] == EQUITY:
            add("warn", f"{r['short']} pesa un {r['weight'] * 100:.0f} %: mucho riesgo en un solo producto que no es "
                        "un índice mundial.",
                f"{r['short']} is {r['weight'] * 100:.0f}% of the portfolio: a lot of risk in one product that is not "
                "a world index.")
        if not r["recognised"]:
            add("info", f"No encontramos {r['name'] or r['identifier']} en el catálogo; lo hemos clasificado por su "
                        f"nombre como {r['asset_class_label'].lower()}. Revísalo.",
                f"{r['name'] or r['identifier']} is not in the catalogue; it was classified as "
                f"{r['asset_class_label'].lower()} from its name. Check it.")
    if ter > 0.008:
        add("warn", f"El coste medio es del {ter * 100:.2f} % al año. Con fondos indexados podrías bajarlo por debajo "
                    "del 0,3 %, y a 20 años la diferencia es grande.",
            f"The average cost is {ter * 100:.2f}% a year. Index funds could bring it below 0.3%, which adds up a "
            "lot over 20 years.")
    elif ter < 0.003:
        add("good", "Tus costes son bajos: menos del 0,3 % al año.", "Your costs are low: under 0.3% a year.")
    if cls.get(MONEY_MARKET, 0) > 0.4:
        add("info", f"Tienes un {cls[MONEY_MARKET] * 100:.0f} % en liquidez o monetarios. Si no lo necesitas en los "
                    "próximos años, a largo plazo rentará poco más que la inflación.",
            f"{cls[MONEY_MARKET] * 100:.0f}% is in cash or money market funds. If you won't need it in the next few "
            "years, it will barely beat inflation over the long run.")
    if region.get("US", 0) > 0.75:
        add("info", f"El {region['US'] * 100:.0f} % de tus acciones son de EE. UU. Un índice mundial reparte más el "
                    "riesgo.",
            f"{region['US'] * 100:.0f}% of your equities are US. A world index spreads the risk more.")
    if cls.get(EQUITY, 0) > 0.95:
        add("info", "Casi todo está en renta variable: perfecto si tu plazo es largo, pero prepárate para caídas del "
                    "30-50 %.",
            "Almost everything is in equities: fine for a long horizon, but expect falls of 30-50%.")
    eq_holdings = [r for r in rows if r["asset_class"] == EQUITY]
    if len(eq_holdings) >= 6:
        add("info", f"Tienes {len(eq_holdings)} productos de renta variable. Muchos suelen solaparse; con 2 o 3 "
                    "indexados se consigue lo mismo de forma más simple.",
            f"You hold {len(eq_holdings)} equity products. Many usually overlap; 2 or 3 index funds do the same "
            "more simply.")
    return out


def primary_class(inst: Instrument) -> str:
    """Asset class that holds most of the product (a 60/40 fund counts as equity for trading)."""
    return max(inst.exposures.items(), key=lambda kv: kv[1])[0]


def rebalance(positions: list[Position], target: dict[str, float], suggestions: dict[str, str] | None = None,
              new_cash: float = 0.0, allow_sells: bool = False, lang: str = "es") -> dict:
    """Trades that move the portfolio towards a target allocation by asset class.

    ``target`` maps asset classes ("Equity", "Fixed income"...) to weights. Working by class rather than by product
    means you keep the products you already own: buys go to the largest one you hold in that class, or to
    ``suggestions[class]`` (a catalogue symbol) when you hold none. Without sells only the new cash is used, most
    underweight classes first, so nothing is sold and no tax is triggered. With sells the rebalance is exact and
    each taxable sale gets an IRPF estimate (funds can move by traspaso without tax).
    """
    if new_cash < 0 and not allow_sells:
        raise ValueError("A withdrawal needs sells to be allowed.")
    tw = sum(v for v in target.values() if v > 0)
    if tw <= 0:
        raise ValueError("The target needs at least one positive weight.")
    tgt = {k: max(0.0, v) / tw for k, v in target.items() if v > 0}
    held: list[tuple[Position, Instrument, str]] = []
    for p in positions:
        if p.value > 0:
            inst, _ = resolve(p)
            held.append((p, inst, primary_class(inst)))
    classes = list(dict.fromkeys([*tgt, *(c for _, _, c in held)]))
    current = {c: sum(p.value for p, _, pc in held if pc == c) for c in classes}
    total_after = sum(current.values()) + new_cash
    gap = {c: tgt.get(c, 0.0) * total_after - current[c] for c in classes}
    if allow_sells:
        trade = gap
    else:
        buys = {c: max(0.0, g) for c, g in gap.items()}
        need = sum(buys.values())
        if need > new_cash:
            trade = {c: b * new_cash / need for c, b in buys.items()} if need > 0 else buys
        else:
            trade = {c: buys[c] + (new_cash - need) * tgt.get(c, 0.0) for c in classes}

    orders = []
    for c in classes:
        amount = trade[c]
        in_class = [(p, i) for p, i, pc in held if pc == c]
        if amount > 0.005:
            if in_class:
                p, inst = max(in_class, key=lambda x: x[0].value)
            else:
                inst = find((suggestions or {}).get(c, "")) if suggestions else None
                p = None
            orders.append({"asset_class": c, "action": "buy", "amount": amount, "inst": inst, "pos": p})
        elif amount < -0.005:
            value_c = current[c]
            for p, inst in in_class:
                orders.append({"asset_class": c, "action": "sell", "amount": -amount * p.value / value_c,
                               "inst": inst, "pos": p})
    gains = []
    for o in orders:
        p = o["pos"]
        g = 0.0
        if o["action"] == "sell" and p is not None and p.cost > 0:
            g = o["amount"] * (1 - p.cost / p.value)
        o["gain"] = g
        gains.append(0.0 if o["inst"].tax_free_switch else g)
    total_tax = spanish_savings_tax(sum(gains))
    positive = sum(max(0.0, g) for g in gains)

    before_total = sum(current.values()) or 1.0
    after = {c: current[c] + trade[c] for c in classes}
    after_total = sum(after.values()) or 1.0

    def gap_of(w: dict[str, float]) -> float:
        return sum(abs(w.get(c, 0.0) - tgt.get(c, 0.0)) for c in classes) / 2

    return {
        "classes": [{"asset_class": c, "label": label(c, lang), "current": round(current[c], 2),
                     "current_weight": round(current[c] / before_total, 6), "target_weight": round(tgt.get(c, 0.0), 6),
                     "trade": round(trade[c], 2) + 0.0, "after_weight": round(after[c] / after_total, 6)}
                    for c in classes],
        "orders": [{"asset_class": o["asset_class"], "action": o["action"], "amount": round(o["amount"], 2),
                    "symbol": o["inst"].symbol if o["inst"] else None,
                    "name": (o["pos"].name if o["pos"] and o["pos"].name else
                             (o["inst"].short or o["inst"].name) if o["inst"] else label(o["asset_class"], lang)),
                    "kind": o["inst"].kind if o["inst"] else "",
                    "kind_label": label(o["inst"].kind, lang) if o["inst"] else "",
                    "new_product": o["pos"] is None,
                    "realised_gain": round(o["gain"], 2) + 0.0,
                    "tax": round(total_tax * max(0.0, g) / positive, 2) if positive else 0.0,
                    "tax_free_switch": bool(o["inst"] and o["inst"].tax_free_switch)}
                   for o, g in zip(orders, gains)],
        "total_tax": round(total_tax, 2),
        "gap_before": round(gap_of({c: v / before_total for c, v in current.items()}), 6),
        "gap_after": round(gap_of({c: v / after_total for c, v in after.items()}), 6),
        "buys": round(sum(max(0.0, t) for t in trade.values()), 2),
        "sells": round(sum(max(0.0, -t) for t in trade.values()), 2),
    }
