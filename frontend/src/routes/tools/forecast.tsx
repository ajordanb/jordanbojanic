import { useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import type { ColumnMapping, ColumnsPreview, ForecastResult } from '@/api/forecast/model'
import { usePreviewColumns, useRunForecast } from '@/api/forecast/forecastApi'
import { UploadStep } from '@/components/forecast/UploadStep'
import { MappingStep } from '@/components/forecast/MappingStep'
import { ForecastResults } from '@/components/forecast/ForecastResults'

export const Route = createFileRoute('/tools/forecast')({
  component: ForecastPage,
})

type Step =
  | { kind: 'upload' }
  | { kind: 'mapping'; file: File; preview: ColumnsPreview }
  | { kind: 'results'; file: File; result: ForecastResult }

function ForecastPage() {
  const [step, setStep] = useState<Step>({ kind: 'upload' })
  const previewColumns = usePreviewColumns()
  const runForecast = useRunForecast()
  const error = previewColumns.error ?? runForecast.error

  function reset() {
    previewColumns.reset()
    runForecast.reset()
    setStep({ kind: 'upload' })
  }

  function handleFile(file: File) {
    runForecast.reset()
    previewColumns.mutate(file, {
      onSuccess: (preview) => setStep({ kind: 'mapping', file, preview }),
    })
  }

  function handleMapping(file: File, mapping: ColumnMapping) {
    runForecast.mutate(
      { file, mapping },
      { onSuccess: (result) => setStep({ kind: 'results', file, result }) },
    )
  }

  return (
    <div className="min-h-dvh px-6 py-12 bg-background">
      <div className="mx-auto w-full max-w-3xl space-y-6">
        <div className="space-y-2">
          <Link to="/" className="text-sm text-muted-foreground hover:text-foreground transition-colors">
            &larr; Back to portfolio
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Sales forecaster</h1>
          <p className="text-sm text-muted-foreground max-w-xl">
            Upload your past daily sales and get a 7, 14 and 31 day forecast for each product. Free, no sign-up, and your file
            isn't stored.
          </p>
        </div>

        <div className="rounded-3xl bg-card/70 backdrop-blur-sm shadow-[0_8px_40px_-12px_rgb(0,0,0,0.15)] p-6 sm:p-8 space-y-4">
          {error && (
            <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
              {error.message}
            </p>
          )}

          {step.kind === 'upload' && <UploadStep onFile={handleFile} isLoading={previewColumns.isPending} />}

          {step.kind === 'mapping' && (
            <MappingStep
              preview={step.preview}
              fileName={step.file.name}
              isLoading={runForecast.isPending}
              onSubmit={(mapping) => handleMapping(step.file, mapping)}
              onBack={reset}
            />
          )}

          {step.kind === 'results' && <ForecastResults result={step.result} onReset={reset} />}
        </div>
      </div>
    </div>
  )
}
