import { useRef, useState } from 'react'
import type { DragEvent } from 'react'
import { Download, FileUp, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

const MAX_MB = 5

interface Props {
  onFile: (file: File) => void
  isLoading: boolean
}

export function UploadStep({ onFile, isLoading }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [localError, setLocalError] = useState('')

  function accept(file: File | undefined) {
    if (!file) return
    if (!file.name.toLowerCase().endsWith('.csv')) {
      setLocalError('Please choose a .csv file.')
      return
    }
    if (file.size > MAX_MB * 1024 * 1024) {
      setLocalError(`That file is over ${MAX_MB} MB.`)
      return
    }
    setLocalError('')
    onFile(file)
  }

  function onDrop(e: DragEvent<HTMLButtonElement>) {
    e.preventDefault()
    setDragging(false)
    accept(e.dataTransfer.files[0])
  }

  return (
    <div className="space-y-4">
      <button
        type="button"
        disabled={isLoading}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          'w-full rounded-2xl border-2 border-dashed border-border px-6 py-12 text-center transition-colors',
          'hover:border-primary/60 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          dragging && 'border-primary bg-primary/5',
        )}
      >
        {isLoading ? (
          <Loader2 className="mx-auto size-8 animate-spin text-muted-foreground" />
        ) : (
          <FileUp className="mx-auto size-8 text-muted-foreground" />
        )}
        <p className="mt-3 font-medium text-card-foreground">
          {isLoading ? 'Reading your file…' : 'Drop your sales CSV here, or click to choose'}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          One row per sale or per day, with a date, a product and a quantity. Up to {MAX_MB} MB.
        </p>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={(e) => {
          accept(e.target.files?.[0])
          e.target.value = ''
        }}
      />

      {localError && <p className="text-sm text-destructive">{localError}</p>}

      <p className="text-sm text-muted-foreground">
        No file handy?{' '}
        <a
          href="/forecast-sample.csv"
          download
          className="inline-flex items-center gap-1 font-medium text-foreground underline-offset-4 hover:underline"
        >
          <Download className="size-3.5" />
          Download a sample
        </a>{' '}
        (a year of sales for a small café) and upload it.
      </p>
    </div>
  )
}
