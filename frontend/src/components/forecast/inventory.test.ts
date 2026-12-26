import { describe, expect, it } from 'vitest'
import type { CumulativeDemand, ForecastPoint } from '@/api/forecast/model'
import { DEFAULT_INPUTS, demandCdf, demandQuantile, planInventory, projectStock } from './inventory'

const LEVELS = [0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 0.98, 0.99]
const DAYS = 31

function forecast(perDay: number): Array<ForecastPoint> {
  return Array.from({ length: DAYS }, (_, i) => ({
    date: `2026-01-${String(i + 1).padStart(2, '0')}`,
    value: perDay,
    lower: perDay,
    upper: perDay,
  }))
}

/** Exactly `perDay` every day: every quantile equals the mean. */
const certain: CumulativeDemand = {
  levels: LEVELS,
  values: Array.from({ length: DAYS }, (_, d) => LEVELS.map(() => 10 * (d + 1))),
}

/** Median 10/day; quantile p through day d = 10·d·(0.5 + p). */
const spread: CumulativeDemand = {
  levels: LEVELS,
  values: Array.from({ length: DAYS }, (_, d) => LEVELS.map((p) => 10 * (d + 1) * (0.5 + p))),
}

const inputs = { ...DEFAULT_INPUTS, leadTimeDays: 5, reviewDays: 7, serviceLevel: 0.95 }

describe('demand quantiles', () => {
  it('interpolates between grid levels', () => {
    expect(demandQuantile(spread, 5, 0.5)).toBeCloseTo(50)
    expect(demandQuantile(spread, 5, 0.97)).toBeCloseTo(50 * 1.47)
  })

  it('inverts to a probability, bounded outside the grid', () => {
    expect(demandCdf(spread, 5, 50).value).toBeCloseTo(0.5)
    expect(demandCdf(spread, 5, 0)).toEqual({ value: 0.05, bound: 'at-most' })
    expect(demandCdf(spread, 5, 1000)).toEqual({ value: 0.99, bound: 'at-least' })
  })
})

describe('planInventory', () => {
  it('with certain demand: no safety stock, reorder point = lead-time demand', () => {
    const plan = planInventory(forecast(10), certain, { ...inputs, onHand: 60 })
    expect(plan.reorderPoint).toBe(50)
    expect(plan.safetyStock).toBe(0)
    expect(plan.orderUpTo).toBe(120) // 12 days of protection
    expect(plan.daysOfCover).toBe(6)
    expect(plan.status).toBe('soon') // crosses the reorder point tomorrow
    expect(plan.suggestedOrder).toBe(60)
  })

  it('with uncertain demand: safety stock covers the service level', () => {
    const plan = planInventory(forecast(10), spread, { ...inputs, onHand: 50 })
    expect(plan.reorderPoint).toBe(73) // ceil(50 × 1.45)
    expect(plan.safetyStock).toBe(23)
    expect(plan.status).toBe('now')
    expect(plan.stockoutRisk?.value).toBeCloseTo(0.5) // 50 on hand = median lead-time demand
  })

  it('counts stock already on order', () => {
    const plan = planInventory(forecast(10), certain, { ...inputs, onHand: 20, onOrder: 110 })
    expect(plan.position).toBe(130)
    expect(plan.status).toBe('ok')
    expect(plan.suggestedOrder).toBe(0)
  })

  it('rounds orders up to packs and applies the minimum order', () => {
    const base = { ...inputs, onHand: 59 } // gap to 120 is 61
    expect(planInventory(forecast(10), certain, { ...base, packSize: 12 }).suggestedOrder).toBe(72)
    expect(planInventory(forecast(10), certain, { ...base, minOrder: 100 }).suggestedOrder).toBe(100)
  })

  it('scales with a demand scenario and longer lead time', () => {
    const plan = planInventory(forecast(10), spread, inputs, { demandChangePct: 20, extraLeadDays: 0 })
    expect(plan.reorderPoint).toBe(87) // ceil(72.5 × 1.2)
    const slower = planInventory(forecast(10), certain, inputs, { demandChangePct: 0, extraLeadDays: 3 })
    expect(slower.leadTimeDays).toBe(8)
    expect(slower.reorderPoint).toBe(80)
  })

  it('flags plans that run past the forecast', () => {
    const plan = planInventory(forecast(10), certain, { ...inputs, leadTimeDays: 25, reviewDays: 14 })
    expect(plan.withinHorizon).toBe(false)
    expect(plan.orderUpTo).toBeNull()
  })

  it('without stock on hand, still gives reorder point and safety stock', () => {
    const plan = planInventory(forecast(10), spread, inputs)
    expect(plan.status).toBe('unknown')
    expect(plan.reorderPoint).toBe(73)
    expect(plan.suggestedOrder).toBeNull()
  })

  it('reports near-certain stockouts as a bound', () => {
    const plan = planInventory(forecast(10), spread, { ...inputs, onHand: 0 })
    expect(plan.stockoutRisk).toEqual({ value: expect.closeTo(0.95), bound: 'at-least' })
  })
})

describe('projectStock', () => {
  it('draws down daily and adds the order on arrival', () => {
    const plan = planInventory(forecast(10), certain, { ...inputs, onHand: 60 })
    const path = projectStock(forecast(10), plan, 60)
    expect(path[0].stock).toBe(50)
    expect(path[4].stock).toBe(10 + 60) // day 5: delivery arrives
    expect(path[11].stock).toBe(0)
  })
})
