// Mirrors backend/app/forecast/model.py

export interface ColumnMapping {
  date: string
  quantity: string
  product: string | null
  revenue: string | null
}

export interface SuggestedMapping {
  date: string | null
  quantity: string | null
  product: string | null
  revenue: string | null
}

export interface ColumnsPreview {
  columns: Array<string>
  suggested: SuggestedMapping
  sample_rows: Array<Record<string, string>>
  row_count: number
}

export interface SeriesPoint {
  date: string
  value: number
}

export interface ForecastPoint {
  date: string
  value: number
  lower: number
  upper: number
}

export interface HorizonTotal {
  days: number
  value: number
  lower: number
  upper: number
}

/** values[d][k] = quantile levels[k] of total demand over days 1..d+1 */
export interface CumulativeDemand {
  levels: Array<number>
  values: Array<Array<number>>
}

export interface MetricForecast {
  history: Array<SeriesPoint>
  forecast: Array<ForecastPoint>
  totals: Array<HorizonTotal>
  cumulative: CumulativeDemand | null
}

export interface ProductForecast {
  product: string
  history_days: number
  units: MetricForecast
  revenue: MetricForecast | null
  warnings: Array<string>
}

export interface SkippedProduct {
  product: string
  reason: string
}

export interface ForecastResult {
  data_start: string
  data_end: string
  forecast_start: string
  horizons: Array<number>
  rows_used: number
  rows_dropped: number
  products: Array<ProductForecast>
  skipped: Array<SkippedProduct>
  warnings: Array<string>
}

export type Metric = 'units' | 'revenue'

export interface InventoryRow {
  product: string
  on_hand: number | null
  on_order: number
  lead_time_days: number
  pack_size: number
  status: 'now' | 'soon' | 'ok' | 'unknown'
  days_of_cover: number | null
  reorder_point: number
  safety_stock: number
  stockout_risk: string
  suggested_order: number | null
  order_up_to: number | null
}

export interface InventorySummary {
  service_level: number
  review_days: number
  demand_change_pct: number
  extra_lead_days: number
  rows: Array<InventoryRow>
}
