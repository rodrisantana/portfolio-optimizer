"""Read portfolio tables (CSV or Excel) without pandas, so the web API stays light.

Import is forgiving: column names are matched in Spanish or English
("ISIN", "Ticker", "Nombre", "Valor", "Importe", "Coste", "Peso"...), numbers
may use Spanish separators (1.234,56) and a currency sign, and a row may
describe a remunerated account or deposit with its interest rate.
"""

from __future__ import annotations

import csv
import io
import math
import re
import unicodedata

COLUMN_ALIASES = {
    "identifier": ["isin", "ticker", "symbol", "simbolo", "codigo", "code", "identificador", "identifier", "yahoo"],
    "name": ["name", "nombre", "producto", "fondo", "activo", "descripcion", "description", "instrumento", "asset"],
    "value": ["value", "valor", "importe", "valoracion", "valor de mercado", "market value", "saldo", "posicion",
              "importe actual", "valor actual", "amount", "balance"],
    "cost": ["cost", "coste", "coste de adquisicion", "cost basis", "invertido", "aportado", "importe invertido",
             "precio de compra total", "purchase cost"],
    "weight": ["weight", "peso", "porcentaje", "%", "peso %", "weight %", "asignacion"],
    "type": ["type", "tipo", "vehiculo", "vehicle", "kind"],
    "rate": ["rate", "tae", "tin", "interes", "tipo de interes", "interest", "rentabilidad"],
}
ACCOUNT_WORDS = {"account": "Account", "cuenta": "Account", "cuenta remunerada": "Account", "deposit": "Deposit",
                 "deposito": "Deposit", "plazo fijo": "Deposit"}
TEMPLATE = (
    "ISIN o ticker;Nombre;Tipo;Valor;Coste;TAE %\n"
    "IE00B4L5Y983;iShares Core MSCI World;ETF;12000;9500;\n"
    "IE00B03HD191;Vanguard Global Stock Index Fund;Fondo indexado;5000;4200;\n"
    "ES0119199000;Cobas Internacional FI;Fondo activo;2000;1800;\n"
    ";Cuenta remunerada de ejemplo;Cuenta remunerada;6000;6000;2,25\n"
)


def _norm(text: str) -> str:
    text = unicodedata.normalize("NFKD", str(text)).encode("ascii", "ignore").decode().lower().strip()
    return re.sub(r"\s+", " ", re.sub(r"[()\[\]€$:]", " ", text)).strip()


def to_number(value) -> float:
    """'1.234,56 €' -> 1234.56; '1,234.56' -> 1234.56; '12%' -> 12.0; blanks -> nan."""
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return float("nan")
    if isinstance(value, (int, float)):
        return float(value)
    s = re.sub(r"[^\d,.\-]", "", str(value))
    if not s or s in "-.,":
        return float("nan")
    if re.fullmatch(r"-?\d{1,3}(\.\d{3})+", s):        # 12.000 / 1.234.567: Spanish thousands
        return float(s.replace(".", ""))
    if re.fullmatch(r"-?\d{1,3}(,\d{3})+", s):         # 12,000 / 1,234,567: English thousands
        return float(s.replace(",", ""))
    if "," in s and "." in s:
        s = s.replace(".", "").replace(",", ".") if s.rfind(",") > s.rfind(".") else s.replace(",", "")
    elif "," in s:
        s = s.replace(".", "").replace(",", ".") if s.count(",") == 1 else s.replace(",", "")
    try:
        return float(s)
    except ValueError:
        return float("nan")


def _match_columns(columns) -> dict[str, str]:
    out: dict[str, str] = {}
    normed = {c: _norm(c) for c in columns}
    for field, aliases in COLUMN_ALIASES.items():
        for col, n in normed.items():
            if col in out.values():
                continue
            if n in aliases or any(n.startswith(a + " ") or n.endswith(" " + a) for a in aliases if len(a) > 2):
                out[field] = col
                break
    return out


def read_rows(content: bytes, filename: str = "") -> list[dict[str, object]]:
    """CSV (comma, semicolon or tab) or .xlsx into a list of {column: cell} dicts."""
    name = filename.lower()
    if name.endswith(".xls"):
        raise ValueError("Old .xls files are not supported: save it as .xlsx or CSV.")
    if name.endswith((".xlsx", ".xlsm")):
        from openpyxl import load_workbook

        ws = load_workbook(io.BytesIO(content), read_only=True, data_only=True).active
        rows = [list(r) for r in ws.iter_rows(values_only=True)]
        rows = [r for r in rows if any(c not in (None, "") for c in r)]
        if not rows:
            return []
        header = [str(c).strip() if c is not None else f"col{i}" for i, c in enumerate(rows[0])]
        return [dict(zip(header, r)) for r in rows[1:]]
    text = content.decode("utf-8-sig", errors="replace")
    first = text.splitlines()[0] if text else ""
    sep = max([";", ",", "\t"], key=first.count)
    return [dict(r) for r in csv.DictReader(io.StringIO(text), delimiter=sep)]


def _cell(row: dict, col: str | None) -> str:
    v = row.get(col) if col else None
    s = "" if v is None else str(v).strip()
    return "" if s.lower() == "nan" else s


def parse_rows(content: bytes, filename: str = "", total_if_weights: float = 10_000.0) -> list[dict]:
    """Normalised positions: identifier, name, kind, value, cost, rate.

    If the file only has weights, values are weight x ``total_if_weights``.
    """
    raw = read_rows(content, filename)
    cols = _match_columns(raw[0].keys() if raw else [])
    if "identifier" not in cols and "name" not in cols:
        raise ValueError("The file needs an ISIN / ticker column or a name column.")
    if "value" not in cols and "weight" not in cols:
        raise ValueError("The file needs a value (importe / valor) or a weight (peso) column.")
    out = []
    for r in raw:
        ident, name = _cell(r, cols.get("identifier")), _cell(r, cols.get("name"))
        if not ident and not name:
            continue
        value = to_number(r.get(cols["value"])) if "value" in cols else float("nan")
        if math.isnan(value) and "weight" in cols:
            w = to_number(r.get(cols["weight"]))
            value = (w / 100 if w > 1.0 else w) * total_if_weights if not math.isnan(w) else float("nan")
        cost = to_number(r.get(cols["cost"])) if "cost" in cols else float("nan")
        rate = to_number(r.get(cols["rate"])) if "rate" in cols else float("nan")
        kind_txt = _norm(_cell(r, cols.get("type")))
        kind = next((v for k, v in ACCOUNT_WORDS.items() if k in kind_txt), "")
        out.append({"identifier": ident, "name": name, "kind": kind,
                    "value": 0.0 if math.isnan(value) else value, "cost": 0.0 if math.isnan(cost) else cost,
                    "rate": None if math.isnan(rate) else (rate / 100 if rate > 0.5 else rate)})
    if not out:
        raise ValueError("No positions found in the file.")
    return out
