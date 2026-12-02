import { Search, X } from 'lucide-react'

/** The app's search field (same look everywhere), with a clear button. */
export function SearchBox({
  value,
  onChange,
  placeholder = 'Search products…',
  label = 'Search products',
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  label?: string
}) {
  return (
    <label className="relative block">
      <span className="sr-only">{label}</span>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted" aria-hidden />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        enterKeyHint="search"
        className="min-h-11 w-full rounded-xl border border-border bg-surface pl-10 pr-10 text-base focus:border-info focus:outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-lg text-muted hover:bg-surface-2"
        >
          <X className="size-4" aria-hidden />
        </button>
      )}
    </label>
  )
}
