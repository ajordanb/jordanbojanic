import pandas as pd
import pytest
from fastapi import HTTPException

from app.forecast.model import ColumnMapping
from app.forecast.parsing import (
    MAX_FILE_BYTES,
    SINGLE_SERIES_NAME,
    detect_coarse_frequency,
    prepare,
    read_csv,
    suggest_mapping,
)
from tests.forecast.conftest import make_sales_csv


def test_suggests_columns_from_english_headers(sales_csv):
    s = suggest_mapping(read_csv(sales_csv))
    assert (s.date, s.product, s.quantity, s.revenue) == ("Date", "Product", "Qty", "Amount")


def test_suggests_columns_from_spanish_headers():
    raw = b"fecha;producto;cantidad;monto\n2025-01-01;Cafe;3;10.5\n2025-01-02;Cafe;4;14\n"
    s = suggest_mapping(read_csv(raw))
    assert (s.date, s.product, s.quantity, s.revenue) == ("fecha", "producto", "cantidad", "monto")


def test_suggests_by_content_when_headers_are_unhelpful():
    raw = b"a,b,c\n2025-01-01,Tea,3\n2025-01-02,Tea,5\n2025-01-03,Mug,1\n"
    s = suggest_mapping(read_csv(raw))
    assert (s.date, s.quantity, s.product) == ("a", "c", "b")


def test_rejects_oversized_file():
    with pytest.raises(HTTPException) as exc:
        read_csv(b"x" * (MAX_FILE_BYTES + 1))
    assert exc.value.status_code == 422


def test_rejects_single_column_file():
    with pytest.raises(HTTPException):
        read_csv(b"just_one\n1\n2\n")


def test_prepare_sums_duplicate_rows_and_parses_currency():
    raw = b'Date,Product,Qty,Amount\n2025-01-01,Tea,2,"$1,000.50"\n2025-01-01,Tea,3,$10\n2025-01-02,Tea,1,$5\n'
    df = read_csv(raw)
    p = prepare(df, ColumnMapping(date="Date", product="Product", quantity="Qty", revenue="Amount"))
    first = p.daily.iloc[0]
    assert first["units"] == 5
    assert first["revenue"] == pytest.approx(1010.50)
    assert p.rows_used == 3 and p.rows_dropped == 0


def test_prepare_drops_unreadable_rows():
    raw = b"Date,Qty\n2025-01-01,2\nnot a date,3\n2025-01-03,abc\n"
    p = prepare(read_csv(raw), ColumnMapping(date="Date", quantity="Qty"))
    assert p.rows_used == 1 and p.rows_dropped == 2
    assert set(p.daily["product"]) == {SINGLE_SERIES_NAME}


def test_prepare_reads_day_first_dates():
    raw = make_sales_csv(days=40, date_format="%d/%m/%Y")
    p = prepare(read_csv(raw), ColumnMapping(date="Date", product="Product", quantity="Qty"))
    assert p.rows_dropped == 0
    assert p.daily["ds"].min() == pd.Timestamp("2025-01-01")
    assert p.daily["ds"].max() == pd.Timestamp("2025-02-09")


def test_prepare_rejects_unknown_or_duplicate_columns(sales_csv):
    df = read_csv(sales_csv)
    with pytest.raises(HTTPException):
        prepare(df, ColumnMapping(date="Nope", quantity="Qty"))
    with pytest.raises(HTTPException):
        prepare(df, ColumnMapping(date="Date", quantity="Date"))


def test_detects_weekly_totals():
    dates = pd.date_range("2025-01-06", periods=20, freq="W-MON")
    daily = pd.DataFrame({"product": "x", "ds": dates, "units": 10.0})
    assert detect_coarse_frequency(daily) == "weekly"


def test_daily_data_is_not_flagged(sales_csv):
    p = prepare(read_csv(sales_csv), ColumnMapping(date="Date", product="Product", quantity="Qty"))
    assert detect_coarse_frequency(p.daily) is None
