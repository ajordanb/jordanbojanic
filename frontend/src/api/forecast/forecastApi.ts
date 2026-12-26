import { useMutation } from '@tanstack/react-query'
import { _publicMultipartPost } from '@/api/helpers'
import { getAPIURL } from '@/api/apiUrl'
import type { ColumnMapping, ColumnsPreview, ForecastResult, InventorySummary } from './model'

export function usePreviewColumns() {
  return useMutation({
    mutationFn: (file: File) => {
      const body = new FormData()
      body.append('file', file)
      return _publicMultipartPost<ColumnsPreview>('forecast/columns', body)
    },
  })
}

export function useRunForecast() {
  return useMutation({
    mutationFn: ({ file, mapping }: { file: File; mapping: ColumnMapping }) => {
      const body = new FormData()
      body.append('file', file)
      body.append('date', mapping.date)
      body.append('quantity', mapping.quantity)
      if (mapping.product) body.append('product', mapping.product)
      if (mapping.revenue) body.append('revenue', mapping.revenue)
      return _publicMultipartPost<ForecastResult>('forecast', body)
    },
  })
}

/** Ask the backend to render the forecast as HTML, then save it as a file. */
export function useDownloadReport() {
  return useMutation({
    mutationFn: async ({ result, inventory }: { result: ForecastResult; inventory: InventorySummary | null }) => {
      const response = await fetch(`${getAPIURL()}forecast/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...result, inventory }),
      })
      if (!response.ok) throw new Error(`Couldn't build the report (status ${response.status}).`)
      const filename =
        /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') ?? '')?.[1] ?? 'sales-forecast.html'
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    },
  })
}
