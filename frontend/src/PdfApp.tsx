import { useCallback } from 'react'
import { SectionHeading } from '@/components/layout/SectionHeading'
import { UploadCard } from '@/components/upload/UploadCard'
import { ResultsSection } from '@/components/results/ResultsSection'
import { Button } from '@/components/ui/Button'
import { useWorkbookSlot } from '@/hooks/useWorkbookSlot'
import { useComparisonRun } from '@/hooks/useComparisonRun'
import { TAG_COLUMN_NAME } from '@/types/domain'

export default function PdfApp() {
  const originalSlot = useWorkbookSlot('original')
  const revisedSlot = useWorkbookSlot('revised')
  const comparison = useComparisonRun()

  const canRun =
    originalSlot.state.status === 'ready' &&
    revisedSlot.state.status === 'ready' &&
    Boolean(originalSlot.state.selectedSheet) &&
    Boolean(revisedSlot.state.selectedSheet) &&
    comparison.status !== 'running'

  const handleRun = useCallback(() => {
    if (!originalSlot.state.workbook || !revisedSlot.state.workbook) return
    if (!originalSlot.state.selectedSheet || !revisedSlot.state.selectedSheet) return

    void comparison.run({
      originalWorkbookId: originalSlot.state.workbook.id,
      revisedWorkbookId: revisedSlot.state.workbook.id,
      config: {
        originalSheet: originalSlot.state.selectedSheet,
        revisedSheet: revisedSlot.state.selectedSheet,
        tagColumn: TAG_COLUMN_NAME,
        ignoredColumns: [],
        trimWhitespace: true,
        ignoreCase: true,
      },
    })
  }, [originalSlot.state, revisedSlot.state, comparison])

  return (
    <>
      <div className="space-y-10">
        <section>
          <SectionHeading step={1} title="Upload PDFs" description="Add the input PDF and the output PDF. Rows are matched by Tag, Instrument, Cable or JB number / name." />
          <div className="grid gap-4 sm:grid-cols-2">
            <UploadCard title="Input PDF" subtitle="The source document" slot={originalSlot} accentLabel="Input" />
            <UploadCard title="Output PDF" subtitle="The document to check" slot={revisedSlot} accentLabel="Output" />
          </div>
          <Button className="mt-4 w-full" disabled={!canRun} loading={comparison.status === 'running'} onClick={handleRun}>
            Compare PDFs
          </Button>
        </section>

        <section>
          <SectionHeading step={2} title="Review mismatches" description="Click a page number to see the highlight in the PDF." />
          <ResultsSection status={comparison.status} result={comparison.result} error={comparison.error} />
        </section>
      </div>
    </>
  )
}
