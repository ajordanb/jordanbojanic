"""Per-product Prophet forecasts over 7, 14 and 31 day horizons."""
import logging
from datetime import timedelta

import numpy as np
import pandas as pd
from fastapi import HTTPException
from loguru import logger

from app.forecast.model import (
    ColumnMapping,
    CumulativeDemand,
    ForecastPoint,
    ForecastResult,
    HorizonTotal,
    MetricForecast,
    ProductForecast,
    SeriesPoint,
    SkippedProduct,
)
from app.forecast.parsing import PreparedData, detect_coarse_frequency, prepare

HORIZONS = (7, 14, 31)
MAX_HORIZON = max(HORIZONS)
MAX_PRODUCTS = 25
MIN_HISTORY_DAYS = 14
SHORT_HISTORY_DAYS = 60
YEARLY_SEASONALITY_DAYS = 730
HISTORY_DAYS_RETURNED = 180
INTERVAL_WIDTH = 0.8
UNCERTAINTY_SAMPLES = 500
# Quantile grid for cumulative demand; dense in the upper tail where service levels live.
CUMULATIVE_LEVELS = (0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 0.98, 0.99)

# Prophet/cmdstanpy log every fit at INFO; keep the API logs readable.
for _name in ("prophet", "cmdstanpy"):
    logging.getLogger(_name).setLevel(logging.WARNING)


def _series_for(daily: pd.DataFrame, product: str, column: str, end: pd.Timestamp) -> pd.Series:
    """Daily series from the product's first sale to the dataset's last date, gaps as 0."""
    rows = daily[daily["product"] == product].set_index("ds")[column]
    index = pd.date_range(rows.index.min(), end, freq="D")
    return rows.reindex(index, fill_value=0.0).fillna(0.0).astype(float)


def _flat_forecast(series: pd.Series, future: pd.DatetimeIndex) -> tuple[np.ndarray, np.ndarray]:
    """Fallback for series Prophet can't fit (e.g. constant): repeat the recent mean."""
    level = float(series.tail(28).mean())
    point = np.full(len(future), level)
    samples = np.tile(point[:, None], (1, UNCERTAINTY_SAMPLES))
    return point, samples


def _prophet_forecast(series: pd.Series, future: pd.DatetimeIndex) -> tuple[np.ndarray, np.ndarray]:
    from prophet import Prophet  # heavy import; only load when a forecast actually runs

    model = Prophet(
        interval_width=INTERVAL_WIDTH,
        uncertainty_samples=UNCERTAINTY_SAMPLES,
        weekly_seasonality=True,
        yearly_seasonality=len(series) >= YEARLY_SEASONALITY_DAYS,
        daily_seasonality=False,
    )
    model.fit(pd.DataFrame({"ds": series.index, "y": series.values}))
    future_df = pd.DataFrame({"ds": future})
    point = model.predict(future_df)["yhat"].to_numpy()
    samples = model.predictive_samples(future_df)["yhat"]  # shape: (days, samples)
    return point, samples


def _cumulative_quantiles(samples: np.ndarray) -> CumulativeDemand:
    cumulative = np.cumsum(samples, axis=0)  # (days, samples): demand through each day
    q = np.quantile(cumulative, CUMULATIVE_LEVELS, axis=1).T  # (days, levels)
    q = np.maximum.accumulate(q, axis=1)  # guard against float noise breaking monotonicity
    return CumulativeDemand(levels=list(CUMULATIVE_LEVELS), values=np.round(q, 2).tolist())


def forecast_series(series: pd.Series, with_cumulative: bool = False) -> MetricForecast:
    """Forecast one daily series MAX_HORIZON days past its last date."""
    future = pd.date_range(series.index.max() + timedelta(days=1), periods=MAX_HORIZON, freq="D")

    if series.nunique() <= 1:
        point, samples = _flat_forecast(series, future)
    else:
        point, samples = _prophet_forecast(series, future)

    # Sales can't be negative.
    point = np.clip(point, 0, None)
    samples = np.clip(samples, 0, None)

    lo_q, hi_q = (1 - INTERVAL_WIDTH) / 2, 1 - (1 - INTERVAL_WIDTH) / 2
    lower = np.quantile(samples, lo_q, axis=1)
    upper = np.quantile(samples, hi_q, axis=1)

    # Horizon totals use summed samples, so the range is a real interval for the total.
    totals = []
    for days in HORIZONS:
        summed = samples[:days].sum(axis=0)
        totals.append(HorizonTotal(
            days=days,
            value=round(float(point[:days].sum()), 2),
            lower=round(float(np.quantile(summed, lo_q)), 2),
            upper=round(float(np.quantile(summed, hi_q)), 2),
        ))

    history = series.tail(HISTORY_DAYS_RETURNED)
    return MetricForecast(
        history=[SeriesPoint(date=d.date(), value=round(float(v), 2)) for d, v in history.items()],
        forecast=[
            ForecastPoint(date=d.date(), value=round(float(p), 2), lower=round(float(lo), 2), upper=round(float(hi), 2))
            for d, p, lo, hi in zip(future, point, lower, upper)
        ],
        totals=totals,
        cumulative=_cumulative_quantiles(samples) if with_cumulative else None,
    )


def _product_warnings(units: pd.Series) -> list[str]:
    warnings = []
    days = len(units)
    if days < SHORT_HISTORY_DAYS:
        warnings.append(f"Only {days} days of history; treat this forecast as rough.")
    zero_share = float((units == 0).mean())
    if zero_share > 0.5:
        warnings.append(f"No sales on {zero_share:.0%} of days; daily numbers will be noisy, totals are more reliable.")
    return warnings


def build_forecast(prepared: PreparedData) -> ForecastResult:
    daily = prepared.daily
    end = daily["ds"].max()
    start = daily["ds"].min()

    coarse = detect_coarse_frequency(daily)
    if coarse:
        raise HTTPException(
            status_code=422,
            detail=(
                f"This looks like {coarse} totals. The forecast needs daily sales "
                "(one row per sale or per day), otherwise days between entries count as zero."
            ),
        )

    ranked = daily.groupby("product")["units"].sum().sort_values(ascending=False)
    products: list[ProductForecast] = []
    skipped: list[SkippedProduct] = []

    for rank, product in enumerate(ranked.index):
        if rank >= MAX_PRODUCTS:
            skipped.append(SkippedProduct(product=product, reason=f"Only the top {MAX_PRODUCTS} products by units are forecast."))
            continue

        units = _series_for(daily, product, "units", end)
        if len(units) < MIN_HISTORY_DAYS:
            skipped.append(SkippedProduct(product=product, reason=f"Needs at least {MIN_HISTORY_DAYS} days of history; has {len(units)}."))
            continue

        try:
            units_fc = forecast_series(units, with_cumulative=True)
            revenue_fc = None
            if prepared.has_revenue:
                revenue_fc = forecast_series(_series_for(daily, product, "revenue", end))
        except Exception as exc:  # one bad series shouldn't sink the whole upload
            logger.warning(f"Forecast failed for a product: {exc!r}")
            skipped.append(SkippedProduct(product=product, reason="The model couldn't fit this product's data."))
            continue

        products.append(ProductForecast(
            product=product,
            history_days=len(units),
            units=units_fc,
            revenue=revenue_fc,
            warnings=_product_warnings(units),
        ))

    if not products:
        raise HTTPException(status_code=422, detail="None of the products could be forecast. " + " ".join(
            sorted({s.reason for s in skipped})
        ))

    warnings = []
    if prepared.rows_dropped:
        warnings.append(f"{prepared.rows_dropped:,} row(s) were skipped because the date or quantity couldn't be read.")

    return ForecastResult(
        data_start=start.date(),
        data_end=end.date(),
        forecast_start=(end + timedelta(days=1)).date(),
        horizons=list(HORIZONS),
        rows_used=prepared.rows_used,
        rows_dropped=prepared.rows_dropped,
        products=products,
        skipped=skipped,
        warnings=warnings,
    )


def run_forecast(df: pd.DataFrame, mapping: ColumnMapping) -> ForecastResult:
    """CPU-bound entry point; call from a worker thread."""
    return build_forecast(prepare(df, mapping))
