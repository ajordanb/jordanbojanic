import asyncio

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import HTMLResponse
from fastapi.concurrency import run_in_threadpool
from slowapi import Limiter
from slowapi.util import get_remote_address

from app.forecast.model import ColumnMapping, ColumnsPreview, ForecastResult, ReportRequest
from app.forecast.parsing import MAX_FILE_BYTES, preview_columns, read_csv
from app.forecast.report import render_report, report_filename
from app.forecast.service import HISTORY_DAYS_RETURNED, MAX_HORIZON, MAX_PRODUCTS, run_forecast

limiter = Limiter(key_func=get_remote_address)

forecast_router = APIRouter(tags=["Forecast"], prefix="/forecast")

# Prophet fits are CPU-bound; cap how many run at once on one instance.
MAX_CONCURRENT_FORECASTS = 2
_forecast_slots = asyncio.Semaphore(MAX_CONCURRENT_FORECASTS)


async def _read_upload(file: UploadFile) -> bytes:
    raw = await file.read(MAX_FILE_BYTES + 1)
    if len(raw) > MAX_FILE_BYTES:
        raise HTTPException(status_code=413, detail=f"File is larger than {MAX_FILE_BYTES // (1024 * 1024)} MB.")
    return raw


def _mapping_form(
    date: str = Form(..., description="Date column"),
    quantity: str = Form(..., description="Units sold column"),
    product: str | None = Form(None, description="Product column (omit for one combined series)"),
    revenue: str | None = Form(None, description="Optional revenue column"),
) -> ColumnMapping:
    return ColumnMapping(date=date, quantity=quantity, product=product or None, revenue=revenue or None)


@forecast_router.post("/columns", response_model=ColumnsPreview)
@limiter.limit("30/minute")
async def preview_upload_columns(
    request: Request,
    file: UploadFile = File(..., description="Sales history CSV"),
) -> ColumnsPreview:
    """Read the CSV header and first rows, and suggest which column is which."""
    df = await run_in_threadpool(read_csv, await _read_upload(file))
    return preview_columns(df)


@forecast_router.post("", response_model=ForecastResult)
@limiter.limit("10/minute")
async def create_forecast(
    request: Request,
    file: UploadFile = File(..., description="Sales history CSV"),
    mapping: ColumnMapping = Depends(_mapping_form),
) -> ForecastResult:
    """Forecast units (and revenue, if mapped) per product for 7, 14 and 31 days. Nothing is stored."""
    raw = await _read_upload(file)
    async with _forecast_slots:
        df = await run_in_threadpool(read_csv, raw)
        return await run_in_threadpool(run_forecast, df, mapping)


def _check_report_size(result: ForecastResult) -> None:
    """The body comes from the client: only accept what POST /forecast can produce."""
    series = [s for p in result.products for s in (p.units, p.revenue) if s]
    if (
        not result.products
        or len(result.products) > MAX_PRODUCTS
        or len(result.skipped) > 10_000
        or any(len(s.history) > HISTORY_DAYS_RETURNED or len(s.forecast) > MAX_HORIZON for s in series)
        or (isinstance(result, ReportRequest) and result.inventory and len(result.inventory.rows) > MAX_PRODUCTS)
        or any(
            s.cumulative and (len(s.cumulative.values) > MAX_HORIZON or len(s.cumulative.levels) > 50)
            for s in series
        )
    ):
        raise HTTPException(status_code=422, detail="That doesn't look like a forecast from this tool.")


@forecast_router.post("/report", response_class=HTMLResponse)
@limiter.limit("20/minute")
async def download_report(request: Request, result: ReportRequest) -> HTMLResponse:
    """Render a forecast (as returned by POST /forecast) into a self-contained HTML file."""
    _check_report_size(result)
    html = await run_in_threadpool(render_report, result)
    return HTMLResponse(
        content=html,
        headers={"Content-Disposition": f'attachment; filename="{report_filename(result)}"'},
    )
