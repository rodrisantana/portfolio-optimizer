import pytest

pytest.importorskip("fastapi")
pytest.importorskip("httpx")

from fastapi.testclient import TestClient  # noqa: E402

from api.index import app  # noqa: E402

client = TestClient(app)
ANSWERS = dict(horizon="10to20", objective="balanced", reaction="hold", max_loss="20", experience="funds",
               income="stable", monthly_expenses=1500, liquid_savings=20000, monthly_saving=400, vehicle="funds")


def test_health_and_questions():
    assert client.get("/api/health").json()["status"] == "ok"
    qs = client.get("/api/questions", params={"lang": "en"}).json()
    assert qs[0]["id"] == "horizon" and qs[0]["options"]
    assert client.get("/api/questions", params={"lang": "fr"}).status_code == 422


def test_recommend():
    r = client.post("/api/recommend", json={"answers": ANSWERS, "lang": "es"})
    assert r.status_code == 200
    body = r.json()
    assert 1 <= body["profile"] <= 5
    assert abs(sum(p["weight"] for p in body["positions"]) - 1) < 1e-3
    bad = client.post("/api/recommend", json={"answers": {**ANSWERS, "horizon": "never"}})
    assert bad.status_code == 422
    neg = client.post("/api/recommend", json={"answers": {**ANSWERS, "monthly_expenses": -5}})
    assert neg.status_code == 422


def test_instruments():
    hits = client.get("/api/instruments", params={"q": "world"}).json()
    assert hits and all("symbol" in h for h in hits)
    one = hits[0]["symbol"]
    assert client.get(f"/api/instruments/{one}").json()["symbol"] == one
    assert client.get("/api/instruments/NOPE123").status_code == 404


def test_goal_endpoints():
    m = client.post("/api/goals/mortgage", json={"principal": 200000, "years": 30, "fixed_rate": 0.03}).json()
    assert abs(m["first_payment"] - 843.21) < 0.01 and len(m["schedule"]) == 30
    a = client.post("/api/goals/affordability", json={"net_monthly_income": 2500, "savings": 40000}).json()
    assert a["max_price"] > 0
    assert client.post("/api/goals/down-payment", json={"price": 250000, "current_savings": 10000,
                                                        "monthly_saving": 800, "years": 5}).json()["monthly_needed"] > 0
    assert client.post("/api/goals/prepay-vs-invest", json={"balance": 150000, "annual_rate": 0.02, "years_left": 20,
                                                            "extra": 10000}).json()["better"] in ("prepay", "invest")
    assert client.post("/api/goals/car", json={"price": 20000}).json()["better"] in ("cash", "finance")
    assert client.post("/api/goals/car", json={"price": 1000, "opening_fee": 2000}).status_code == 422
    ret = client.post("/api/goals/retirement", json={"age": 30, "current_savings": 5000, "monthly_saving": 300,
                                                     "real_return": 0.04, "real_return_retired": 0.02})
    assert ret.status_code == 200 and ret.json()["capital_needed"] > 0
    assert client.post("/api/goals/retirement", json={"age": 70, "retire_age": 67, "current_savings": 0,
                                                      "monthly_saving": 0, "real_return": 0.04,
                                                      "real_return_retired": 0.02}).status_code == 422
    s = client.post("/api/goals/retirement/survival", json={"capital": 400000, "monthly_withdrawal": 1500,
                                                           "years": 30, "n_paths": 500}).json()
    assert 0 <= s["success_probability"] <= 1
    assert client.post("/api/goals/retirement/survival", json={"capital": 1, "monthly_withdrawal": 1, "years": 1,
                                                              "n_paths": 10**7}).status_code == 422
    plan = client.post("/api/goals/plan", json={"goals": [{"name": "Coche", "amount": 15000, "years": 3}],
                                                "monthly_saving": 600, "current_savings": 8000,
                                                "monthly_expenses": 1200}).json()
    assert plan["goals"][0]["name"] == "emergency_fund"
    assert client.post("/api/goals/emergency", json={"monthly_expenses": 1000}).json()["target"] == 6000


PORTFOLIO = [{"identifier": "EUNL.DE", "value": 10000, "cost": 8000},
             {"name": "Cuenta remunerada", "value": 5000, "kind": "Account", "rate": 0.02}]


def test_portfolio_endpoints():
    import base64

    a = client.post("/api/portfolio/analyse", json={"positions": PORTFOLIO, "monthly": 100}).json()
    assert a["total"] == 15000 and a["breakdown"]["asset_class"]
    assert client.post("/api/portfolio/analyse", json={"positions": []}).status_code == 422
    assert client.post("/api/portfolio/analyse", json={"positions": [{"value": 0}]}).status_code == 422
    rb = client.post("/api/portfolio/rebalance", json={"positions": PORTFOLIO, "target": {"Equity": 0.5,
                                                       "Money market": 0.5}, "new_cash": 1000}).json()
    assert rb["sells"] == 0
    assert client.post("/api/portfolio/rebalance", json={"positions": PORTFOLIO, "target": {"Equity": 2}}).status_code == 422
    tpl = client.get("/api/portfolio/template").json()
    imp = client.post("/api/portfolio/import", json={"filename": tpl["filename"],
                                                     "content_base64": base64.b64encode(tpl["content"].encode()).decode()})
    assert imp.status_code == 200 and len(imp.json()["positions"]) == 4
    assert client.post("/api/portfolio/import", json={"filename": "a.csv", "content_base64": "%%%"}).status_code == 422
    rec = client.post("/api/recommend", json={"answers": ANSWERS}).json()
    assert rec["allocation_labels"]["Equity"] == "Renta variable" and rec["suggestions"]["Equity"]


def test_lab_endpoints():
    info = client.get("/api/lab/info").json()
    assert info["products"] > 40 and "max_sharpe" in info["strategies"]
    body = {"positions": [{"identifier": "EUNL.DE", "value": 7000}, {"identifier": "SXRQ.DE", "value": 3000}],
            "strategies": ["min_variance", "max_sharpe"], "max_weight": 0.8, "monthly": 100}
    r = client.post("/api/lab", json=body)
    assert r.status_code == 200
    out = r.json()
    assert [p["id"] for p in out["portfolios"]] == ["current", "min_variance", "max_sharpe"]
    assert out["history"][0]["metrics"]["invested"] > 10_000
    assert client.post("/api/lab", json={**body, "strategies": ["magic"]}).status_code == 422
    one = {"positions": [{"identifier": "EUNL.DE", "value": 1}]}
    assert client.post("/api/lab", json=one).status_code == 422
