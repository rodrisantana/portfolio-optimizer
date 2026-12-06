import io

import pytest

from portfolio_optimizer.labels import label
from portfolio_optimizer.myportfolio import Position, analyse, primary_class, rebalance, resolve
from portfolio_optimizer.tabular import parse_rows, to_number

SAMPLE = [
    Position("IE00B4L5Y983", "iShares Core MSCI World", 12000, 9500),
    Position("IE00B03HD191", "", 5000, 4200),
    Position("", "Fondo raro de renta fija corto plazo", 3000, 3100),
    Position("", "Cuenta remunerada", 6000, 6000, "Account", 0.0225),
]


def test_resolve_catalogue_cash_and_guess():
    inst, known = resolve(SAMPLE[0])
    assert known and inst.kind == "ETF"
    cash, known = resolve(SAMPLE[3])
    assert known and cash.kind == "Account" and cash.rate == 0.0225
    guess, known = resolve(SAMPLE[2])
    assert not known and guess.asset_class == "Fixed income"


def test_analyse_totals_and_breakdown():
    a = analyse(SAMPLE, "es", monthly=200)
    assert a["total"] == 26000
    assert a["cost"] == 9500 + 4200 + 3100 + 6000
    assert a["gain"] == pytest.approx(2500 + 800 - 100)
    for dim, rows in a["breakdown"].items():
        assert sum(r["weight"] for r in rows) == pytest.approx(1.0, abs=1e-4), dim
    assert {r["label"] for r in a["breakdown"]["asset_class"]} >= {"Renta variable", "Renta fija", "Monetario"}
    assert a["projection"][0]["contributed"] == 26000 + 200 * 60
    assert any("No encontramos" in i["text"] for i in a["insights"])
    assert sum(p["weight"] for p in a["positions"]) == pytest.approx(1.0)


def test_tax_if_sold_nets_losses():
    a = analyse([Position("EUNL.DE", "", 10000, 6000), Position("VWCE.DE", "", 3000, 4000)], "en")
    assert a["tax_if_sold"] == pytest.approx(3000 * 0.19)


def test_analyse_needs_value():
    with pytest.raises(ValueError):
        analyse([Position("EUNL.DE", "", 0)])


def test_rebalance_only_new_cash_never_sells():
    target = {"Equity": 0.6, "Fixed income": 0.3, "Money market": 0.1}
    rb = rebalance(SAMPLE, target, {"Fixed income": "VGEA.DE"}, new_cash=3000)
    assert rb["sells"] == 0 and rb["total_tax"] == 0
    assert rb["buys"] == pytest.approx(3000)
    assert rb["gap_after"] < rb["gap_before"]
    buy_fi = next(o for o in rb["orders"] if o["asset_class"] == "Fixed income")
    assert not buy_fi["new_product"]  # keeps the bond fund already held


def test_rebalance_with_sells_is_exact_and_taxes_etf_gains():
    pos = [Position("EUNL.DE", "", 10000, 5000), Position("", "Cuenta", 0.01, 0, "Account", 0.02)]
    rb = rebalance(pos, {"Equity": 0.5, "Money market": 0.5}, allow_sells=True)
    assert rb["gap_after"] == pytest.approx(0, abs=1e-6)
    sell = next(o for o in rb["orders"] if o["action"] == "sell")
    assert sell["realised_gain"] == pytest.approx(sell["amount"] * 0.5, rel=1e-3)
    assert rb["total_tax"] == pytest.approx(sell["realised_gain"] * 0.19, rel=1e-3)
    fund = rebalance([Position("IE00B03HD191", "", 10000, 5000)], {"Equity": 0.5, "Fixed income": 0.5},
                     {"Fixed income": "VGEA.DE"}, allow_sells=True)
    assert fund["total_tax"] == 0  # traspaso


def test_rebalance_buys_suggested_product_for_missing_class():
    rb = rebalance([Position("EUNL.DE", "", 1000)], {"Equity": 0.9, "Commodities": 0.1}, {"Commodities": "4GLD.DE"},
                   new_cash=500)
    gold = next(o for o in rb["orders"] if o["asset_class"] == "Commodities")
    assert gold["symbol"] == "4GLD.DE" and gold["new_product"]
    with pytest.raises(ValueError):
        rebalance([Position("EUNL.DE", "", 1000)], {"Equity": 0}, new_cash=10)


def test_primary_class_and_labels():
    inst, _ = resolve(Position("EUNL.DE", "", 1))
    assert primary_class(inst) == "Equity"
    assert label("Index fund") == "Fondo indexado" and label("Index fund", "en") == "Index fund"


def test_parse_rows_csv_and_xlsx():
    csv = "ISIN;Nombre;Tipo;Valor;Coste;TAE %\nIE00B4L5Y983;World;ETF;1.234,56;1000;\n;Cuenta;Cuenta remunerada;500;500;2,5\n"
    rows = parse_rows(csv.encode(), "x.csv")
    assert rows[0]["value"] == pytest.approx(1234.56) and rows[1]["kind"] == "Account" and rows[1]["rate"] == 0.025
    openpyxl = pytest.importorskip("openpyxl")
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["Ticker", "Peso %"])
    ws.append(["EUNL.DE", 60])
    ws.append(["VGEA.DE", 40])
    buf = io.BytesIO()
    wb.save(buf)
    rows = parse_rows(buf.getvalue(), "x.xlsx", total_if_weights=1000)
    assert [r["value"] for r in rows] == [600, 400]
    with pytest.raises(ValueError):
        parse_rows(b"a;b\n1;2\n", "x.csv")
    with pytest.raises(ValueError):
        parse_rows(b"", "x.xls")
    assert to_number(None) != to_number(None)  # nan
