import type { ComparisonResult, DifferenceRow } from '@/excel/types/domain'
import type { SheetRows } from '@/excel/utils/workbook'
import { COLOURS } from './highlightWorkbook'
import { isSerial } from './matching'

const byRowNumber = (rows: SheetRows) =>
  new Map(rows.map((r) => [((r as { __rowNum__?: number }).__rowNum__ ?? -1) + 1, r]))
/** Numbers stay numbers, so Excel filters and sorts them properly. */
const typed = (v: string) => (v !== '' && String(Number(v)) === v ? Number(v) : v)

interface Column {
  header: string
  value: (input?: Record<string, string>, output?: Record<string, string>) => string
  /** Input column whose difference colours this cell. */
  compared?: string
  unmatched?: boolean
  note?: string
}

/** One sheet, one row per tag, each compared field as "X - Input" next to "X - Output". */
export async function buildSideBySide(result: ComparisonResult, inputRows: SheetRows, outputRows: SheetRows): Promise<Blob> {
  const ExcelJS = (await import('exceljs')).default
  const inputs = byRowNumber(inputRows)
  const outputs = byRowNumber(outputRows)
  const { tagColumns, columnPairs = [] } = result
  if (!tagColumns) throw new Error('Please run the comparison again.')

  const columns: Column[] = [
    { header: 'Tag Number - Input', value: (i) => i?.[tagColumns.original] ?? '', compared: tagColumns.original },
    { header: 'Tag Number - Output', value: (_, o) => o?.[tagColumns.revised] ?? '', compared: tagColumns.original },
  ]
  for (const pair of columnPairs.filter((p) => !isSerial(p.original))) {
    const name = pair.original.replace(/\s+/g, ' ')
    columns.push(
      { header: `${name} - Input`, value: (i) => i?.[pair.original] ?? '', compared: pair.original },
      {
        header: `${name} - Output`,
        value: (_, o) => pair.revised.map((c) => o?.[c] ?? '').find((v) => v !== '') ?? '',
        compared: pair.original,
        note: pair.mapped ? `Output column: ${pair.revised.join(' / ')}${pair.scale !== 1 ? ` (compared × ${pair.scale})` : ''}` : undefined,
      },
    )
  }
  for (const c of result.onlyOriginalColumns ?? []) {
    if (!isSerial(c)) columns.push({ header: `${c.replace(/\s+/g, ' ')} - Input only`, value: (i) => i?.[c] ?? '', unmatched: true })
  }
  for (const c of result.onlyRevisedColumns ?? []) columns.push({ header: `${c} - Output only`, value: (_, o) => o?.[c] ?? '', unmatched: true })

  const book = new ExcelJS.Workbook()
  const sheet = book.addWorksheet('Input vs Output', { views: [{ state: 'frozen', xSplit: 4, ySplit: 1 }] })
  const header = sheet.addRow(['Sr No', 'Status', ...columns.slice(0, 2).map((c) => c.header), 'Fields to check', ...columns.slice(2).map((c) => c.header)])
  const ordered: (Column | null)[] = [null, null, columns[0]!, columns[1]!, null, ...columns.slice(2)]

  const solid = (argb: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb } })
  const thin = { style: 'thin' as const, color: { argb: 'FFBFBFBF' } }
  const border = { top: thin, left: thin, bottom: thin, right: thin }

  result.rowPairs?.forEach((pair, index) => {
    const input = pair.originalRow ? inputs.get(pair.originalRow) : undefined
    const output = pair.revisedRow ? outputs.get(pair.revisedRow) : undefined
    const diffs = result.differences.filter((d) => (pair.originalRow ? d.originalRow === pair.originalRow : d.revisedRow === pair.revisedRow))
    const has = (type: DifferenceRow['changeType']) => diffs.some((d) => d.changeType === type)
    const changed = diffs.filter((d) => d.changeType === 'changed')
    const status = has('error') ? 'Duplicate tag' : has('removed') ? 'Missing in output' : has('added') ? 'Added in output'
      : changed.some((d) => !d.confirm) ? 'Update' : changed.length ? 'Confirm' : 'No change'
    const fields = changed.map((d) => (d.columnName === tagColumns.original ? 'Tag Number' : d.columnName.replace(/\s+/g, ' '))).join(', ')
    const row = sheet.addRow([index + 1, status, typed(columns[0]!.value(input, output)), typed(columns[1]!.value(input, output)), fields,
      ...columns.slice(2).map((c) => typed(c.value(input, output)))])

    const whole = status === 'Missing in output' ? 'missing' : status === 'Added in output' ? 'extra' : status === 'Duplicate tag' ? 'error' : null
    ordered.forEach((column, n) => {
      const cell = row.getCell(n + 1)
      cell.border = border
      const diff = changed.find((d) => d.columnName === column?.compared)
      const kind = whole && (n === 1 || column?.compared === tagColumns.original) ? whole : diff ? (diff.confirm ? 'confirm' : 'update') : null
      if (kind) cell.fill = solid(COLOURS[kind][0])
    })
    if (status === 'Update' || status === 'Confirm') row.getCell(2).fill = solid(COLOURS[status === 'Update' ? 'update' : 'confirm'][0])
  })

  header.height = 32
  header.eachCell((cell, n) => {
    const column = ordered[n - 1]
    cell.font = { bold: true, color: { argb: column?.unmatched ? 'FF000000' : 'FFFFFFFF' } }
    cell.fill = solid(column?.unmatched ? COLOURS.column[0] : column?.header.includes('- Output') ? 'FF1C6B45' : 'FF004B1A')
    cell.alignment = { vertical: 'middle', wrapText: true }
    cell.border = border
    if (column?.note) cell.note = column.note
  })
  sheet.columns.forEach((c, n) => { c.width = n === 0 ? 7 : n === 4 ? 34 : 22 })
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ordered.length } }

  const legend = book.addWorksheet('QC Legend')
  legend.columns = [{ width: 12 }, { width: 60 }]
  for (const [argb, name, meaning] of Object.values(COLOURS)) legend.addRow([name, meaning]).getCell(1).fill = solid(argb)

  return new Blob([await book.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}
