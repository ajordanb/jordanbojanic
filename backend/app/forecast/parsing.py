"""CSV reading, column detection and daily aggregation for the forecast tool."""
import csv
import io
import re
from dataclasses import dataclass

import pandas as pd
from fastapi import HTTPException

from app.forecast.model import ColumnMapping, ColumnsPreview, SuggestedMapping

MAX_FILE_BYTES = 5 * 1024 * 1024
MAX_ROWS = 100_000
SAMPLE_ROWS = 5
SINGLE_SERIES_NAME = "All sales"

# Lower-case name fragments, most specific first. Includes common Spanish headers.
_NAME_HINTS: dict[str, list[str]] = {
    "date": ["date", "fecha", "day", "dia", "día", "timestamp", "time", "ds"],
    "product": ["product", "producto", "item", "sku", "article", "articulo", "name", "nombre", "description", "descripcion"],
    "quantity": ["quantity", "qty", "units", "unidades", "cantidad", "sold", "count", "volume"],
    "revenue": ["revenue", "amount", "monto", "importe", "total", "sales", "ventas", "venta", "price", "precio", "subtotal"],
}


def _bad_request(message: str) -> HTTPException:
    return HTTPException(status_code=422, detail=message)


def read_csv(raw: bytes) -> pd.DataFrame:
    """Decode and parse an uploaded CSV into a string-typed DataFrame."""
    if len(raw) > MAX_FILE_BYTES:
        raise _bad_request(f"File is larger than {MAX_FILE_BYTES // (1024 * 1024)} MB.")
    if not raw.strip():
        raise _bad_request("File is empty.")

    for encoding in ("utf-8-sig", "latin-1"):
        try:
            text = raw.decode(encoding)
            break
        except UnicodeDecodeError:
            continue

    try:
        dialect = csv.Sniffer().sniff(text[:4096], delimiters=",;\t|")
        sep = dialect.delimiter
    except csv.Error:
        sep = ","

    try:
        df = pd.read_csv(io.StringIO(text), sep=sep, dtype=str, keep_default_na=False, nrows=MAX_ROWS + 1)
    except (pd.errors.ParserError, pd.errors.EmptyDataError) as exc:
        raise _bad_request(f"Couldn't read the file as CSV: {exc}") from exc

    if len(df) > MAX_ROWS:
        raise _bad_request(f"File has more than {MAX_ROWS:,} rows.")
    if df.empty or len(df.columns) < 2:
        raise _bad_request("The CSV needs a header row and at least two columns (a date and a quantity).")

    df.columns = [str(c).strip() for c in df.columns]
    return df


def _match_by_name(columns: list[str], role: str, taken: set[str]) -> str | None:
    lowered = {c: c.lower() for c in columns if c not in taken}
    for hint in _NAME_HINTS[role]:
        for col, low in lowered.items():
            if low == hint:
                return col
    for hint in _NAME_HINTS[role]:
        for col, low in lowered.items():
            if hint in low:
                return col
    return None


def _share_parsed(series: pd.Series, parser) -> float:
    sample = series[series.str.strip() != ""].head(200)
    if sample.empty:
        return 0.0
    return float(parser(sample).notna().mean())


def suggest_mapping(df: pd.DataFrame) -> SuggestedMapping:
    columns = list(df.columns)
    taken: set[str] = set()
    found: dict[str, str | None] = {}

    for role in ("date", "quantity", "revenue", "product"):
        col = _match_by_name(columns, role, taken)
        if col:
            taken.add(col)
        found[role] = col

    # Fall back to content when names don't help.
    if found["date"] is None:
        for col in columns:
            if col not in taken and _share_parsed(df[col], _parse_dates) > 0.9:
                found["date"] = col
                taken.add(col)
                break
    if found["quantity"] is None:
        for col in columns:
            if col not in taken and _share_parsed(df[col], _parse_numbers) > 0.9:
                found["quantity"] = col
                taken.add(col)
                break
    if found["product"] is None:
        for col in columns:
            if col not in taken and _share_parsed(df[col], _parse_numbers) < 0.5:
                found["product"] = col
                break

    return SuggestedMapping(**found)


def preview_columns(df: pd.DataFrame) -> ColumnsPreview:
    return ColumnsPreview(
        columns=list(df.columns),
        suggested=suggest_mapping(df),
        sample_rows=df.head(SAMPLE_ROWS).to_dict(orient="records"),
        row_count=len(df),
    )


def _parse_dates(values: pd.Series) -> pd.Series:
    """Parse dates with one format for the whole column (inferred, not per row),
    choosing day-first or month-first by whichever reads more rows."""
    cleaned = values.astype(str).str.strip()
    month_first = pd.to_datetime(cleaned, errors="coerce")
    day_first = pd.to_datetime(cleaned, errors="coerce", dayfirst=True)
    return day_first if day_first.notna().sum() > month_first.notna().sum() else month_first


_NON_NUMERIC = re.compile(r"[^\d.\-]")


def _parse_numbers(values: pd.Series) -> pd.Series:
    """Parse numbers, tolerating currency symbols, spaces and thousands commas."""
    cleaned = values.astype(str).str.strip().str.replace(",", "", regex=False)
    cleaned = cleaned.str.replace(_NON_NUMERIC, "", regex=True)
    return pd.to_numeric(cleaned, errors="coerce")


@dataclass
class PreparedData:
    daily: pd.DataFrame  # columns: product, ds, units, revenue (revenue may be NaN)
    rows_used: int
    rows_dropped: int
    has_revenue: bool


def prepare(df: pd.DataFrame, mapping: ColumnMapping) -> PreparedData:
    """Validate the mapping and aggregate rows to one row per product per day."""
    chosen = [c for c in (mapping.date, mapping.quantity, mapping.product, mapping.revenue) if c]
    missing = [c for c in chosen if c not in df.columns]
    if missing:
        raise _bad_request(f"Column(s) not found in the file: {', '.join(missing)}")
    if len(set(chosen)) != len(chosen):
        raise _bad_request("Each role needs a different column.")

    frame = pd.DataFrame({
        "ds": _parse_dates(df[mapping.date]).dt.normalize(),
        "units": _parse_numbers(df[mapping.quantity]),
        "product": df[mapping.product].astype(str).str.strip() if mapping.product else SINGLE_SERIES_NAME,
    })
    if mapping.revenue:
        frame["revenue"] = _parse_numbers(df[mapping.revenue])

    valid = frame["ds"].notna() & frame["units"].notna() & (frame["product"] != "")
    used = frame[valid]
    if used.empty:
        raise _bad_request("No rows had both a readable date and a numeric quantity. Check the column choices.")

    agg = {"units": "sum"}
    if mapping.revenue:
        agg["revenue"] = "sum"
    daily = used.groupby(["product", "ds"], as_index=False).agg(agg)
    if not mapping.revenue:
        daily["revenue"] = float("nan")

    return PreparedData(
        daily=daily,
        rows_used=int(valid.sum()),
        rows_dropped=int((~valid).sum()),
        has_revenue=mapping.revenue is not None,
    )


def detect_coarse_frequency(daily: pd.DataFrame) -> str | None:
    """Return 'weekly' or 'monthly' when the data looks pre-aggregated, else None."""
    dates = pd.Series(sorted(daily["ds"].unique()))
    if len(dates) < 3:
        return None
    median_gap = dates.diff().dropna().dt.days.median()
    if median_gap >= 26:
        return "monthly"
    if median_gap >= 6:
        return "weekly"
    return None
