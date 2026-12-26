import { useMemo } from 'react'
import { Info } from 'lucide-react'
import type { InventorySummary, ProductForecast } from '@/api/forecast/model'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { BASE_SCENARIO, DEFAULT_INPUTS, MAX_PLAN_DAYS, planInventory, projectStock } from './inventory'
import type { Bounded, InventoryInputs, InventoryPlan, Scenario } from './inventory'
import { StockChart } from './StockChart'
import { StockStatusBadge } from './StockStatusBadge'
import { formatValue } from './format'

export interface ProductStock {
  onHand: number | null
  onOrder: number
  leadTimeDays: number
  packSize: number
  minOrder: number
}

export interface InventoryState {
  serviceLevel: number
  reviewDays: number
  scenario: Scenario
  products: Record<string, ProductStock>
}

export function initialInventoryState(products: Array<ProductForecast>): InventoryState {
  return {
    serviceLevel: DEFAULT_INPUTS.serviceLevel,
    reviewDays: DEFAULT_INPUTS.reviewDays,
    scenario: BASE_SCENARIO,
    products: Object.fromEntries(
      products.map((p) => [
        p.product,
        {
          onHand: null,
          onOrder: 0,
          leadTimeDays: DEFAULT_INPUTS.leadTimeDays,
          packSize: 1,
          minOrder: 0,
        },
      ]),
    ),
  }
}

export function inputsFor(state: InventoryState, product: string): InventoryInputs {
  return { ...state.products[product], serviceLevel: state.serviceLevel, reviewDays: state.reviewDays }
}

/** Plans for every forecast product, base and scenario. */
export function usePlans(products: Array<ProductForecast>, state: InventoryState) {
  return useMemo(() => {
    const out: Record<string, { base: InventoryPlan; scenario: InventoryPlan }> = {}
    for (const p of products) {
      if (!p.units.cumulative) continue
      const inputs = inputsFor(state, p.product)
      out[p.product] = {
        base: planInventory(p.units.forecast, p.units.cumulative, inputs),
        scenario: planInventory(p.units.forecast, p.units.cumulative, inputs, state.scenario),
      }
    }
    return out
  }, [products, state])
}

/** The stock plan as sent to the report; null until some stock has been entered. */
export function inventorySummary(
  products: Array<ProductForecast>,
  state: InventoryState,
  plans: ReturnType<typeof usePlans>,
): InventorySummary | null {
  if (!products.some((p) => state.products[p.product].onHand !== null)) return null
  const scenarioOn = isScenarioActive(state.scenario)
  return {
    service_level: state.serviceLevel,
    review_days: state.reviewDays,
    demand_change_pct: state.scenario.demandChangePct,
    extra_lead_days: state.scenario.extraLeadDays,
    rows: products.flatMap((p) => {
      const pl = plans[p.product] as { base: InventoryPlan; scenario: InventoryPlan } | undefined
      if (!pl) return []
      const a = scenarioOn ? pl.scenario : pl.base
      const s = state.products[p.product]
      return [
        {
          product: p.product,
          on_hand: s.onHand,
          on_order: s.onOrder,
          lead_time_days: a.leadTimeDays,
          pack_size: s.packSize,
          status: a.status,
          days_of_cover: a.daysOfCover,
          reorder_point: a.reorderPoint,
          safety_stock: a.safetyStock,
          stockout_risk: formatRisk(a.stockoutRisk),
          suggested_order: a.suggestedOrder,
          order_up_to: a.orderUpTo,
        },
      ]
    }),
  }
}

export const isScenarioActive = (s: Scenario) => s.demandChangePct !== 0 || s.extraLeadDays !== 0

export function formatRisk(risk: Bounded | null): string {
  if (!risk) return '—'
  const pct = `${Math.round(risk.value * 100)}%`
  if (risk.bound === 'at-least') return `over ${pct}`
  if (risk.bound === 'at-most') return `under ${pct}`
  return pct
}

const SERVICE_LEVELS = [0.9, 0.95, 0.98, 0.99]

interface Props {
  products: Array<ProductForecast>
  selected: string
  onSelect: (product: string) => void
  state: InventoryState
  onChange: (state: InventoryState) => void
}

export function InventoryPlanner({ products, selected, onSelect, state, onChange }: Props) {
  const plans = usePlans(products, state)
  const scenarioOn = isScenarioActive(state.scenario)
  const product = products.find((p) => p.product === selected) ?? products[0]
  const plan = plans[product.product] as { base: InventoryPlan; scenario: InventoryPlan } | undefined
  if (!plan) return null

  const setProduct = (name: string, patch: Partial<ProductStock>) =>
    onChange({ ...state, products: { ...state.products, [name]: { ...state.products[name], ...patch } } })
  const setScenario = (patch: Partial<Scenario>) => onChange({ ...state, scenario: { ...state.scenario, ...patch } })

  const active = scenarioOn ? plan.scenario : plan.base
  const path = projectStock(product.units.forecast, active, active.suggestedOrder ?? 0, state.scenario)

  return (
    <div className="space-y-6">
      <div>
        <h3 className="font-semibold text-card-foreground">Stock planning</h3>
        <p className="text-sm text-muted-foreground">
          Enter what you have on hand to see when to reorder and how much. Units only; nothing is saved.
        </p>
      </div>

      {/* Settings and scenario: one row above everything they scope */}
      <div className="grid gap-4 rounded-2xl bg-background/60 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1.5">
          <Label htmlFor="service-level">Avoid running out</Label>
          <Select value={String(state.serviceLevel)} onValueChange={(v) => onChange({ ...state, serviceLevel: Number(v) })}>
            <SelectTrigger id="service-level" className="w-full bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SERVICE_LEVELS.map((l) => (
                <SelectItem key={l} value={String(l)}>
                  {Math.round(l * 100)}% of the time
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <NumberField
          id="review-days"
          label="Order every (days)"
          value={state.reviewDays}
          min={0}
          max={MAX_PLAN_DAYS}
          onChange={(v) => onChange({ ...state, reviewDays: v ?? 0 })}
        />
        <div className="space-y-1.5">
          <Label htmlFor="demand-change">
            Demand change <span className="tabular-nums text-muted-foreground">{signed(state.scenario.demandChangePct)}%</span>
          </Label>
          <input
            id="demand-change"
            type="range"
            min={-50}
            max={100}
            step={5}
            value={state.scenario.demandChangePct}
            onChange={(e) => setScenario({ demandChangePct: Number(e.target.value) })}
            className="w-full accent-primary"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="extra-lead">
            Supplier delay <span className="tabular-nums text-muted-foreground">+{state.scenario.extraLeadDays} days</span>
          </Label>
          <input
            id="extra-lead"
            type="range"
            min={0}
            max={14}
            step={1}
            value={state.scenario.extraLeadDays}
            onChange={(e) => setScenario({ extraLeadDays: Number(e.target.value) })}
            className="w-full accent-primary"
          />
        </div>
      </div>
      {scenarioOn && (
        <p className="text-sm text-muted-foreground">
          Showing the scenario ({signed(state.scenario.demandChangePct)}% demand, +{state.scenario.extraLeadDays} days lead time).{' '}
          <button className="underline underline-offset-4 hover:text-foreground" onClick={() => setScenario(BASE_SCENARIO)}>
            Reset
          </button>
        </p>
      )}

      <div className="rounded-xl bg-background/60 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead className="text-right">In stock</TableHead>
              <TableHead className="text-right">On order</TableHead>
              <TableHead className="text-right">Lead time (days)</TableHead>
              <TableHead className="text-right">Pack size</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Lasts</TableHead>
              <TableHead className="text-right">Reorder at</TableHead>
              <TableHead className="text-right">Order now</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {products.map((p) => {
              const s = state.products[p.product]
              const pl = plans[p.product] as { base: InventoryPlan; scenario: InventoryPlan } | undefined
              if (!pl) return null
              const a = scenarioOn ? pl.scenario : pl.base
              const isSelected = p.product === product.product
              return (
                <TableRow key={p.product} className={cn(isSelected && 'bg-primary/10')} aria-selected={isSelected}>
                  <TableCell>
                    <button className="font-medium text-left hover:underline underline-offset-4" onClick={() => onSelect(p.product)}>
                      {p.product}
                    </button>
                  </TableCell>
                  <TableCell className="text-right">
                    <CellInput label={`${p.product} in stock`} value={s.onHand} placeholder="—" onChange={(v) => setProduct(p.product, { onHand: v })} />
                  </TableCell>
                  <TableCell className="text-right">
                    <CellInput label={`${p.product} on order`} value={s.onOrder} onChange={(v) => setProduct(p.product, { onOrder: v ?? 0 })} />
                  </TableCell>
                  <TableCell className="text-right">
                    <CellInput
                      label={`${p.product} lead time`}
                      value={s.leadTimeDays}
                      min={1}
                      max={MAX_PLAN_DAYS}
                      onChange={(v) => setProduct(p.product, { leadTimeDays: Math.max(1, v ?? 1) })}
                    />
                  </TableCell>
                  <TableCell className="text-right">
                    <CellInput label={`${p.product} pack size`} value={s.packSize} min={1} onChange={(v) => setProduct(p.product, { packSize: Math.max(1, v ?? 1) })} />
                  </TableCell>
                  <TableCell>
                    <StockStatusBadge status={a.status} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{lasts(a)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatValue(a.reorderPoint, 'units')}</TableCell>
                  <TableCell className="text-right tabular-nums font-medium">
                    {a.status === 'now' || a.status === 'soon' ? formatValue(a.suggestedOrder ?? 0, 'units') : '—'}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>

      {/* Detail for the selected product */}
      <div className="space-y-4">
        <h4 className="text-sm font-medium text-card-foreground">{product.product}</h4>
        {!active.withinHorizon && (
          <p className="flex gap-2 text-sm text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            Lead time plus the ordering interval runs past the {MAX_PLAN_DAYS}-day forecast, so the order amount is only a guide.
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Tile label="Reorder point" value={formatValue(active.reorderPoint, 'units')} base={scenarioOn ? formatValue(plan.base.reorderPoint, 'units') : null}
            note={`Covers ${active.leadTimeDays} days of lead time`} />
          <Tile label="Safety stock" value={formatValue(active.safetyStock, 'units')} base={scenarioOn ? formatValue(plan.base.safetyStock, 'units') : null}
            note={`Extra for ${Math.round(state.serviceLevel * 100)}% coverage`} />
          <Tile label="Risk of running out" value={formatRisk(active.stockoutRisk)} base={scenarioOn ? formatRisk(plan.base.stockoutRisk) : null}
            note="Before an order placed today arrives" />
          <Tile
            label="Order now"
            value={active.suggestedOrder === null ? '—' : formatValue(active.suggestedOrder, 'units')}
            base={scenarioOn && plan.base.suggestedOrder !== null ? formatValue(plan.base.suggestedOrder, 'units') : null}
            note={active.orderUpTo !== null ? `Brings stock to ${formatValue(active.orderUpTo, 'units')}` : 'Enter stock to see'}
          />
        </div>
        {active.position !== null ? (
          <StockChart
            path={path}
            plan={active}
            orderQty={active.suggestedOrder ?? 0}
            title={`Expected stock · ${product.product}${scenarioOn ? ' (scenario)' : ''}`}
          />
        ) : (
          <p className="text-sm text-muted-foreground">Enter how many you have in stock to see the stock projection.</p>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        Based on your sales, which can understate demand on days you sold out. Safety stock comes from the forecast's own uncertainty
        over the lead time, not a fixed formula.
      </p>
    </div>
  )
}

function signed(n: number) {
  return n > 0 ? `+${n}` : String(n)
}

function lasts(plan: InventoryPlan) {
  if (plan.position === null) return '—'
  if (plan.daysOfCover === null) return `${MAX_PLAN_DAYS}+ days`
  return `${plan.daysOfCover} day${plan.daysOfCover === 1 ? '' : 's'}`
}

function Tile({ label, value, base, note }: { label: string; value: string; base: string | null; note: string }) {
  return (
    <div className="rounded-2xl bg-background/60 p-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-foreground">{value}</p>
      {base !== null && <p className="text-xs text-muted-foreground">Without scenario: {base}</p>}
      <p className="text-xs text-muted-foreground">{note}</p>
    </div>
  )
}

function parse(raw: string): number | null {
  if (raw.trim() === '') return null
  const n = Number(raw)
  return Number.isFinite(n) ? Math.max(0, n) : null
}

interface CellInputProps {
  label: string
  value: number | null
  onChange: (v: number | null) => void
  min?: number
  max?: number
  placeholder?: string
}

function CellInput({ label, value, onChange, min = 0, max, placeholder }: CellInputProps) {
  return (
    <input
      type="number"
      inputMode="numeric"
      aria-label={label}
      min={min}
      max={max}
      value={value ?? ''}
      placeholder={placeholder}
      onChange={(e) => onChange(parse(e.target.value))}
      className="w-20 rounded-md border border-border/60 bg-card px-2 py-1 text-right text-sm tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    />
  )
}

function NumberField({ id, label, value, onChange, min, max }: { id: string; label: string; value: number; onChange: (v: number | null) => void; min?: number; max?: number }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(parse(e.target.value))}
        className="h-9 w-full rounded-md border border-border/60 bg-card px-3 text-sm tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
    </div>
  )
}
