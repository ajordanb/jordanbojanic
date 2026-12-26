import { useMemo, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import type { MetricForecast, Metric } from '@/api/forecast/model'
import { formatDay, formatLongDay, formatRange, formatTick, formatValue, niceTicks } from './format'

// Validated with the dataviz palette checker against the card surface (#e9f4f4):
// lightness band, chroma floor and >= 3:1 contrast all pass.
const SERIES = '#008f8f'

const WIDTH = 720
const HEIGHT = 280
const PAD = { top: 16, right: 16, bottom: 28, left: 52 }
const PLOT_W = WIDTH - PAD.left - PAD.right
const PLOT_H = HEIGHT - PAD.top - PAD.bottom

interface Row {
  date: string
  value: number
  lower?: number
  upper?: number
  isForecast: boolean
}

interface Props {
  data: MetricForecast
  metric: Metric
  historyDays?: number
  title: string
}

export function ForecastChart({ data, metric, historyDays = 90, title }: Props) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [hover, setHover] = useState<number | null>(null)

  const rows: Array<Row> = useMemo(
    () => [
      ...data.history.slice(-historyDays).map((p) => ({ ...p, isForecast: false })),
      ...data.forecast.map((p) => ({ ...p, isForecast: true })),
    ],
    [data, historyDays],
  )

  const firstForecast = rows.findIndex((r) => r.isForecast)
  const maxY = Math.max(...rows.map((r) => r.upper ?? r.value), 1)
  const ticks = niceTicks(maxY)
  const top = ticks[ticks.length - 1]

  const x = (i: number) => PAD.left + (rows.length <= 1 ? 0 : (i / (rows.length - 1)) * PLOT_W)
  const y = (v: number) => PAD.top + PLOT_H - (v / top) * PLOT_H

  const path = (pts: Array<[number, number]>) =>
    pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join('')

  // The forecast line starts at the last actual point so the two read as one series.
  const histPath = path(rows.slice(0, firstForecast).map((r, i) => [x(i), y(r.value)]))
  const fcStart = Math.max(firstForecast - 1, 0)
  const fcPath = path(rows.slice(fcStart).map((r, i) => [x(fcStart + i), y(r.value)]))
  const bandRows = rows.map((r, i) => ({ ...r, i })).filter((r) => r.isForecast)
  const band =
    path(bandRows.map((r) => [x(r.i), y(r.upper ?? r.value)])) +
    bandRows
      .slice()
      .reverse()
      .map((r) => `L${x(r.i).toFixed(1)},${y(r.lower ?? r.value).toFixed(1)}`)
      .join('') +
    'Z'

  // ~6 evenly spaced date labels, always including the forecast start.
  const xLabelIdx = useMemo(() => {
    const step = Math.max(1, Math.round(rows.length / 6))
    const idx = new Set<number>()
    for (let i = 0; i < rows.length; i += step) idx.add(i)
    idx.add(firstForecast)
    return [...idx].filter((i) => Math.abs(i - firstForecast) > step / 2 || i === firstForecast).sort((a, b) => a - b)
  }, [rows.length, firstForecast])

  function onMove(e: PointerEvent<SVGSVGElement>) {
    const svg = svgRef.current
    if (!svg) return
    const rect = svg.getBoundingClientRect()
    const px = ((e.clientX - rect.left) / rect.width) * WIDTH
    const i = Math.round(((px - PAD.left) / PLOT_W) * (rows.length - 1))
    setHover(Math.min(rows.length - 1, Math.max(0, i)))
  }

  const hovered = hover !== null ? rows[hover] : null
  const tooltipLeft = hover !== null ? (x(hover) / WIDTH) * 100 : 0

  return (
    <figure className="space-y-2">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-medium text-card-foreground">{title}</span>
        <span className="flex items-center gap-4 text-xs text-muted-foreground">
          <Key kind="solid">Actual</Key>
          <Key kind="dashed">Forecast</Key>
          <Key kind="band">80% range</Key>
        </span>
      </figcaption>

      <div className="relative">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="w-full h-auto touch-none select-none"
          role="img"
          aria-label={`${title}: last ${historyDays} days of actual sales and a ${data.forecast.length}-day forecast`}
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
        >
          {/* Gridlines + y ticks */}
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y(t)} y2={y(t)} className="stroke-border/40" strokeWidth={1} />
              <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[11px] tabular-nums">
                {formatTick(t, metric)}
              </text>
            </g>
          ))}

          {/* X labels */}
          {xLabelIdx.map((i) => (
            <text key={i} x={x(i)} y={HEIGHT - 8} textAnchor="middle" className="fill-muted-foreground text-[11px]">
              {formatDay(rows[i].date)}
            </text>
          ))}

          {/* Forecast start marker */}
          {firstForecast > 0 && (
            <g>
              <line x1={x(firstForecast)} x2={x(firstForecast)} y1={PAD.top} y2={PAD.top + PLOT_H} className="stroke-muted-foreground/50" strokeWidth={1} />
              <text x={x(firstForecast) + 6} y={PAD.top + 10} className="fill-muted-foreground text-[11px]">
                Forecast
              </text>
            </g>
          )}

          <path d={band} fill={SERIES} fillOpacity={0.12} />
          <path d={histPath} fill="none" stroke={SERIES} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          <path d={fcPath} fill="none" stroke={SERIES} strokeWidth={2} strokeDasharray="5 4" strokeLinejoin="round" strokeLinecap="round" />

          {/* Crosshair */}
          {hovered && hover !== null && (
            <g pointerEvents="none">
              <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + PLOT_H} className="stroke-foreground/40" strokeWidth={1} />
              <circle cx={x(hover)} cy={y(hovered.value)} r={4.5} fill={SERIES} className="stroke-card" strokeWidth={2} />
            </g>
          )}
        </svg>

        {hovered && (
          <div
            className="pointer-events-none absolute top-2 z-10 -translate-x-1/2 rounded-lg bg-popover px-3 py-2 text-xs shadow-md ring-1 ring-border"
            style={{ left: `clamp(70px, ${tooltipLeft}%, calc(100% - 70px))` }}
          >
            <p className="text-sm font-semibold text-popover-foreground tabular-nums">{formatValue(hovered.value, metric)}</p>
            {hovered.isForecast && hovered.lower !== undefined && hovered.upper !== undefined && (
              <p className="text-muted-foreground tabular-nums">{formatRange(hovered.lower, hovered.upper, metric)}</p>
            )}
            <p className="text-muted-foreground">
              {hovered.isForecast ? 'Forecast · ' : 'Actual · '}
              {formatLongDay(hovered.date)}
            </p>
          </div>
        )}
      </div>
    </figure>
  )
}

function Key({ kind, children }: { kind: 'solid' | 'dashed' | 'band'; children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <svg width="18" height="10" aria-hidden="true">
        {kind === 'band' ? (
          <rect x="0" y="1" width="18" height="8" rx="2" fill={SERIES} fillOpacity={0.12} />
        ) : (
          <line x1="1" x2="17" y1="5" y2="5" stroke={SERIES} strokeWidth={2} strokeLinecap="round" strokeDasharray={kind === 'dashed' ? '4 3' : undefined} />
        )}
      </svg>
      {children}
    </span>
  )
}
