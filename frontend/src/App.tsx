import { useState } from 'react'
import { AppShell } from '@/components/layout/AppShell'
import ExcelApp from '@/excel/App'
import PdfApp from '@/PdfApp'

const TABS = [
  { id: 'excel', label: 'Excel Comparison' },
  { id: 'pdf', label: 'PDF Comparison' },
] as const

export default function App() {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('excel')

  return (
    <AppShell>
      <div role="tablist" className="mb-8 flex gap-2 border-b border-line">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`-mb-px border-b-4 px-5 py-3 text-sm font-semibold ${tab === id ? 'border-brand-700 text-brand-800' : 'border-transparent text-ink-faint hover:text-ink'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {/* Both stay mounted so uploads and results survive switching tabs. */}
      <div hidden={tab !== 'excel'}><ExcelApp /></div>
      <div hidden={tab !== 'pdf'}><PdfApp /></div>
    </AppShell>
  )
}
