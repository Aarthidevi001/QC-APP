import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Card, CardBody, CardHeader } from '@/components/ui/Card'
import { EmptyState } from '@/components/ui/EmptyState'
import { Alert } from '@/components/ui/Alert'
import { SummaryCards } from './SummaryCards'
import { DifferencesToolbar } from './DifferencesToolbar'
import { DifferencesTable } from './DifferencesTable'
import { DownloadReportButton } from './DownloadReportButton'
import { AlertCircleIcon, TableIcon } from '@/components/ui/icons'
import { formatDateTime } from '@/utils/format'
import { useDifferenceFilters } from '@/hooks/useDifferenceFilters'
import type { ComparisonResult, ComparisonRunStatus } from '@/types/domain'

interface ResultsSectionProps {
  status: ComparisonRunStatus
  result: ComparisonResult | null
  error: string | null
}

function LoadingState() {
  return (
    <div className="space-y-4 px-6 py-8">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-20 animate-pulse rounded-2xl bg-sunken" />
        ))}
      </div>
      <div className="space-y-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-10 animate-pulse rounded-lg bg-sunken" style={{ opacity: 1 - i * 0.15 }} />
        ))}
      </div>
    </div>
  )
}

const API = import.meta.env.VITE_API_BASE_URL ?? '/api'

function ResultsBody({ result }: { result: ComparisonResult }) {
  const filterState = useDifferenceFilters(result.differences)
  const [view, setView] = useState<{ side: 'original' | 'revised'; page: number; n: number }>({ side: 'revised', page: 1, n: 0 })
  const show = (side: 'original' | 'revised', page: number) => setView((v) => ({ side, page, n: v.n + 1 }))
  const src = `${API}/comparisons/${result.id}/highlighted/${view.side}?inline=true&n=${view.n}#page=${view.page}`
  const missing = [
    { title: 'Missing in output', side: 'original' as const, items: result.onlyInInput ?? [] },
    { title: 'Not in input', side: 'revised' as const, items: result.onlyInOutput ?? [] },
  ]
  return (
    <div className="space-y-6 animate-fade">
      {result.identicalFiles && (
        <Alert tone="error" title="Both uploads are the same file" icon={<AlertCircleIcon className="size-5" />}>
          Input and output are identical, so no mismatch is possible. Check that you chose the correct output PDF.
        </Alert>
      )}
      <SummaryCards summary={result.summary} />
      <div className="space-y-4">
        <DifferencesToolbar {...filterState} />
        <div className="max-h-[32rem] overflow-auto">
          <DifferencesTable rows={filterState.filtered} onView={(row) => show('revised', row.revisedPage ?? 1)} />
        </div>
      </div>
      {missing.map((group) => group.items.length > 0 && (
        <details key={group.title} className="rounded-xl border border-line px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium">{group.title}: {group.items.length} tags</summary>
          <div className="mt-3 flex max-h-48 flex-wrap gap-2 overflow-auto">
            {group.items.map((t) => (
              <button key={t.row} type="button" className="rounded-md bg-removed-bg px-2 py-1 font-mono text-xs text-removed" onClick={() => show(group.side, t.page ?? 1)}>
                {t.tagNumber}
              </button>
            ))}
          </div>
        </details>
      ))}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="mr-2 text-sm font-semibold">Highlighted PDF</h4>
          {(['revised', 'original'] as const).map((side) => (
            <Button key={side} size="sm" variant={view.side === side ? 'secondary' : 'ghost'} onClick={() => show(side, 1)}>
              {side === 'revised' ? 'Output' : 'Input'}
            </Button>
          ))}
        </div>
        <iframe key={src} src={src} title="Highlighted PDF" className="h-[75vh] w-full rounded-xl border border-line" />
      </div>
    </div>
  )
}

export function ResultsSection({ status, result, error }: ResultsSectionProps) {
  return (
    <Card>
      <CardHeader>
        <div>
          <h3 className="text-sm font-semibold text-ink">Results</h3>
          <p className="text-xs text-ink-faint">
            {result ? `Run completed ${formatDateTime(result.runAt)}` : 'Upload both PDFs and click Compare.'}
          </p>
        </div>
        {status === 'success' && result && <DownloadReportButton result={result} />}
      </CardHeader>
      <CardBody>
        {status === 'idle' && (
          <EmptyState
            icon={<TableIcon className="size-5" />}
            title="No comparison yet"
            description="Upload the input and output PDFs, then click Compare."
          />
        )}
        {status === 'running' && <LoadingState />}
        {status === 'error' && error && (
          <Alert tone="error" title="Comparison failed" icon={<AlertCircleIcon className="size-5" />}>
            {error}
          </Alert>
        )}
        {status === 'success' && result && <ResultsBody result={result} />}
      </CardBody>
    </Card>
  )
}
