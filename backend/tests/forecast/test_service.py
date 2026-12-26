import pandas as pd
import pytest
from fastapi import HTTPException

from app.forecast.model import ColumnMapping
from app.forecast.parsing import read_csv
from app.forecast.service import HORIZONS, MAX_HORIZON, forecast_series, run_forecast
from tests.forecast.conftest import make_sales_csv

MAPPING = ColumnMapping(date="Date", product="Product", quantity="Qty", revenue="Amount")


def test_forecast_shape_and_order(sales_csv):
    result = run_forecast(read_csv(sales_csv), MAPPING)

    assert [p.product for p in result.products] == ["Coffee", "Bagel"]  # ranked by units
    assert result.forecast_start == pd.Timestamp("2025-05-01").date()
    assert result.horizons == list(HORIZONS)

    coffee = result.products[0]
    assert len(coffee.units.forecast) == MAX_HORIZON
    assert coffee.units.forecast[0].date == result.forecast_start
    assert [t.days for t in coffee.units.totals] == list(HORIZONS)
    assert coffee.revenue is not None


def test_forecast_values_are_sane(sales_csv):
    coffee = run_forecast(read_csv(sales_csv), MAPPING).products[0]
    week = coffee.units.totals[0]
    # Base ~40/day with a weekly swing; a week should land near 280.
    assert 200 < week.value < 360
    assert week.lower <= week.value <= week.upper
    for point in coffee.units.forecast:
        assert point.value >= 0 and point.lower >= 0
        assert point.lower <= point.upper


def test_totals_grow_with_horizon(sales_csv):
    totals = run_forecast(read_csv(sales_csv), MAPPING).products[0].units.totals
    assert totals[0].value < totals[1].value < totals[2].value


def test_short_history_products_are_skipped_not_fatal():
    long = make_sales_csv(days=60, products={"Coffee": 40})
    short = make_sales_csv(days=5, products={"Scone": 10}, start="2025-02-25")
    raw = long + b"\n".join(short.splitlines()[1:]) + b"\n"
    result = run_forecast(read_csv(raw), MAPPING)
    assert [p.product for p in result.products] == ["Coffee"]
    assert result.skipped[0].product == "Scone"


def test_short_history_warning():
    result = run_forecast(read_csv(make_sales_csv(days=30)), MAPPING)
    assert any("rough" in w for w in result.products[0].warnings)


def test_constant_series_uses_flat_fallback():
    series = pd.Series(5.0, index=pd.date_range("2025-01-01", periods=30, freq="D"))
    fc = forecast_series(series)
    assert all(p.value == 5.0 for p in fc.forecast)
    assert fc.totals[0].value == 35.0


def test_weekly_totals_are_rejected():
    dates = pd.date_range("2025-01-06", periods=30, freq="W-MON")
    raw = pd.DataFrame({"Date": dates.strftime("%Y-%m-%d"), "Qty": 70}).to_csv(index=False).encode()
    with pytest.raises(HTTPException) as exc:
        run_forecast(read_csv(raw), ColumnMapping(date="Date", quantity="Qty"))
    assert "weekly" in exc.value.detail


def test_cumulative_demand_quantiles(sales_csv):
    coffee = run_forecast(read_csv(sales_csv), MAPPING).products[0]
    cum = coffee.units.cumulative
    assert cum is not None and coffee.revenue.cumulative is None  # units only
    assert len(cum.values) == MAX_HORIZON and all(len(row) == len(cum.levels) for row in cum.values)
    # Non-decreasing across levels (each day) and across days (each level).
    for row in cum.values:
        assert row == sorted(row)
    for k in range(len(cum.levels)):
        column = [row[k] for row in cum.values]
        assert column == sorted(column)
    # The median of 31-day demand sits inside the 31-day total's likely range.
    median_31 = cum.values[-1][cum.levels.index(0.5)]
    total_31 = coffee.units.totals[-1]
    assert total_31.lower <= median_31 <= total_31.upper
