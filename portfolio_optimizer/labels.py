"""Display labels for catalogue codes (kinds, asset classes, regions, management) in Spanish and English."""

from __future__ import annotations

ES = {
    # kinds
    "ETF": "ETF", "ETC": "ETC", "ETN": "ETN", "Index fund": "Fondo indexado", "Active fund": "Fondo de gestión activa",
    "Pension plan": "Plan de pensiones", "Account": "Cuenta remunerada", "Deposit": "Depósito", "Stock": "Acción",
    "Spot": "Contado", "Custom": "Otro",
    # asset classes
    "Equity": "Renta variable", "Fixed income": "Renta fija", "Money market": "Monetario",
    "Commodities": "Materias primas", "Crypto": "Criptomonedas", "Mixed": "Mixto",
    # regions
    "Global": "Global", "US": "EE. UU.", "Europe": "Europa", "Eurozone": "Zona euro", "Emerging": "Emergentes",
    "Japan": "Japón", "n/a": "Sin región",
    # management
    "Passive": "Pasiva (indexada)", "Active": "Activa",
}
EN_OVERRIDES = {"Passive": "Passive (index)", "Active": "Active", "n/a": "No region", "Custom": "Other",
                "Account": "Savings account"}


def label(code: str, lang: str = "es") -> str:
    if lang == "es":
        return ES.get(code, code)
    return EN_OVERRIDES.get(code, code)
