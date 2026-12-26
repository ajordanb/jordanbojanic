import type { Metric } from '@/api/forecast/model'

const units = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const money = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
})
const compact = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  maximumFractionDigits: 1,
})

export function formatValue(value: number, metric: Metric): string {
  return metric === 'revenue' ? money.format(value) : units.format(value)
}

/** Axis ticks: in full under 10,000, compact above (1,000 / 12K). */
export function formatTick(value: number, metric: Metric): string {
  const body = value >= 10_000 ? compact.format(value) : units.format(value)
  return metric === 'revenue' ? `$${body}` : body
}

export function formatRange(lower: number, upper: number, metric: Metric): string {
  return `${formatValue(lower, metric)} – ${formatValue(upper, metric)}`
}

const dayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const longDayFmt = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
})

/** API dates are plain YYYY-MM-DD; parse as UTC so they never shift a day. */
export function parseDay(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`)
}

export const formatDay = (iso: string) => dayFmt.format(parseDay(iso))
export const formatLongDay = (iso: string) => longDayFmt.format(parseDay(iso))

/** Clean axis ticks: 1/2/5 × 10^n steps, ~4 ticks from 0 to max. */
export function niceTicks(max: number, target = 4): Array<number> {
  if (max <= 0) return [0, 1]
  const raw = max / target
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw
  const ticks: Array<number> = []
  for (let v = 0; v <= max + step * 0.5; v += step) ticks.push(v)
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step)
  return ticks
}
