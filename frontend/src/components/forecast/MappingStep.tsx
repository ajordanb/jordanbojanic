import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import type { ColumnMapping, ColumnsPreview } from '@/api/forecast/model'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

const NONE = '__none__'

interface Props {
  preview: ColumnsPreview
  fileName: string
  isLoading: boolean
  onSubmit: (mapping: ColumnMapping) => void
  onBack: () => void
}

export function MappingStep({ preview, fileName, isLoading, onSubmit, onBack }: Props) {
  const [date, setDate] = useState(preview.suggested.date ?? '')
  const [quantity, setQuantity] = useState(preview.suggested.quantity ?? '')
  const [product, setProduct] = useState(preview.suggested.product ?? NONE)
  const [revenue, setRevenue] = useState(preview.suggested.revenue ?? NONE)

  const chosen = [date, quantity, product, revenue].filter((c) => c && c !== NONE)
  const hasDuplicate = new Set(chosen).size !== chosen.length
  const canSubmit = !!date && !!quantity && !hasDuplicate && !isLoading

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-semibold text-card-foreground">Check the columns</h2>
        <p className="text-sm text-muted-foreground">
          {fileName} · {preview.row_count.toLocaleString()} rows. We guessed which column is which; fix anything that's off.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <ColumnSelect label="Date" required value={date} onChange={setDate} columns={preview.columns} />
        <ColumnSelect label="Units sold" required value={quantity} onChange={setQuantity} columns={preview.columns} />
        <ColumnSelect
          label="Product"
          hint="Leave as none to forecast total sales"
          value={product}
          onChange={setProduct}
          columns={preview.columns}
          optional
        />
        <ColumnSelect
          label="Revenue"
          hint="Optional: forecasts sales amount too"
          value={revenue}
          onChange={setRevenue}
          columns={preview.columns}
          optional
        />
      </div>

      {hasDuplicate && <p className="text-sm text-destructive">Each role needs a different column.</p>}

      <div className="rounded-xl bg-background/60 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              {preview.columns.map((c) => (
                <TableHead key={c} className="text-xs">
                  {c}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {preview.sample_rows.map((row, i) => (
              <TableRow key={i}>
                {preview.columns.map((c) => (
                  <TableCell key={c} className="text-xs text-muted-foreground">
                    {row[c]}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-wrap gap-3">
        <Button
          disabled={!canSubmit}
          onClick={() =>
            onSubmit({
              date,
              quantity,
              product: product === NONE ? null : product,
              revenue: revenue === NONE ? null : revenue,
            })
          }
        >
          {isLoading && <Loader2 className="size-4 animate-spin" />}
          {isLoading ? 'Forecasting…' : 'Run forecast'}
        </Button>
        <Button variant="ghost" onClick={onBack} disabled={isLoading}>
          Choose another file
        </Button>
      </div>
    </div>
  )
}

interface ColumnSelectProps {
  label: string
  value: string
  onChange: (v: string) => void
  columns: Array<string>
  required?: boolean
  optional?: boolean
  hint?: string
}

function ColumnSelect({ label, value, onChange, columns, required, optional, hint }: ColumnSelectProps) {
  const id = `col-${label.toLowerCase().replace(/\s+/g, '-')}`
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>
        {label}
        {required && <span className="text-muted-foreground"> *</span>}
      </Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="w-full bg-background/60">
          <SelectValue placeholder="Choose a column" />
        </SelectTrigger>
        <SelectContent>
          {optional && <SelectItem value={NONE}>None</SelectItem>}
          {columns.map((c) => (
            <SelectItem key={c} value={c}>
              {c}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}
