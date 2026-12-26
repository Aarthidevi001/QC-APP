import type { ComparisonResult } from '@/excel/types/domain'
import { normalizeHeader } from '@/excel/utils/tagDetection'

export const COLOURS = {
  update: ['FFFFFF00', 'Yellow', 'Values differ: update this value / tag'],
  confirm: ['FFFFC000', 'Orange', 'Confirm first, then update'],
  missing: ['FFFF9999', 'Red', 'Tag is in this file only (missing in output)'],
  extra: ['FF92D050', 'Green', 'Tag is in this file only (added, not in input)'],
  column: ['FF9DC3E6', 'Blue', 'Column has no matching column in the other file'],
  error: ['FFD9B3FF', 'Purple', 'Duplicate tag: not compared'],
} as const

/** Returns a copy of the uploaded workbook, formatting kept, with the differences coloured. */
export async function highlightWorkbook(file: File, result: ComparisonResult, side: 'original' | 'revised'): Promise<Blob> {
  if (/\.xls$/i.test(file.name)) throw new Error('Highlighting needs .xlsx or .xlsm. Save the .xls file as .xlsx and upload again.')
  const ExcelJS = (await import('exceljs')).default
  const book = new ExcelJS.Workbook()
  await book.xlsx.load(await file.arrayBuffer())
  const isInput = side === 'original'
  const sheet = book.getWorksheet(isInput ? result.config.originalSheet : result.config.revisedSheet)
  if (!sheet) throw new Error('The compared worksheet could not be found.')

  const columns = new Map<string, number>()
  sheet.getRow(1).eachCell((cell, n) => {
    const key = normalizeHeader(cell.text)
    if (!columns.has(key)) columns.set(key, n)
  })
  const mark = (row: number, column: string, kind: keyof typeof COLOURS, note: string) => {
    const n = columns.get(normalizeHeader(column))
    if (!n) return
    const cell = sheet.getCell(row, n)
    // A new style object: ExcelJS shares styles between cells.
    cell.style = { ...cell.style, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOURS[kind][0] } } }
    cell.note = note
  }

  for (const d of result.differences) {
    const row = isInput ? d.originalRow : d.revisedRow
    if (!row) continue
    if (d.changeType === 'changed') {
      const kind = d.confirm ? 'confirm' : 'update'
      const other = isInput ? d.revisedValue : d.originalValue
      const note = `${d.confirm ? 'Confirm' : 'Update'}. ${isInput ? 'Output now' : 'Input value'}: ${other ?? '(blank)'}`
      const targets = isInput ? [d.columnName] : (d.revisedColumns ?? [d.columnName])
      targets.forEach((column) => mark(row, column, kind, note))
    } else {
      const kind = d.changeType === 'removed' ? 'missing' : d.changeType === 'added' ? 'extra' : 'error'
      mark(row, d.columnName, kind, COLOURS[kind][2])
    }
  }
  for (const column of (isInput ? result.onlyOriginalColumns : result.onlyRevisedColumns) ?? []) {
    mark(1, column, 'column', isInput ? 'No matching column in output' : 'Added column: not in input')
  }

  const legend = book.addWorksheet('QC Legend')
  legend.columns = [{ width: 12 }, { width: 60 }]
  for (const [argb, name, meaning] of Object.values(COLOURS)) {
    legend.addRow([name, meaning]).getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb } }
  }
  legend.addRow(['', 'No colour = no change found, or column not compared. Hover a coloured cell to see the other value.'])

  return new Blob([await book.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}
