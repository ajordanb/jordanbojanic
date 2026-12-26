from fastapi.testclient import TestClient

from app.main import app

# No `with`: skip the lifespan, so these tests don't need MongoDB.
client = TestClient(app)


def test_columns_endpoint_suggests_mapping(sales_csv):
    r = client.post("/forecast/columns", files={"file": ("sales.csv", sales_csv, "text/csv")})
    assert r.status_code == 200
    body = r.json()
    assert body["suggested"] == {"date": "Date", "quantity": "Qty", "product": "Product", "revenue": "Amount"}
    assert len(body["sample_rows"]) == 5


def test_forecast_endpoint_returns_products(sales_csv):
    r = client.post(
        "/forecast",
        files={"file": ("sales.csv", sales_csv, "text/csv")},
        data={"date": "Date", "quantity": "Qty", "product": "Product"},
    )
    assert r.status_code == 200
    body = r.json()
    assert [p["product"] for p in body["products"]] == ["Coffee", "Bagel"]
    assert body["products"][0]["revenue"] is None


def test_forecast_endpoint_reports_bad_mapping(sales_csv):
    r = client.post(
        "/forecast",
        files={"file": ("sales.csv", sales_csv, "text/csv")},
        data={"date": "Nope", "quantity": "Qty"},
    )
    assert r.status_code == 422
