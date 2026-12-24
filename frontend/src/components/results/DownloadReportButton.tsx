import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { DownloadIcon } from '@/components/ui/icons'
import { comparisonApi } from '@/api'
import { downloadBlob } from '@/utils/download'
import type { ComparisonResult } from '@/types/domain'

export function DownloadReportButton({ result }: { result: ComparisonResult }) {
  const [isBuilding, setIsBuilding] = useState(false)

  const handleDownload = async () => {
    setIsBuilding(true)
    try {
      const blob = await comparisonApi.buildReport(result)
      const stamp = new Date(result.runAt).toISOString().slice(0, 10)
      downloadBlob(blob, `comparison-report-${stamp}.xlsx`)
    } finally {
      setIsBuilding(false)
    }
  }

  const base = import.meta.env.VITE_API_BASE_URL ?? '/api'

  return (
    <div className="flex flex-wrap items-center gap-3">
      {(['revised', 'original'] as const).map((side) => (
          <a key={side} className="text-sm font-medium text-brand-700 underline" href={`${base}/comparisons/${result.id}/highlighted/${side}`} download>
            {side === 'revised' ? 'Highlighted output PDF' : 'Highlighted input PDF'}
          </a>
        ))}
    <Button variant="secondary" size="sm" icon={<DownloadIcon className="size-4" />} loading={isBuilding} onClick={() => void handleDownload()}>
      Download Excel
    </Button>
    </div>
  )
}
