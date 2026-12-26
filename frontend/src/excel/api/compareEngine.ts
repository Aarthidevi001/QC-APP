import type {
  ComparisonConfig,
  ComparisonResult,
  ComparisonSummary,
  DifferenceRow,
} from '@/excel/types/domain'
import type { SheetRows } from '@/excel/utils/workbook'
import { createId } from '@/excel/utils/id'
import { resolveTagColumn } from '@/excel/utils/tagDetection'
import { isEarlierTag, isSerial, judgeMapped, pairColumns } from './matching'

const rowOf = (row?: Record<string, string>) => {
  const n = (row as { __rowNum__?: number } | undefined)?.__rowNum__
  return n === undefined ? undefined : n + 1
}

/**
 * Pure, synchronous comparison logic. This is the piece a FastAPI backend
 * will eventually own — the API layer calls it so no component ever needs
 * to know how a diff is computed.
 */
export function compareSheets(
  originalRows: SheetRows,
  revisedRows: SheetRows,
  config: ComparisonConfig,
): ComparisonResult {
  // `config.tagColumn` is a requested label (the UI always sends the fixed
  // "Tag Number"), not necessarily the sheet's actual header — each sheet
  // can even use a different alias (e.g. original uses "Tag No.", revised
  // uses "Instrument Tag"). Resolve each side independently; this throws
  // `TagColumnNotFoundError`/`AmbiguousTagColumnError` if it genuinely can't.
  const originalTagColumn = resolveTagColumn(Object.keys(originalRows[0] ?? {}), config.tagColumn)
  const revisedTagColumn = resolveTagColumn(Object.keys(revisedRows[0] ?? {}), config.tagColumn)

  const normalize = (value: string): string => {
    let v = value
    if (config.trimWhitespace) v = v.trim().replace(/\s+/g, ' ')
    if (config.ignoreCase) v = v.toLowerCase()
    return v
  }

  const differences: DifferenceRow[] = []
  const seenTags = new Set<string>()

  const originalByTag = new Map<string, Record<string, string>>()
  const duplicateOriginalTags = new Set<string>()
  for (const row of originalRows) {
    const tag = row[originalTagColumn]?.replace(/\s+/g, '')
    if (!tag) continue
    if (originalByTag.has(tag)) duplicateOriginalTags.add(tag)
    originalByTag.set(tag, row)
  }

  const revisedByTag = new Map<string, Record<string, string>>()
  const duplicateRevisedTags = new Set<string>()
  for (const row of revisedRows) {
    const tag = row[revisedTagColumn]?.replace(/\s+/g, '')
    if (!tag) continue
    if (revisedByTag.has(tag)) duplicateRevisedTags.add(tag)
    revisedByTag.set(tag, row)
  }

  const headers = (rows: SheetRows, tagColumn: string) => {
    const set = new Set<string>()
    for (const row of rows) Object.keys(row).forEach((c) => set.add(c))
    set.delete(tagColumn)
    return [...set].filter((c) => !config.ignoredColumns.includes(c) && !c.startsWith('__EMPTY'))
  }
  const originalColumns = headers(originalRows, originalTagColumn)
  const revisedColumns = headers(revisedRows, revisedTagColumn)

  // "Earlier Tag No" exists only in the input: the output tool still uses the old tags.
  const earlierColumn = revisedColumns.some(isEarlierTag) ? undefined : originalColumns.find(isEarlierTag)
  const partner = new Map<string, string>() // input tag → output tag
  const claimed = new Set<string>()
  const claim = (tag: string, other: string) => {
    if (partner.has(tag) || claimed.has(other) || !revisedByTag.has(other)) return
    partner.set(tag, other)
    claimed.add(other)
  }
  if (earlierColumn) for (const [tag, row] of originalByTag) claim(tag, row[earlierColumn]?.replace(/\s+/g, '') ?? '')
  for (const tag of originalByTag.keys()) claim(tag, tag)

  const { pairs, onlyOriginal, onlyRevised } = pairColumns(
    originalColumns.filter((c) => c !== earlierColumn),
    revisedColumns.filter((c) => !isEarlierTag(c) || !earlierColumn),
  )
  // Different headings mean datasheet-against-tool, not two revisions of one register.
  const crossTemplate = earlierColumn !== undefined || pairs.some((p) => p.mapped)

  const rowPairs: { originalRow?: number; revisedRow?: number }[] = []
  for (const [tag, original] of originalByTag) {
    seenTags.add(tag)
    const other = partner.get(tag)
    const revised = other === undefined ? undefined : revisedByTag.get(other)
    const base = { tagNumber: tag, originalRow: rowOf(original), revisedRow: rowOf(revised) }
    rowPairs.push({ originalRow: base.originalRow, revisedRow: base.revisedRow })

    if (duplicateOriginalTags.has(tag) || (other !== undefined && duplicateRevisedTags.has(other))) {
      differences.push({ ...base, id: createId('diff'), columnName: originalTagColumn, originalValue: tag, revisedValue: other ?? null, changeType: 'error', errorMessage: 'Duplicate Tag Number found in one or both sheets.' })
      continue
    }
    if (!revised || other === undefined) {
      differences.push({ ...base, id: createId('diff'), columnName: originalTagColumn, originalValue: tag, revisedValue: null, changeType: 'removed' })
      continue
    }

    const found: DifferenceRow[] = []
    let agrees = false // does service or line number support an earlier-tag match?
    for (const pair of pairs) {
      if (isSerial(pair.original)) continue
      const originalValue = original[pair.original] ?? ''
      const values = pair.revised.map((c) => revised[c] ?? '')
      const revisedValue = values.find((v) => v !== '') ?? ''
      const verdict = crossTemplate
        ? judgeMapped(originalValue, values, pair)
        : normalize(originalValue) === normalize(revisedValue) ? 'same' : 'changed'
      if (verdict === 'same') {
        if (originalValue && /service|line/i.test(pair.original)) agrees = true
        continue
      }
      found.push({ ...base, id: createId('diff'), columnName: pair.original, revisedColumns: pair.revised, originalValue: originalValue || null, revisedValue: revisedValue || null, changeType: 'changed', confirm: verdict === 'confirm' })
    }
    if (other !== tag) {
      found.push({ ...base, id: createId('diff'), columnName: originalTagColumn, revisedColumns: [revisedTagColumn], originalValue: tag, revisedValue: other, changeType: 'changed', confirm: !agrees })
    }
    differences.push(...found)
  }

  for (const [tag, revised] of revisedByTag) {
    if (claimed.has(tag)) continue
    seenTags.add(tag)
    rowPairs.push({ revisedRow: rowOf(revised) })
    const duplicate = duplicateRevisedTags.has(tag)
    differences.push({ id: createId('diff'), tagNumber: tag, columnName: revisedTagColumn, originalValue: null, revisedValue: tag, revisedRow: rowOf(revised), changeType: duplicate ? 'error' : 'added', ...(duplicate && { errorMessage: 'Duplicate Tag Number found in one or both sheets.' }) })
  }

  const summary: ComparisonSummary = {
    totalTagsCompared: seenTags.size,
    changedCount: differences.filter((d) => d.changeType === 'changed').length,
    addedCount: differences.filter((d) => d.changeType === 'added').length,
    removedCount: differences.filter((d) => d.changeType === 'removed').length,
    errorCount: differences.filter((d) => d.changeType === 'error').length,
    unchangedCount: Math.max(
      seenTags.size -
        new Set(differences.filter((d) => d.changeType !== 'error').map((d) => d.tagNumber)).size,
      0,
    ),
    columnsCompared: pairs.filter((p) => !isSerial(p.original)).length,
  }

  differences.sort((a, b) => a.tagNumber.localeCompare(b.tagNumber) || a.columnName.localeCompare(b.columnName))

  return {
    id: createId('run'),
    runAt: new Date().toISOString(),
    config,
    summary,
    differences,
    onlyOriginalColumns: onlyOriginal,
    onlyRevisedColumns: onlyRevised,
    tagColumns: { original: originalTagColumn, revised: revisedTagColumn },
    columnPairs: pairs,
    rowPairs,
  }
}
