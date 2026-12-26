import { useState } from 'react'
import { Button } from '@/excel/components/ui/Button'
import { DownloadIcon } from '@/excel/components/ui/icons'
import { comparisonApi } from '@/excel/api'
import { downloadBlob } from '@/excel/utils/download'
import type { ComparisonResult } from '@/excel/types/domain'

const DOWNLOADS = [
  { key: 'side', label: 'Input vs Output (one sheet)', file: 'input-vs-output' },
  { key: 'original', label: 'Highlighted input', file: 'input-highlighted' },
  { key: 'revised', label: 'Highlighted output', file: 'output-highlighted' },
  { key: 'report', label: 'Download report', file: 'comparison-report' },
] as const

export function DownloadReportButton({ result }: { result: ComparisonResult }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const download = async (key: (typeof DOWNLOADS)[number]['key'], name: string) => {
    setBusy(key)
    setError(null)
    try {
      const blob = key === 'report' ? await comparisonApi.buildReport(result) : key === 'side' ? await comparisonApi.buildSideBySide(result) : await comparisonApi.buildHighlighted(result, key)
      downloadBlob(blob, `${name}-${new Date(result.runAt).toISOString().slice(0, 10)}.xlsx`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Download failed.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {DOWNLOADS.map((d) => (
        <Button key={d.key} variant="secondary" size="sm" icon={<DownloadIcon className="size-4" />} loading={busy === d.key} disabled={busy !== null} onClick={() => void download(d.key, d.file)}>
          {d.label}
        </Button>
      ))}
      {error && <p className="w-full text-right text-sm text-removed">{error}</p>}
    </div>
  )
}
