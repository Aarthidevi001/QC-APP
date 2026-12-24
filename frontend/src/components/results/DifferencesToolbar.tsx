import { SearchIcon } from '@/components/ui/icons'
import type { UseDifferenceFiltersResult } from '@/hooks/useDifferenceFilters'

export function DifferencesToolbar({ filters, setQuery, clear }: UseDifferenceFiltersResult) {
  const hasActiveFilters = filters.query !== ''

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="relative w-full sm:max-w-xs">
        <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
        <input
          type="search"
          value={filters.query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search tag, column, or value…"
          aria-label="Search differences"
          className="h-9 w-full rounded-lg border border-line-strong bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-ink-faint focus:border-brand-500"
        />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {hasActiveFilters && (
          <button type="button" onClick={clear} className="px-2 text-xs font-medium text-ink-faint underline hover:text-ink">
            Clear
          </button>
        )}
      </div>
    </div>
  )
}
