import { CheckCircle2, ReceiptText, TriangleAlert } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { ProdItemT } from '../data/production'
import { useBatchItems } from '../data/queries'
import { useProductionBill, useSaveProductionBill, useSupplierPrices } from '../data/supplierBill'
import { formatPKR } from '../domain/format'
import { compareInvoice, computeExpectedBill, unitCostFromLines, type BillLine, type BillSection, type ExpectedBill } from '../domain/supplierBill'
import { cn, useOnline } from '../lib/hooks'
import { Sheet } from './Sheet'
import { Button, Card, Pill, TextField } from './ui'

type Part = 'garment' | 'denim' | 'printing'
const PARTS: { part: Part; title: string; field: 'garment_invoice_pkr' | 'denim_invoice_pkr' | 'print_invoice_pkr' }[] = [
  { part: 'garment', title: 'Garment supplier', field: 'garment_invoice_pkr' },
  { part: 'denim', title: 'Denim supplier', field: 'denim_invoice_pkr' },
  { part: 'printing', title: 'Printing on graphic denim', field: 'print_invoice_pkr' },
]

/**
 * Expected supplier bill for a production batch (Havenwear only): what the garment supplier, the denim
 * supplier and the printing on graphic denim should cost, product by product, plus the actual invoices
 * entered here with any difference highlighted. Reads only — production, batches and stock are untouched.
 */
export function SupplierBillCard({ runId, batchId, batchRef, items }: { runId: string; batchId: string; batchRef: string; items: readonly ProdItemT[] }) {
  const batchItems = useBatchItems(batchId)
  const prices = useSupplierPrices()
  const invoice = useProductionBill(runId)
  const [open, setOpen] = useState(false)

  const bill = useMemo<ExpectedBill | null>(() => {
    if (!batchItems.data || !prices.data) return null
    const byItem = new Map<string, { qty: number; unit_cost_pkr: number }[]>()
    for (const b of batchItems.data) {
      if (!b.production_item_id || b.status === 'cancelled') continue
      byItem.set(b.production_item_id, [...(byItem.get(b.production_item_id) ?? []), b])
    }
    const lines: BillLine[] = items.map((p) => ({
      key: p.id,
      title: p.product_title,
      variant: p.variant_title,
      color: p.color,
      size: p.size ?? p.variant_title,
      qty: p.qty_required,
      unitCost: unitCostFromLines(byItem.get(p.id) ?? []),
    }))
    return computeExpectedBill(lines, prices.data)
  }, [batchItems.data, prices.data, items])

  if (!bill) return null
  const inv = invoice.data
  const shown = PARTS.filter(({ part }) => bill[part].rows.length > 0)
  if (!shown.length && !bill.excluded.length) return null

  return (
    <Card className="mt-3 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold">
          <ReceiptText className="size-4" aria-hidden /> Expected supplier bill
        </h2>
        {bill.missing > 0 ? (
          <Pill tone="warn" icon={TriangleAlert}>{bill.missing} price{bill.missing === 1 ? '' : 's'} missing</Pill>
        ) : (
          <Pill tone="ok" icon={CheckCircle2}>All prices known</Pill>
        )}
      </div>
      <dl className="tabular flex flex-col gap-1.5 text-sm">
        {shown.map(({ part, title, field }) => (
          <SummaryRow key={part} title={title} section={bill[part]} actual={inv?.[field] ?? null} />
        ))}
        <div className="flex items-baseline justify-between border-t border-border pt-1.5 font-semibold">
          <dt>Combined expected cost</dt>
          <dd>{formatPKR(bill.combined)}{bill.missing > 0 ? '+' : ''}</dd>
        </div>
      </dl>
      <Button icon={ReceiptText} onClick={() => setOpen(true)}>
        See breakdown & enter invoices
      </Button>
      <BillSheet open={open} onOpenChange={setOpen} runId={runId} batchRef={batchRef} bill={bill} invoice={inv ?? null} />
    </Card>
  )
}

function SummaryRow({ title, section, actual }: { title: string; section: BillSection; actual: number | null }) {
  const c = actual != null ? compareInvoice(section.subtotal, actual) : null
  return (
    <div className="flex items-baseline justify-between gap-2">
      <dt className="text-muted">
        {title} <span className="text-xs">· {section.pieces} pcs</span>
      </dt>
      <dd className="text-right">
        {formatPKR(section.subtotal)}
        {section.missing > 0 ? '+' : ''}
        {c && <span className={cn('ml-2 text-xs font-semibold', c.status === 'match' ? 'text-ok' : 'text-bad')}>{c.status === 'match' ? 'invoice matches' : `invoice ${c.diff > 0 ? '+' : ''}${formatPKR(c.diff)}`}</span>}
      </dd>
    </div>
  )
}

function BillSheet({
  open,
  onOpenChange,
  runId,
  batchRef,
  bill,
  invoice,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  runId: string
  batchRef: string
  bill: ExpectedBill
  invoice: { garment_invoice_pkr: number | null; denim_invoice_pkr: number | null; print_invoice_pkr: number | null } | null
}) {
  const save = useSaveProductionBill()
  const online = useOnline()
  const [form, setForm] = useState<Record<string, string>>({})
  const [wasOpen, setWasOpen] = useState(false)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open)
      setForm({
        garment_invoice_pkr: invoice?.garment_invoice_pkr != null ? String(invoice.garment_invoice_pkr) : '',
        denim_invoice_pkr: invoice?.denim_invoice_pkr != null ? String(invoice.denim_invoice_pkr) : '',
        print_invoice_pkr: invoice?.print_invoice_pkr != null ? String(invoice.print_invoice_pkr) : '',
      })
  }
  const parse = (s: string | undefined) => {
    const t = (s ?? '').replace(/,/g, '').trim()
    if (!t) return null
    const n = Number(t)
    return Number.isFinite(n) && n >= 0 && n <= 100_000_000 ? Math.round(n * 100) / 100 : NaN
  }
  const values = Object.fromEntries(PARTS.map(({ field }) => [field, parse(form[field])])) as Record<string, number | null>
  const invalid = Object.values(values).some((v) => v != null && Number.isNaN(v))
  const shown = PARTS.filter(({ part }) => bill[part].rows.length > 0)

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={`Expected bill · batch ${batchRef}`}
      description="Only products sent to production. Returns and ready-made products are left out. Missing prices are flagged, never guessed."
      footer={
        <Button
          variant="primary"
          size="lg"
          block
          disabled={!online || invalid}
          loading={save.isPending}
          onClick={() =>
            save.mutate(
              { run_id: runId, garment_invoice_pkr: values.garment_invoice_pkr ?? null, denim_invoice_pkr: values.denim_invoice_pkr ?? null, print_invoice_pkr: values.print_invoice_pkr ?? null },
              { onSuccess: () => onOpenChange(false) },
            )
          }
        >
          Save invoice amounts
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        {shown.map(({ part, title, field }) => {
          const s = bill[part]
          const actual = values[field]
          const c = actual != null && !Number.isNaN(actual) ? compareInvoice(s.subtotal, actual) : null
          return (
            <section key={part} className="flex flex-col gap-2">
              <h3 className="flex items-baseline justify-between text-sm font-bold">
                {title}
                <span className="tabular">
                  {formatPKR(s.subtotal)}
                  {s.missing > 0 ? '+' : ''}
                </span>
              </h3>
              <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
                {s.rows.map((r) => (
                  <li key={r.key} className="flex items-start gap-2 px-3 py-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <div className="font-medium leading-snug">{r.product}</div>
                      <div className="text-xs text-muted">{[r.color, r.size].filter(Boolean).join(' · ') || '—'}</div>
                      {r.note && <div className={cn('mt-0.5 text-xs', r.unit == null ? 'font-semibold text-bad' : 'text-muted')}>{r.note}</div>}
                    </div>
                    <div className="tabular shrink-0 text-right text-xs">
                      <div className="text-muted">
                        {r.qty} × {r.unit != null ? formatPKR(r.unit) : <span className="font-semibold text-bad">price missing</span>}
                      </div>
                      <div className="text-sm font-semibold">{formatPKR(r.total)}</div>
                    </div>
                  </li>
                ))}
              </ul>
              {s.missing > 0 && (
                <p className="text-xs text-warn">
                  {s.missing} price{s.missing === 1 ? ' is' : 's are'} missing, so this expected amount is incomplete.
                </p>
              )}
              <TextField
                label={`Actual ${title.toLowerCase()} invoice (PKR)`}
                inputMode="decimal"
                placeholder="Not received yet"
                value={form[field] ?? ''}
                onChange={(e) => setForm((f) => ({ ...f, [field]: e.target.value }))}
                error={actual != null && Number.isNaN(actual) ? 'Enter an amount like 45000' : undefined}
              />
              {c && (
                <p
                  role="status"
                  className={cn('rounded-xl p-2 text-xs font-semibold', c.status === 'match' ? 'bg-ok-bg text-ok' : 'bg-bad-bg text-bad')}
                >
                  {c.status === 'match'
                    ? 'Invoice matches the expected bill.'
                    : `Invoice is ${formatPKR(Math.abs(c.diff))} ${c.status === 'over' ? 'more' : 'less'} than expected${c.pct != null ? ` (${(Math.abs(c.pct) * 100).toFixed(1)}%)` : ''}.`}
                  {s.missing > 0 && c.status !== 'match' ? ' Some expected prices are missing, so part of this difference may be those.' : ''}
                </p>
              )}
            </section>
          )
        })}

        <div className="tabular flex items-baseline justify-between rounded-xl bg-surface-2 p-3 text-sm font-bold">
          <span>Combined expected cost</span>
          <span>
            {formatPKR(bill.combined)}
            {bill.missing > 0 ? '+' : ''}
          </span>
        </div>

        {bill.excluded.length > 0 && (
          <section className="flex flex-col gap-1 text-xs text-muted">
            <h3 className="font-semibold text-text">Not on the bill (ready-made)</h3>
            {bill.excluded.map((e) => (
              <span key={e.key}>
                {e.product} {[e.color, e.size].filter(Boolean).join(' · ')} × {e.qty}
              </span>
            ))}
          </section>
        )}
        <p className="text-xs text-muted">
          Garment costs come from each line's category or rule cost (Settings → Categories / Rules). Denim and printing prices are set in{' '}
          <Link to="/more/settings" className="font-semibold text-info underline-offset-2 hover:underline">
            Settings → Supplier bill prices
          </Link>
          .
        </p>
      </div>
    </Sheet>
  )
}
