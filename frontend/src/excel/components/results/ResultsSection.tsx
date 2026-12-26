import { Card, CardBody, CardHeader } from '@/excel/components/ui/Card'
import { EmptyState } from '@/excel/components/ui/EmptyState'
import { Alert } from '@/excel/components/ui/Alert'
import { SummaryCards } from './SummaryCards'
import { DifferencesToolbar } from './DifferencesToolbar'
import { DifferencesTable } from './DifferencesTable'
import { DownloadReportButton } from './DownloadReportButton'
import { AlertCircleIcon, TableIcon } from '@/excel/components/ui/icons'
import { formatDateTime } from '@/excel/utils/format'
import { useDifferenceFilters } from '@/excel/hooks/useDifferenceFilters'
import type { ComparisonResult, ComparisonRunStatus } from '@/excel/types/domain'

interface ResultsSectionProps {
  status: ComparisonRunStatus
  result: ComparisonResult | null
  error: string | null
}

function LoadingState() {
  return (
    <div className="space-y-4 px-6 py-8">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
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

function ResultsBody({ result }: { result: ComparisonResult }) {
  const filterState = useDifferenceFilters(result.differences)
  return (
    <div className="space-y-6 animate-fade">
      <SummaryCards summary={result.summary} />
      {[
        { title: 'Input columns not found in output', items: result.onlyOriginalColumns },
        { title: 'Added columns in output (not in input)', items: result.onlyRevisedColumns },
      ].map((g) => g.items && g.items.length > 0 && (
        <details key={g.title} className="rounded-xl border border-line px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium">{g.title}: {g.items.length}</summary>
          <p className="mt-2 text-ink-soft">{g.items.join(', ')}</p>
        </details>
      ))}
      <div className="space-y-4">
        <DifferencesToolbar {...filterState} />
        <DifferencesTable rows={filterState.filtered} />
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
            {result ? `Run completed ${formatDateTime(result.runAt)}` : 'Configure both worksheets and run a comparison to see results.'}
          </p>
        </div>
        {status === 'success' && result && <DownloadReportButton result={result} />}
      </CardHeader>
      <CardBody>
        {status === 'idle' && (
          <EmptyState
            icon={<TableIcon className="size-5" />}
            title="No comparison yet"
            description="Upload both workbooks, choose their worksheets, and run a comparison to populate this dashboard."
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
