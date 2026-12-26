import re

import pytest
from fastapi.testclient import TestClient

from app.forecast.model import ColumnMapping
from app.forecast.parsing import read_csv
from app.forecast.report import render_report, report_filename
from app.forecast.service import run_forecast
from app.main import app
from tests.forecast.conftest import make_sales_csv

client = TestClient(app)
MAPPING = ColumnMapping(date="Date", product="Product", quantity="Qty", revenue="Amount")


@pytest.fixture(scope="module")
def result():
    return run_forecast(read_csv(make_sales_csv(days=90)), MAPPING)


def test_report_is_self_contained(result):
    html = render_report(result)
    assert html.startswith("<!DOCTYPE html>")
    # No external scripts, styles, fonts or images.
    assert not re.search(r'<script|<link|src="http|url\(http', html)
    # One summary table per metric, and a units + revenue chart per product.
    assert html.count("<svg viewBox") == 2 * len(result.products)
    for p in result.products:
        assert p.product in html


def test_report_escapes_product_names():
    raw = b'Date,Product,Qty\n' + b"".join(
        f'2025-01-{d:02d},"<script>alert(1)</script>",{d}\n'.encode() for d in range(1, 29)
    )
    html = render_report(run_forecast(read_csv(raw), ColumnMapping(date="Date", product="Product", quantity="Qty")))
    assert "<script>alert(1)</script>" not in html
    assert "&lt;script&gt;alert(1)&lt;/script&gt;" in html


def test_report_endpoint_returns_attachment(result):
    r = client.post("/forecast/report", json=result.model_dump(mode="json"))
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/html")
    assert r.headers["content-disposition"] == f'attachment; filename="{report_filename(result)}"'


def test_report_endpoint_rejects_oversized_payload(result):
    body = result.model_dump(mode="json")
    body["products"][0]["units"]["history"] *= 10
    r = client.post("/forecast/report", json=body)
    assert r.status_code == 422


def _inventory(products):
    return {
        "service_level": 0.95, "review_days": 7, "demand_change_pct": 20, "extra_lead_days": 2,
        "rows": [
            {"product": products[0], "on_hand": 150, "on_order": 0, "lead_time_days": 5, "pack_size": 12,
             "status": "now", "days_of_cover": 3, "reorder_point": 299, "safety_stock": 26,
             "stockout_risk": "over 95%", "suggested_order": 540, "order_up_to": 682},
            {"product": products[1], "lead_time_days": 5, "status": "unknown",
             "reorder_point": 120, "safety_stock": 10, "stockout_risk": "—"},
        ],
    }


def test_report_includes_stock_plan(result):
    body = result.model_dump(mode="json") | {"inventory": _inventory([p.product for p in result.products])}
    r = client.post("/forecast/report", json=body)
    assert r.status_code == 200
    html = r.text
    assert "Stock plan" in html and "Order now" in html and "No stock entered" in html
    assert "+20% demand, +2 days supplier delay" in html
    assert "packs of 12" in html


def test_report_without_inventory_has_no_stock_plan(result):
    html = client.post("/forecast/report", json=result.model_dump(mode="json")).text
    assert "Stock plan" not in html


def test_report_rejects_bad_inventory(result):
    inv = _inventory([p.product for p in result.products])
    inv["rows"][0]["status"] = "<b>bad</b>"
    r = client.post("/forecast/report", json=result.model_dump(mode="json") | {"inventory": inv})
    assert r.status_code == 422
