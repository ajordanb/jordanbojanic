"""Self-contained HTML report: inline SVG charts and tables, no external assets."""
import math
from datetime import date, datetime, UTC
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, select_autoescape
from markupsafe import Markup, escape

from app.forecast.model import ForecastResult, MetricForecast, ReportRequest

# Same validated series color as the web chart (passes lightness, chroma and
# >= 3:1 contrast on the report's white surface).
SERIES = "#008f8f"
GRID = "#dbe5e5"
AXIS_TEXT = "#4f6363"
REPORT_HISTORY_DAYS = 90

WIDTH, HEIGHT = 720, 260
PAD_L, PAD_R, PAD_T, PAD_B = 56, 16, 16, 28
PLOT_W, PLOT_H = WIDTH - PAD_L - PAD_R, HEIGHT - PAD_T - PAD_B

_env = Environment(
    loader=FileSystemLoader(Path(__file__).parent / "templates"),
    autoescape=select_autoescape(["html"]),
    trim_blocks=True,
    lstrip_blocks=True,
)


def fmt_value(value: float, metric: str) -> str:
    return f"${value:,.0f}" if metric == "revenue" else f"{value:,.0f}"


def fmt_range(lower: float, upper: float, metric: str) -> str:
    return f"{fmt_value(lower, metric)} – {fmt_value(upper, metric)}"


def fmt_day(d: date) -> str:
    return d.strftime("%b %-d")


def fmt_long_day(d: date) -> str:
    return d.strftime("%a, %b %-d, %Y")


def _tick(value: float, metric: str) -> str:
    if value >= 10_000:
        body = f"{value / 1000:,.1f}".rstrip("0").rstrip(".") + "K"
    else:
        body = f"{value:,.0f}"
    return f"${body}" if metric == "revenue" else body


def _nice_ticks(max_value: float, target: int = 4) -> list[float]:
    if max_value <= 0:
        return [0, 1]
    raw = max_value / target
    power = 10 ** math.floor(math.log10(raw))
    step = next(m * power for m in (1, 2, 5, 10) if m * power >= raw)
    ticks = [0.0]
    while ticks[-1] < max_value:
        ticks.append(ticks[-1] + step)
    return ticks


def chart_svg(series: MetricForecast, metric: str, title: str) -> Markup:
    history = series.history[-REPORT_HISTORY_DAYS:]
    rows = [(p.date, p.value, None, None) for p in history] + [
        (p.date, p.value, p.lower, p.upper) for p in series.forecast
    ]
    n = len(rows)
    first_fc = len(history)
    top = _nice_ticks(max(max((r[3] or r[1]) for r in rows), 1))[-1]
    ticks = _nice_ticks(top)

    def x(i: int) -> float:
        return PAD_L + (i / (n - 1) if n > 1 else 0) * PLOT_W

    def y(v: float) -> float:
        return PAD_T + PLOT_H - (v / top) * PLOT_H

    def path(points: list[tuple[float, float]]) -> str:
        return "".join(f"{'L' if i else 'M'}{px:.1f},{py:.1f}" for i, (px, py) in enumerate(points))

    hist_d = path([(x(i), y(r[1])) for i, r in enumerate(rows[:first_fc])])
    fc_from = max(first_fc - 1, 0)
    fc_d = path([(x(fc_from + i), y(r[1])) for i, r in enumerate(rows[fc_from:])])
    band_idx = range(first_fc, n)
    band_d = (
        path([(x(i), y(rows[i][3])) for i in band_idx])
        + "".join(f"L{x(i):.1f},{y(rows[i][2]):.1f}" for i in reversed(band_idx))
        + "Z"
    )

    parts = [
        f'<svg viewBox="0 0 {WIDTH} {HEIGHT}" role="img" aria-label="{escape(title)}" '
        f'xmlns="http://www.w3.org/2000/svg" font-family="inherit" font-size="11">'
    ]
    for t in ticks:
        parts.append(f'<line x1="{PAD_L}" x2="{WIDTH - PAD_R}" y1="{y(t):.1f}" y2="{y(t):.1f}" stroke="{GRID}" stroke-width="1"/>')
        parts.append(f'<text x="{PAD_L - 8}" y="{y(t):.1f}" dy="0.32em" text-anchor="end" fill="{AXIS_TEXT}">{escape(_tick(t, metric))}</text>')

    step = max(1, round(n / 6))
    label_idx = sorted({i for i in range(0, n, step) if abs(i - first_fc) > step / 2} | {first_fc})
    for i in label_idx:
        parts.append(f'<text x="{x(i):.1f}" y="{HEIGHT - 8}" text-anchor="middle" fill="{AXIS_TEXT}">{escape(fmt_day(rows[i][0]))}</text>')

    if first_fc > 0:
        fx = x(first_fc)
        parts.append(f'<line x1="{fx:.1f}" x2="{fx:.1f}" y1="{PAD_T}" y2="{PAD_T + PLOT_H}" stroke="{AXIS_TEXT}" stroke-opacity="0.5" stroke-width="1"/>')
        parts.append(f'<text x="{fx + 6:.1f}" y="{PAD_T + 10}" fill="{AXIS_TEXT}">Forecast</text>')

    parts.append(f'<path d="{band_d}" fill="{SERIES}" fill-opacity="0.12"/>')
    parts.append(f'<path d="{hist_d}" fill="none" stroke="{SERIES}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>')
    parts.append(f'<path d="{fc_d}" fill="none" stroke="{SERIES}" stroke-width="2" stroke-dasharray="5 4" stroke-linejoin="round" stroke-linecap="round"/>')

    # Hover: one full-height hit column per day with a native tooltip.
    col_w = PLOT_W / max(n - 1, 1)
    for i, (d, v, lo, hi) in enumerate(rows):
        label = f"{fmt_long_day(d)} · {'Forecast' if lo is not None else 'Actual'}: {fmt_value(v, metric)}"
        if lo is not None:
            label += f" (likely {fmt_range(lo, hi, metric)})"
        parts.append(
            f'<rect class="hit" x="{x(i) - col_w / 2:.1f}" y="{PAD_T}" width="{col_w:.1f}" height="{PLOT_H}">'
            f"<title>{escape(label)}</title></rect>"
        )

    parts.append("</svg>")
    return Markup("".join(parts))


STATUS_LABELS = {"now": "Order now", "soon": "Order soon", "ok": "OK", "unknown": "No stock entered"}
# Fixed status palette (dataviz guide); always paired with an icon character and a label.
STATUS_MARKS = {"now": ("●", "#dc3c3d"), "soon": ("◐", "#fbb315"), "ok": ("✓", "#0aac23"), "unknown": ("–", AXIS_TEXT)}


def render_report(result: ForecastResult | ReportRequest) -> str:
    has_revenue = any(p.revenue for p in result.products)
    products = []
    for p in result.products:
        metrics = [("units", "Units sold", p.units)]
        if p.revenue:
            metrics.append(("revenue", "Revenue", p.revenue))
        products.append({
            "name": p.product,
            "history_days": p.history_days,
            "warnings": p.warnings,
            "metrics": [
                {
                    "key": key,
                    "label": label,
                    "series": series,
                    "chart": chart_svg(series, key, f"{label} per day · {p.product}"),
                }
                for key, label, series in metrics
            ],
        })

    template = _env.get_template("report.html")
    return template.render(
        result=result,
        products=products,
        has_revenue=has_revenue,
        generated=datetime.now(UTC).strftime("%b %-d, %Y"),
        series_color=SERIES,
        fmt_value=fmt_value,
        fmt_range=fmt_range,
        fmt_long_day=fmt_long_day,
        inventory=getattr(result, "inventory", None),
        status_labels=STATUS_LABELS,
        status_marks=STATUS_MARKS,
    )


def report_filename(result: ForecastResult) -> str:
    return f"sales-forecast-{result.forecast_start.isoformat()}.html"
