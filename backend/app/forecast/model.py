from datetime import date
from typing import Literal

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


class CumulativeDemand(BaseModel):
    """Quantiles of total demand from the forecast start through each day.

    values[d][k] is quantile levels[k] of demand summed over days 1..d+1.
    Used for safety stock, reorder points and stockout risk.
    """
    levels: list[float]
    values: list[list[float]]


class MetricForecast(BaseModel):
    history: list[SeriesPoint]
    forecast: list[ForecastPoint]
    totals: list[HorizonTotal]
    cumulative: CumulativeDemand | None = None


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


class InventoryRow(BaseModel):
    """One product's stock plan, as calculated in the browser."""
    product: str
    on_hand: float | None = None
    on_order: float = 0
    lead_time_days: int
    pack_size: int = 1
    status: Literal["now", "soon", "ok", "unknown"]
    days_of_cover: int | None = None
    reorder_point: float
    safety_stock: float
    stockout_risk: str = Field(max_length=20, description="Already formatted, e.g. 'over 95%'")
    suggested_order: float | None = None
    order_up_to: float | None = None


class InventorySummary(BaseModel):
    service_level: float = Field(ge=0.5, le=0.999)
    review_days: int = Field(ge=0, le=31)
    demand_change_pct: float = Field(ge=-100, le=500)
    extra_lead_days: int = Field(ge=0, le=60)
    rows: list[InventoryRow]


class ReportRequest(ForecastResult):
    """A forecast from POST /forecast, plus an optional stock plan for the report."""
    inventory: InventorySummary | None = None
