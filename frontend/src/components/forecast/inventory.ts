/**
 * Inventory planning from forecast demand quantiles.
 *
 * Terms (all in units):
 * - lead time L: days from placing an order to receiving it
 * - review period R: days between the owner's ordering checks
 * - reorder point: stock level that covers lead-time demand at the chosen service level
 * - safety stock: reorder point minus expected lead-time demand
 * - order-up-to: stock that covers demand over L + R at the service level
 * - stock position: on hand + already on order
 */
import type { CumulativeDemand, ForecastPoint } from '@/api/forecast/model'

export const MAX_PLAN_DAYS = 31

export interface InventoryInputs {
  onHand: number | null
  onOrder: number
  leadTimeDays: number
  reviewDays: number
  /** Probability of not running out before a delivery, e.g. 0.95 */
  serviceLevel: number
  packSize: number
  minOrder: number
}

export interface Scenario {
  /** e.g. 20 for +20% demand, -15 for a slow month */
  demandChangePct: number
  extraLeadDays: number
}

export const BASE_SCENARIO: Scenario = { demandChangePct: 0, extraLeadDays: 0 }

export const DEFAULT_INPUTS: InventoryInputs = {
  onHand: null,
  onOrder: 0,
  leadTimeDays: 5,
  reviewDays: 7,
  serviceLevel: 0.95,
  packSize: 1,
  minOrder: 0,
}

export type StockStatus = 'now' | 'soon' | 'ok' | 'unknown'

/** A probability that may sit beyond the quantile grid ("over 95%"). */
export interface Bounded {
  value: number
  bound: 'at-least' | 'at-most' | null
}

export interface InventoryPlan {
  leadTimeDays: number
  protectionDays: number
  /** False when lead time + review period runs past the forecast */
  withinHorizon: boolean
  expectedLeadDemand: number
  safetyStock: number
  reorderPoint: number
  orderUpTo: number | null
  position: number | null
  /** Days until expected demand uses up the stock position; null if beyond the forecast */
  daysOfCover: number | null
  /** Chance of running out before an order placed today arrives */
  stockoutRisk: Bounded | null
  suggestedOrder: number | null
  status: StockStatus
}

/** Quantile p of cumulative demand through `day` (1-based), linear between grid levels. */
export function demandQuantile(cum: CumulativeDemand, day: number, p: number): number {
  const row = cum.values[day - 1]
  const { levels } = cum
  if (p <= levels[0]) return row[0]
  if (p >= levels[levels.length - 1]) return row[row.length - 1]
  const k = levels.findIndex((l) => l >= p)
  const t = (p - levels[k - 1]) / (levels[k] - levels[k - 1])
  return row[k - 1] + t * (row[k] - row[k - 1])
}

/** P(cumulative demand through `day` <= x), inverting the quantile grid. */
export function demandCdf(cum: CumulativeDemand, day: number, x: number): Bounded {
  const row = cum.values[day - 1]
  const { levels } = cum
  if (x < row[0]) return { value: levels[0], bound: 'at-most' }
  if (x >= row[row.length - 1]) return { value: levels[levels.length - 1], bound: 'at-least' }
  // Last grid point at or below x, so flat stretches (many zero-demand quantiles) resolve upward.
  let k = 0
  while (k + 1 < row.length && row[k + 1] <= x) k++
  if (k + 1 >= row.length || row[k + 1] === row[k]) return { value: levels[k], bound: null }
  const t = (x - row[k]) / (row[k + 1] - row[k])
  return { value: levels[k] + t * (levels[k + 1] - levels[k]), bound: null }
}

function expectedThrough(forecast: Array<ForecastPoint>, day: number): number {
  let sum = 0
  for (let i = 0; i < day; i++) sum += forecast[i].value
  return sum
}

function roundOrder(gap: number, packSize: number, minOrder: number): number {
  if (gap <= 0) return 0
  const pack = Math.max(1, packSize)
  const packs = Math.ceil(gap / pack) * pack
  return Math.max(packs, minOrder)
}

export function planInventory(
  forecast: Array<ForecastPoint>,
  cum: CumulativeDemand,
  inputs: InventoryInputs,
  scenario: Scenario = BASE_SCENARIO,
): InventoryPlan {
  const m = Math.max(0, 1 + scenario.demandChangePct / 100)
  const horizon = Math.min(cum.values.length, forecast.length, MAX_PLAN_DAYS)
  const lead = Math.min(Math.max(1, Math.round(inputs.leadTimeDays + scenario.extraLeadDays)), horizon)
  const review = Math.max(0, Math.round(inputs.reviewDays))
  const protectionDays = lead + review
  const withinHorizon = inputs.leadTimeDays + scenario.extraLeadDays <= horizon && protectionDays <= horizon

  const q = (day: number, p: number) => m * demandQuantile(cum, day, p)
  const expected = (day: number) => m * expectedThrough(forecast, day)

  const expectedLeadDemand = expected(lead)
  const reorderPoint = Math.ceil(q(lead, inputs.serviceLevel))
  const safetyStock = Math.max(0, reorderPoint - Math.round(expectedLeadDemand))
  const orderUpTo = protectionDays <= horizon ? Math.ceil(q(protectionDays, inputs.serviceLevel)) : null

  const base: InventoryPlan = {
    leadTimeDays: lead,
    protectionDays,
    withinHorizon,
    expectedLeadDemand,
    safetyStock,
    reorderPoint,
    orderUpTo,
    position: null,
    daysOfCover: null,
    stockoutRisk: null,
    suggestedOrder: null,
    status: 'unknown',
  }
  if (inputs.onHand === null) return base

  const position = Math.max(0, inputs.onHand) + Math.max(0, inputs.onOrder)

  let daysOfCover: number | null = null
  for (let d = 1; d <= horizon; d++) {
    if (expected(d) >= position) {
      daysOfCover = d
      break
    }
  }

  // Risk that lead-time demand exceeds what's on hand + on order.
  const cdf = m > 0 ? demandCdf(cum, lead, position / m) : { value: 1, bound: null }
  const stockoutRisk: Bounded = {
    value: 1 - cdf.value,
    bound: cdf.bound === 'at-least' ? 'at-most' : cdf.bound === 'at-most' ? 'at-least' : null,
  }

  let status: StockStatus = 'ok'
  if (position <= reorderPoint) status = 'now'
  else {
    for (let d = 1; d <= Math.min(review, horizon); d++) {
      if (position - expected(d) <= reorderPoint) {
        status = 'soon'
        break
      }
    }
  }

  const target = orderUpTo ?? reorderPoint
  const suggestedOrder = roundOrder(target - position, inputs.packSize, inputs.minOrder)

  return { ...base, position, daysOfCover, stockoutRisk, suggestedOrder, status }
}

/** Expected stock at the end of each day if an order of `orderQty` placed today arrives after the lead time. */
export function projectStock(
  forecast: Array<ForecastPoint>,
  plan: InventoryPlan,
  orderQty: number,
  scenario: Scenario = BASE_SCENARIO,
): Array<{ day: number; date: string; stock: number }> {
  if (plan.position === null) return []
  const m = Math.max(0, 1 + scenario.demandChangePct / 100)
  let stock = plan.position
  return forecast.map((p, i) => {
    const day = i + 1
    stock -= m * p.value
    if (day === plan.leadTimeDays) stock += orderQty
    return { day, date: p.date, stock: Math.max(0, stock) }
  })
}
