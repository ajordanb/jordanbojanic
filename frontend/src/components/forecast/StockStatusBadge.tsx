import { CheckCircle2, CircleAlert, Clock, Minus } from 'lucide-react'
import type { StockStatus } from './inventory'

// Fixed status palette (dataviz guide): the icon carries the color, the label carries the meaning.
const STATUS = {
  now: { label: 'Order now', color: '#dc3c3d', Icon: CircleAlert },
  soon: { label: 'Order soon', color: '#fbb315', Icon: Clock },
  ok: { label: 'OK', color: '#0aac23', Icon: CheckCircle2 },
  unknown: { label: 'Enter stock', color: undefined, Icon: Minus },
} as const

export function StockStatusBadge({ status }: { status: StockStatus }) {
  const { label, color, Icon } = STATUS[status]
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm text-foreground">
      <Icon className="size-4 shrink-0 text-muted-foreground" style={color ? { color } : undefined} aria-hidden="true" />
      {label}
    </span>
  )
}

export const statusLabel = (status: StockStatus) => STATUS[status].label
