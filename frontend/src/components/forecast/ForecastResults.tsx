import { useState } from 'react'
import { AlertTriangle, Download, Loader2, RotateCcw } from 'lucide-react'
import type { ForecastResult, Metric, MetricForecast } from '@/api/forecast/model'
import { useDownloadReport } from '@/api/forecast/forecastApi'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { ForecastChart } from './ForecastChart'
import { InventoryPlanner, initialInventoryState, inventorySummary, usePlans } from './InventoryPlanner'
import type { InventoryState } from './InventoryPlanner'
import { formatLongDay, formatRange, formatValue } from './format'

interface Props {
  result: ForecastResult
  onReset: () => void
}

export function ForecastResults({ result, onReset }: Props) {
  const [productName, setProductName] = useState(result.products[0].product)
  const [metric, setMetric] = useState<Metric>('units')
  const [showDaily, setShowDaily] = useState(false)
  const downloadReport = useDownloadReport()
  const [inventory, setInventory] = useState<InventoryState>(() => initialInventoryState(result.products))
  const plans = usePlans(result.products, inventory)

  const hasRevenue = result.products.some((p) => p.revenue)
  const product = result.products.find((p) => p.product === productName) ?? result.products[0]
  const series: MetricForecast = (metric === 'revenue' && product.revenue) || product.units
  const metricLabel = metric === 'revenue' ? 'Revenue' : 'Units sold'

  return (
    <div className="space-y-8">
      {/* Header + filters, one row above everything they scope */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold text-card-foreground">Your forecast</h2>
            <p className="text-sm text-muted-foreground">
              Based on sales from {formatLongDay(result.data_start)} to {formatLongDay(result.data_end)}. Forecast starts{' '}
              {formatLongDay(result.forecast_start)}.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => downloadReport.mutate({ result, inventory: inventorySummary(result.products, inventory, plans) })} disabled={downloadReport.isPending}>
              {downloadReport.isPending ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
              Download report
            </Button>
            <Button variant="ghost" size="sm" onClick={onReset}>
              <RotateCcw className="size-4" />
              New file
            </Button>
          </div>
        </div>
        {downloadReport.error && (
          <p role="alert" className="text-sm text-destructive">
            {downloadReport.error.message}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          {result.products.length > 1 && (
            <Select value={product.product} onValueChange={setProductName}>
              <SelectTrigger className="w-56 bg-background/60" aria-label="Product">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {result.products.map((p) => (
                  <SelectItem key={p.product} value={p.product}>
                    {p.product}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {hasRevenue && (
            <div role="radiogroup" aria-label="Metric" className="inline-flex rounded-lg bg-background/60 p-1">
              {(['units', 'revenue'] as const).map((m) => (
                <button
                  key={m}
                  role="radio"
                  aria-checked={metric === m}
                  onClick={() => setMetric(m)}
                  className={cn(
                    'rounded-md px-3 py-1 text-sm transition-colors',
                    metric === m ? 'bg-card text-card-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {m === 'units' ? 'Units' : 'Revenue'}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <Notices warnings={[...result.warnings, ...product.warnings]} />

      {/* Headline numbers */}
      <div className="grid gap-3 sm:grid-cols-3">
        {series.totals.map((t) => (
          <div key={t.days} className="rounded-2xl bg-background/60 p-4">
            <p className="text-sm text-muted-foreground">Next {t.days} days</p>
            <p className="mt-1 text-2xl font-semibold text-foreground">{formatValue(t.value, metric)}</p>
            <p className="text-xs text-muted-foreground">Likely {formatRange(t.lower, t.upper, metric)}</p>
          </div>
        ))}
      </div>

      <div className="space-y-3">
        <ForecastChart
          key={`${product.product}-${metric}`}
          data={series}
          metric={metric}
          title={`${metricLabel} per day · ${product.product}`}
        />
        <button
          onClick={() => setShowDaily((v) => !v)}
          className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          aria-expanded={showDaily}
        >
          {showDaily ? 'Hide daily numbers' : 'Show daily numbers'}
        </button>
        {showDaily && <DailyTable series={series} metric={metric} />}
      </div>

      {result.products.length > 1 && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium text-card-foreground">All products · {metricLabel.toLowerCase()}</h3>
          <div className="rounded-xl bg-background/60 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  {result.horizons.map((d) => (
                    <TableHead key={d} className="text-right">
                      Next {d} days
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.products.map((p) => {
                  const s = (metric === 'revenue' && p.revenue) || p.units
                  const selected = p.product === product.product
                  return (
                    <TableRow
                      key={p.product}
                      onClick={() => setProductName(p.product)}
                      className={cn('cursor-pointer', selected && 'bg-primary/10')}
                      aria-selected={selected}
                    >
                      <TableCell className="font-medium">{p.product}</TableCell>
                      {s.totals.map((t) => (
                        <TableCell key={t.days} className="text-right tabular-nums">
                          {formatValue(t.value, metric)}
                          <span className="block text-xs text-muted-foreground">{formatRange(t.lower, t.upper, metric)}</span>
                        </TableCell>
                      ))}
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      <div className="border-t border-border/50 pt-8">
        <InventoryPlanner
          products={result.products}
          selected={product.product}
          onSelect={setProductName}
          state={inventory}
          onChange={setInventory}
        />
      </div>

      {result.skipped.length > 0 && (
        <div className="space-y-1">
          <h3 className="text-sm font-medium text-card-foreground">Not forecast</h3>
          <ul className="text-sm text-muted-foreground space-y-0.5">
            {result.skipped.map((s) => (
              <li key={s.product}>
                <span className="text-foreground">{s.product}</span>: {s.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Forecasts use Meta's Prophet model. "Likely" ranges cover 80% of expected outcomes. Your file was processed in memory and not
        stored.
      </p>
    </div>
  )
}

function Notices({ warnings }: { warnings: Array<string> }) {
  if (!warnings.length) return null
  return (
    <ul className="space-y-1.5 rounded-xl bg-background/60 p-3">
      {warnings.map((w) => (
        <li key={w} className="flex gap-2 text-sm text-muted-foreground">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{w}</span>
        </li>
      ))}
    </ul>
  )
}

function DailyTable({ series, metric }: { series: MetricForecast; metric: Metric }) {
  return (
    <div className="max-h-80 overflow-y-auto rounded-xl bg-background/60">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Date</TableHead>
            <TableHead className="text-right">Forecast</TableHead>
            <TableHead className="text-right">Likely range</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {series.forecast.map((p) => (
            <TableRow key={p.date}>
              <TableCell>{formatLongDay(p.date)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatValue(p.value, metric)}</TableCell>
              <TableCell className="text-right tabular-nums text-muted-foreground">{formatRange(p.lower, p.upper, metric)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
