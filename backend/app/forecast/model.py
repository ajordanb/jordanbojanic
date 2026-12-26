from datetime import date

from pydantic import BaseModel, Field


class ColumnMapping(BaseModel):
    date: str = Field(description="Column holding the sale date")
    quantity: str = Field(description="Column holding units sold")
    product: str | None = Field(None, description="Column holding the product name; omit for a single series")
    revenue: str | None = Field(None, description="Optional column holding sale amount")


class SuggestedMapping(BaseModel):
    date: str | None = None
    quantity: str | None = None
    product: str | None = None
    revenue: str | None = None


class ColumnsPreview(BaseModel):
    columns: list[str]
    suggested: SuggestedMapping
    sample_rows: list[dict[str, str]]
    row_count: int


class SeriesPoint(BaseModel):
    date: date
    value: float


class ForecastPoint(BaseModel):
    date: date
    value: float
    lower: float
    upper: float


class HorizonTotal(BaseModel):
    days: int
    value: float
    lower: float
    upper: float


class MetricForecast(BaseModel):
    history: list[SeriesPoint]
    forecast: list[ForecastPoint]
    totals: list[HorizonTotal]


class ProductForecast(BaseModel):
    product: str
    history_days: int
    units: MetricForecast
    revenue: MetricForecast | None = None
    warnings: list[str] = []


class SkippedProduct(BaseModel):
    product: str
    reason: str


class ForecastResult(BaseModel):
    data_start: date
    data_end: date
    forecast_start: date
    horizons: list[int]
    rows_used: int
    rows_dropped: int
    products: list[ProductForecast]
    skipped: list[SkippedProduct]
    warnings: list[str]
