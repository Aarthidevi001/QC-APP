import { normalizeHeader } from '@/excel/utils/tagDetection'

/** Columns that mean the same thing under different headings (IPDS datasheet ↔ SPI export).
 * Keys and targets are headings without units/punctuation. Add new pairs here. */
const SYNONYMS: Record<string, { targets: string[]; scale?: number }> = {
  SERVICE: { targets: ['INSTRUMENTSERVICE'] },
  PIDNO: { targets: ['PIDDRAWING'] },
  LINENUMBEREQUIPMENTNO: { targets: ['LINENUMBERNAME', 'PROCESSEQUIPMENT'] },
  MINPRESSURE: { targets: ['UPSTREAMPRESSUREMINIMUM'] },
  OPERATINGPRESSURE: { targets: ['UPSTREAMPRESSURENORMAL'] },
  MAXPRESSURE: { targets: ['UPSTREAMPRESSUREMAXIMUM'] },
  DESIGNPRESSURE: { targets: ['DESIGNPRESSUREMAXIMUM'] },
  OPERATINGTEMPERATURE: { targets: ['TEMPERATURENORMAL'] },
  DESIGNTEMPERATURE: { targets: ['TEMPERATUREMAXIMUM', 'DESIGNTEMPERATUREMAXIMUM'] },
  DENSITY: { targets: ['SPECIFICGRAVITYNORMAL'], scale: 1000 },
  VISCOSITY: { targets: ['VISCOSITYNORMAL'] },
}

export interface ColumnPair {
  original: string
  revised: string[]
  /** Multiply the revised value by this before comparing (specific gravity → kg/m3). */
  scale: number
  /** True when the two headings differ and were paired through SYNONYMS. */
  mapped: boolean
}

export const isEarlierTag = (column: string) => /^(EARLIER|OLD|PREVIOUS)TAG(NO|NUMBER)?$/.test(normalizeHeader(column))
export const isSerial = (column: string) => /^(SR|SL|S)(NO|NUMBER)$/.test(normalizeHeader(column))
const withoutUnits = (column: string) => normalizeHeader(column.split('(')[0] ?? column)

export function pairColumns(original: string[], revised: string[]) {
  const free = new Set(revised)
  const pairs: ColumnPair[] = []
  const take = (column: string, targets: string[], scale: number, mapped: boolean) => {
    targets.forEach((t) => free.delete(t))
    pairs.push({ original: column, revised: targets, scale, mapped })
  }
  const unpaired = original.filter((column) => {
    const same = [...free].find((r) => normalizeHeader(r) === normalizeHeader(column))
    if (same) take(column, [same], 1, false)
    return !same
  })
  const onlyOriginal = unpaired.filter((column) => {
    const rule = SYNONYMS[withoutUnits(column)]
    const targets = (rule?.targets ?? []).flatMap((t) => [...free].filter((r) => normalizeHeader(r) === t))
    if (targets.length) take(column, targets, rule?.scale ?? 1, true)
    return !targets.length
  })
  return { pairs, onlyOriginal, onlyRevised: [...free] }
}

const squash = (v: string) => v.toUpperCase().replace(/SHEET|\s/g, '')
const asNumber = (v: string) => (v.trim() !== '' && !Number.isNaN(Number(v)) ? Number(v) : null)

export type Verdict = 'same' | 'changed' | 'confirm'

/** Verdict for a pair of headings that differ (datasheet against tool export). */
export function judgeMapped(input: string, outputs: string[], pair: ColumnPair): Verdict {
  if (!input || input === '-') return 'same' // nothing to carry into the tool
  const filled = outputs.filter((v) => v !== '')
  if (!filled.length) return input === '0' ? 'same' : 'changed'
  const a = asNumber(input)
  const range = /^(-?[\d.]+)\s*~\s*(-?[\d.]+)$/.exec(input)
  for (const output of filled) {
    const b = asNumber(output)
    if (a !== null && b !== null) {
      // The tool rounds pressures to one decimal (4.95 is stored as 5).
      const slack = /pressure/i.test(pair.original) && Math.abs(a) >= 1 ? 0.05 : 0
      if (Math.abs(a - b * pair.scale) <= slack + 1e-6) return a === 0 && pair.scale !== 1 ? 'confirm' : 'same'
    } else if (squash(input) === squash(output)) return 'same'
    if (range && b !== null && b >= Number(range[1]) && b <= Number(range[2])) return 'confirm'
  }
  return 'changed'
}
