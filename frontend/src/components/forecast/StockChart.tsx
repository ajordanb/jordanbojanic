import { useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import type { InventoryPlan } from './inventory'
import { formatDay, formatLongDay, formatTick, formatValue, niceTicks } from './format'

const SERIES = '#008f8f' // validated chart color, same as ForecastChart
const WIDTH = 720
const HEIGHT = 240
const PAD = { top: 16, right: 16, bottom: 28, left: 52 }
const PLOT_W = WIDTH - PAD.left - PAD.right
const PLOT_H = HEIGHT - PAD.top - PAD.bottom

interface Props {
  path: Array<{ day: number; date: string; stock: number }>
  plan: InventoryPlan
  orderQty: number
  title: string
}

/** Expected stock per day, with the reorder point, safety stock and delivery marked. */
export function StockChart({ path, plan, orderQty, title }: Props) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  if (!path.length) return null

  const maxY = Math.max(...path.map((p) => p.stock), plan.reorderPoint, plan.position ?? 0, 1)
  const ticks = niceTicks(maxY)
  const top = ticks[ticks.length - 1]
  const x = (i: number) => PAD.left + (i / (path.length - 1)) * PLOT_W
  const y = (v: number) => PAD.top + PLOT_H - (v / top) * PLOT_H
  const line = path.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.stock).toFixed(1)}`).join('')
  const deliveryIdx = plan.leadTimeDays - 1
  const step = Math.max(1, Math.round(path.length / 6))

  function onMove(e: PointerEvent<SVGSVGElement>) {
    const rect = svgRef.current?.getBoundingClientRect()
    if (!rect) return
    const px = ((e.clientX - rect.left) / rect.width) * WIDTH
    setHover(Math.min(path.length - 1, Math.max(0, Math.round(((px - PAD.left) / PLOT_W) * (path.length - 1)))))
  }

  const refLine = (value: number, label: string) => (
    <g>
      <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y(value)} y2={y(value)} className="stroke-foreground/35" strokeWidth={1} />
      <text x={WIDTH - PAD.right} y={y(value) - 5} textAnchor="end" className="fill-muted-foreground text-[11px]">
        {label} {formatValue(value, 'units')}
      </text>
    </g>
  )

  const hovered = hover !== null ? path[hover] : null

  return (
    <figure className="space-y-2">
      <figcaption className="text-sm font-medium text-card-foreground">{title}</figcaption>
      <div className="relative">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="w-full h-auto touch-none select-none"
          role="img"
          aria-label={`${title}. Reorder point ${plan.reorderPoint} units.`}
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y(t)} y2={y(t)} className="stroke-border/40" strokeWidth={1} />
              <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[11px] tabular-nums">
                {formatTick(t, 'units')}
              </text>
            </g>
          ))}
          {path.map((p, i) =>
            i % step === 0 ? (
              <text key={p.date} x={x(i)} y={HEIGHT - 8} textAnchor="middle" className="fill-muted-foreground text-[11px]">
                {formatDay(p.date)}
              </text>
            ) : null,
          )}

          {refLine(plan.reorderPoint, 'Reorder point')}
          {plan.safetyStock > 0 && plan.safetyStock < plan.reorderPoint * 0.8 && refLine(plan.safetyStock, 'Safety stock')}

          {orderQty > 0 && deliveryIdx >= 0 && deliveryIdx < path.length && (
            <g>
              <line x1={x(deliveryIdx)} x2={x(deliveryIdx)} y1={PAD.top} y2={PAD.top + PLOT_H} className="stroke-muted-foreground/50" strokeWidth={1} />
              <text x={x(deliveryIdx) + 6} y={PAD.top + 10} className="fill-muted-foreground text-[11px]">
                Delivery +{formatValue(orderQty, 'units')}
              </text>
            </g>
          )}

          <path d={line} fill="none" stroke={SERIES} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />

          {hovered && hover !== null && (
            <g pointerEvents="none">
              <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + PLOT_H} className="stroke-foreground/40" strokeWidth={1} />
              <circle cx={x(hover)} cy={y(hovered.stock)} r={4.5} fill={SERIES} className="stroke-card" strokeWidth={2} />
            </g>
          )}
        </svg>
        {hovered && hover !== null && (
          <div
            className="pointer-events-none absolute top-2 z-10 -translate-x-1/2 rounded-lg bg-popover px-3 py-2 text-xs shadow-md ring-1 ring-border"
            style={{ left: `clamp(70px, ${(x(hover) / WIDTH) * 100}%, calc(100% - 70px))` }}
          >
            <p className="text-sm font-semibold text-popover-foreground tabular-nums">{formatValue(hovered.stock, 'units')} in stock</p>
            <p className="text-muted-foreground">Expected, end of {formatLongDay(hovered.date)}</p>
          </div>
        )}
      </div>
    </figure>
  )
}
