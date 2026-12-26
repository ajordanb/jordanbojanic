import numpy as np
import pandas as pd
import pytest


def make_sales_csv(days: int = 120, products: dict[str, float] | None = None, with_revenue: bool = True,
                   start: str = "2025-01-01", date_format: str = "%Y-%m-%d", sep: str = ",") -> bytes:
    """Synthetic daily sales with a weekly pattern; one row per product per day."""
    products = products or {"Coffee": 40.0, "Bagel": 15.0}
    rng = np.random.default_rng(7)
    dates = pd.date_range(start, periods=days, freq="D")
    rows = []
    for name, base in products.items():
        weekly = 1 + 0.3 * np.sin(2 * np.pi * dates.day_of_week / 7)
        qty = np.maximum(0, np.round(base * weekly + rng.normal(0, base * 0.1, days)))
        for d, q in zip(dates, qty):
            row = {"Date": d.strftime(date_format), "Product": name, "Qty": int(q)}
            if with_revenue:
                row["Amount"] = f"${q * 3.5:,.2f}"
            rows.append(row)
    return pd.DataFrame(rows).to_csv(index=False, sep=sep).encode()


@pytest.fixture
def sales_csv() -> bytes:
    return make_sales_csv()
