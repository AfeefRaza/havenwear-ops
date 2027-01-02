import { CheckCircle2, ChevronRight, FileSpreadsheet, ReceiptText, TriangleAlert } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { PageHeader } from '../components/AppShell'
import { SearchBox } from '../components/SearchBox'
import { useToast } from '../components/Toast'
import { Button, Card, EmptyState, ErrorNote, ListSkeleton, Pill, Segmented } from '../components/ui'
import { useProdItems, useRunSummaries } from '../data/production'
import { useAllProductionBills, useProducedCostLines, useSupplierPrices } from '../data/supplierBill'
import { formatDate, formatPKR } from '../domain/format'
import { matchesSearch, searchWords } from '../domain/search'
import {
  BILL_PARTS,
  billExportSheets,
  billLinesFor,
  billStatus,
  computeExpectedBill,
  type BillProdItem,
  type BillStatus,
  type ExpectedBill,
  type Invoices,
} from '../domain/supplierBill'
import { downloadBlob } from '../lib/download'
import { useOnline } from '../lib/hooks'
import { assertOnline, errorMessage } from '../lib/supabase'

type Filter = 'all' | 'difference' | 'no_invoice' | 'missing'

interface Row {
  id: string
  ref: string
  date: string
  bill: ExpectedBill
  invoices: Invoices | null
  status: BillStatus
  invoiced: number | null
  diff: number | null
}

/**
 * Bills: every production batch's expected supplier bill next to the invoices entered for it, with a
 * bulk Excel export. Same numbers as the bill on each production batch (shared calculation). Havenwear only.
 */
export default function Bills() {
  const runs = useRunSummaries()
  const items = useProdItems()
  const costLines = useProducedCostLines()
  const prices = useSupplierPrices()
  const bills = useAllProductionBills()
  const toast = useToast()
  const online = useOnline()
  const [filter, setFilter] = useState<Filter>('all')
  const [search, setSearch] = useState('')
  const [exporting, setExporting] = useState(false)
  const words = useMemo(() => searchWords(search), [search])

  const rows = useMemo<Row[] | null>(() => {
    if (!runs.data || !items.data || !costLines.data || !prices.data || !bills.data) return null
    const itemsByRun = new Map<string, BillProdItem[]>()
    for (const it of items.data) itemsByRun.set(it.run_id, [...(itemsByRun.get(it.run_id) ?? []), it])
    const invoiceByRun = new Map(bills.data.map((b) => [b.run_id, b]))
    return runs.data.map((r) => {
      const bill = computeExpectedBill(billLinesFor(itemsByRun.get(r.id) ?? [], costLines.data), prices.data)
      const invoices = invoiceByRun.get(r.id) ?? null
      return { id: r.id, ref: r.batch_ref, date: r.batch_date, bill, invoices, ...billStatus(bill, invoices) }
    })
  }, [runs.data, items.data, costLines.data, prices.data, bills.data])

  const billable = useMemo(() => (rows ?? []).filter((r) => r.status !== 'nothing'), [rows])
  const counts = {
    all: billable.length,
    difference: billable.filter((r) => r.status === 'difference').length,
    no_invoice: billable.filter((r) => r.status === 'no_invoice').length,
    missing: billable.filter((r) => r.bill.missing > 0).length,
  }
  const shown = billable
    .filter((r) => (filter === 'all' ? true : filter === 'missing' ? r.bill.missing > 0 : r.status === filter))
    .filter((r) => !words.length || matchesSearch(words, r.ref, ...BILL_PARTS.flatMap(({ part }) => r.bill[part].rows.map((x) => x.product))))
  const totals = shown.reduce(
    (t, r) => ({ expected: t.expected + r.bill.combined, invoiced: t.invoiced + (r.invoiced ?? 0), missing: t.missing + r.bill.missing }),
    { expected: 0, invoiced: 0, missing: 0 },
  )

  const exportAll = async () => {
    setExporting(true)
    try {
      assertOnline()
      const sheets = billExportSheets(billable.map((r) => ({ ref: r.ref, date: r.date, bill: r.bill, invoices: r.invoices })))
      const XLSX = await import('xlsx')
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheets.summary), 'Bills summary')
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheets.lines), 'Bill lines')
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheets.excluded), 'Not billed (ready-made)')
      const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer
      const stamp = new Date().toISOString().slice(0, 10)
      downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `havenwear-supplier-bills-${stamp}.xlsx`)
      toast({ tone: 'success', message: `Exported ${billable.length} bills` })
    } catch (e) {
      toast({ tone: 'error', message: errorMessage(e) })
    } finally {
      setExporting(false)
    }
  }

  const error = runs.error ?? items.error ?? costLines.error ?? prices.error ?? bills.error
  return (
    <>
      <PageHeader
        title="Supplier bills"
        subtitle="Expected vs invoiced, per production batch"
        actions={
          <Button icon={FileSpreadsheet} disabled={!online || !billable.length} loading={exporting} onClick={() => void exportAll()}>
            Export all
          </Button>
        }
      />
      {rows == null ? (
        error ? (
          <ErrorNote error={error} onRetry={() => void Promise.all([runs.refetch(), items.refetch(), costLines.refetch(), prices.refetch(), bills.refetch()])} />
        ) : (
          <ListSkeleton rows={4} />
        )
      ) : !billable.length ? (
        <EmptyState icon={ReceiptText} title="No bills yet">
          A bill appears here for every batch pushed to production.
        </EmptyState>
      ) : (
        <div className="flex flex-col gap-3">
          <Card className="tabular grid grid-cols-3 gap-2 text-center">
            <Total label="Expected" value={`${formatPKR(totals.expected)}${totals.missing ? '+' : ''}`} />
            <Total label="Invoiced" value={formatPKR(totals.invoiced)} />
            <Total label="Bills with a difference" value={String(shown.filter((r) => r.status === 'difference').length)} warn />
          </Card>
          {counts.missing > 0 && (
            <p className="flex items-start gap-1.5 px-1 text-xs text-warn">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              {counts.missing} bill{counts.missing === 1 ? ' has' : 's have'} missing prices, so those expected amounts are incomplete.{' '}
              <Link to="/more/settings" className="font-semibold underline">
                Set denim &amp; printing prices
              </Link>
            </p>
          )}
          <Segmented
            label="Show"
            value={filter}
            onChange={setFilter}
            options={[
              { id: 'all', label: 'All', count: counts.all },
              { id: 'difference', label: 'Differences', count: counts.difference },
              { id: 'no_invoice', label: 'No invoice', count: counts.no_invoice },
              { id: 'missing', label: 'Missing prices', count: counts.missing },
            ]}
          />
          <SearchBox value={search} onChange={setSearch} placeholder="Search batch or product…" />
          {!shown.length && <p className="py-6 text-center text-sm text-muted">No bills match.</p>}
          <ul className="flex flex-col gap-2">
            {shown.map((r) => (
              <li key={r.id}>
                <BillRowCard r={r} />
              </li>
            ))}
          </ul>
          <p className="px-1 text-xs text-muted">
            <strong>Export all</strong> saves every bill (not just the ones shown) as an Excel file with three sheets: a summary per batch, every bill line, and
            the ready-made products left out. Tap a batch to see its full bill and enter invoices.
          </p>
        </div>
      )}
    </>
  )
}

function Total({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div>
      <div className="text-[11px] text-muted">{label}</div>
      <div className={`text-sm font-semibold ${warn && value !== '0' ? 'text-bad' : ''}`}>{value}</div>
    </div>
  )
}

function BillRowCard({ r }: { r: Row }) {
  const parts = BILL_PARTS.filter(({ part }) => r.bill[part].rows.length > 0)
  return (
    <Link to={`/production/${r.id}`} className="block">
      <Card className="flex flex-col gap-2 p-3">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <div className="font-semibold">Batch {r.ref}</div>
            <div className="text-xs text-muted">{formatDate(r.date)}</div>
          </div>
          {r.status === 'difference' ? (
            <Pill tone="bad">Invoice {r.diff != null && r.diff > 0 ? '+' : ''}{formatPKR(r.diff)}</Pill>
          ) : r.status === 'match' ? (
            <Pill tone="ok" icon={CheckCircle2}>Invoice matches</Pill>
          ) : (
            <Pill tone="neutral">No invoice yet</Pill>
          )}
          <ChevronRight className="size-4 text-muted" aria-hidden />
        </div>
        <dl className="tabular grid gap-1 text-xs">
          {parts.map(({ part, label, field }) => {
            const s = r.bill[part]
            const actual = r.invoices?.[field] ?? null
            return (
              <div key={part} className="flex justify-between gap-2">
                <dt className="text-muted">
                  {label} · {s.pieces} pcs
                </dt>
                <dd>
                  {formatPKR(s.subtotal)}
                  {s.missing ? '+' : ''}
                  {actual != null && <span className="text-muted"> · invoice {formatPKR(actual)}</span>}
                </dd>
              </div>
            )
          })}
          <div className="flex justify-between gap-2 border-t border-border pt-1 text-sm font-semibold">
            <dt>Combined expected</dt>
            <dd>
              {formatPKR(r.bill.combined)}
              {r.bill.missing ? '+' : ''}
            </dd>
          </div>
        </dl>
        {r.bill.missing > 0 && (
          <span className="text-xs font-semibold text-warn">
            {r.bill.missing} price{r.bill.missing === 1 ? '' : 's'} missing
          </span>
        )}
      </Card>
    </Link>
  )
}
