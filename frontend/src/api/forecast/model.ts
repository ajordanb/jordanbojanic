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

export interface MetricForecast {
  history: Array<SeriesPoint>
  forecast: Array<ForecastPoint>
  totals: Array<HorizonTotal>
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
