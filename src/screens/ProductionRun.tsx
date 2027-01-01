import { CheckCircle2, ClipboardCopy, FileCheck2, FileClock, History, PackageCheck, Undo2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { PageHeader } from '../components/AppShell'
import { DtfBadge, DtfReadySheet, IssueLine, ItemHeader, ProductionBar } from '../components/ProductionBits'
import { DenimOrderCard } from '../components/DenimOrderCard'
import { ReceiveBatchSheet } from '../components/ReceiveBatchSheet'
import { SearchBox } from '../components/SearchBox'
import { Sheet } from '../components/Sheet'
import { SupplierBillCard } from '../components/SupplierBillCard'
import { useToast } from '../components/Toast'
import { Button, Card, EmptyState, ListSkeleton, SectionTitle, Stepper } from '../components/ui'
import { useBatchItems, useCategories } from '../data/queries'
import {
  useEvents,
  useIssues,
  useProdItems,
  useReceive,
  useResolveIssue,
  useRunSummaries,
  useSetDtfReady,
  type ProdItemT,
} from '../data/production'
import { formatDate } from '../domain/format'
import { EVENT_LABEL, ISSUE_LABEL, itemProgress, ROLE_LABEL, type IssueKind } from '../domain/production'
import { formatProductionList } from '../domain/productionList'
import { matchesSearch, searchWords } from '../domain/search'
import { copyText } from '../lib/clipboard'
import { useOnline } from '../lib/hooks'

const timeFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })

export default function ProductionRun() {
  const { id = '' } = useParams()
  const runs = useRunSummaries()
  const items = useProdItems(id)
  const issues = useIssues(id)
  const events = useEvents(id)
  const setDtf = useSetDtfReady()
  const resolve = useResolveIssue()
  const online = useOnline()
  const [receiving, setReceiving] = useState<ProdItemT | null>(null)
  const [readyFor, setReadyFor] = useState<{ id: string; batch_ref: string } | null>(null)
  const [receivingBatch, setReceivingBatch] = useState(false)
  const [search, setSearch] = useState('')
  const words = useMemo(() => searchWords(search), [search])
  const run = runs.data?.find((r) => r.id === id)
  const outstanding = (items.data ?? []).reduce((s, i) => s + (i.qty_required > 0 ? itemProgress(i).notReceived : 0), 0)
  const itemById = useMemo(() => new Map((items.data ?? []).map((i) => [i.id, i])), [items.data])
  const openIssues = (issues.data ?? []).filter((q) => q.status !== 'resolved')

  if (runs.isPending) return <><PageHeader title="Production" back /><ListSkeleton /></>
  if (!run) return <><PageHeader title="Production" back /><EmptyState icon={X} title="Not found">This production batch no longer exists.</EmptyState></>

  return (
    <>
      <PageHeader title={`Batch ${run.batch_ref}`} back subtitle={`${formatDate(run.batch_date)} · pushed ${timeFmt.format(new Date(run.pushed_at))}`} />
      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <DtfBadge status={run.dtf_status} needsDtf={run.needs_dtf} meters={run.dtf_meters} />
          <Link to={`/batches/${run.batch_id}`} className="text-xs font-medium text-info underline-offset-2 hover:underline">
            Open batch →
          </Link>
        </div>
        <ProductionBar required={run.required} ready={run.ready} received={run.received} />
        <dl className="tabular grid grid-cols-2 gap-2 text-sm">
          <Row label="Supplier required" value={run.required} />
          <Row label="Pending production" value={Math.max(run.required - run.ready, 0)} />
          <Row label="Ready but not received" value={run.ready_not_received} warn />
          <Row label="Front / back prints" value={`${run.front_prints} / ${run.back_prints}`} />
        </dl>
        {outstanding > 0 && (
          <Button variant="primary" icon={PackageCheck} disabled={!online} onClick={() => setReceivingBatch(true)}>
            Receive batch · {outstanding} pc{outstanding === 1 ? '' : 's'} to receive
          </Button>
        )}
        <CopyListButton batchId={run.batch_id} items={items.data ?? []} />
        {run.needs_dtf && (
          <Button
            variant={run.dtf_status === 'file_ready' ? 'secondary' : 'ok'}
            icon={run.dtf_status === 'file_ready' ? FileClock : FileCheck2}
            disabled={!online}
            loading={setDtf.isPending}
            onClick={() => (run.dtf_status === 'file_ready' ? setDtf.mutate({ run: run.id, ready: false }) : setReadyFor(run))}
          >
            {run.dtf_status === 'file_ready' ? 'Mark DTF file NOT ready (removes its meterage)' : 'Mark DTF file ready (on behalf of DTF)'}
          </Button>
        )}
      </Card>
      <RunDenimOrder batchId={run.batch_id} batchRef={run.batch_ref} />
      <SupplierBillCard runId={run.id} batchId={run.batch_id} batchRef={run.batch_ref} items={items.data ?? []} />
      <DtfReadySheet run={readyFor} onClose={() => setReadyFor(null)} />

      {openIssues.length > 0 && (
        <>
          <SectionTitle>Open problems</SectionTitle>
          <Card className="flex flex-col gap-3">
            {openIssues.map((q) => (
              <div key={q.id} className="flex flex-col gap-2 border-b border-border pb-3 last:border-0 last:pb-0">
                <IssueLine issue={q} item={itemById.get(q.item_id)} />
                <Button variant="ghost" icon={CheckCircle2} disabled={!online} onClick={() => resolve.mutate({ issue: q.id })}>
                  Mark solved
                </Button>
              </div>
            ))}
          </Card>
        </>
      )}

      <SectionTitle>Products</SectionTitle>
      <div className="mb-3">
        <SearchBox value={search} onChange={setSearch} />
      </div>
      {items.isPending ? (
        <ListSkeleton />
      ) : (
        <ul className="flex flex-col gap-2">
          {words.length > 0 && !(items.data ?? []).some((i) => i.qty_required > 0 && matchesSearch(words, i.product_title, i.variant_title, i.size, i.color)) && (
            <li className="py-6 text-center text-sm text-muted">No products match “{search.trim()}”.</li>
          )}
          {(items.data ?? []).filter((i) => i.qty_required > 0 && matchesSearch(words, i.product_title, i.variant_title, i.size, i.color)).map((it) => {
            const p = itemProgress(it)
            return (
              <li key={it.id}>
                <Card className="flex flex-col gap-3 p-3">
                  <ItemHeader it={it} />
                  <ProductionBar required={p.required} ready={p.ready} received={p.received} />
                  {p.readyNotReceived > 0 && (
                    <p className="text-xs font-semibold text-warn">{p.readyNotReceived} marked ready by supplier but not received yet</p>
                  )}
                  <Button icon={PackageCheck} variant={p.notReceived ? 'primary' : 'secondary'} disabled={!online} onClick={() => setReceiving(it)}>
                    {p.notReceived ? `Mark received (${p.notReceived} left)` : 'All received — correct'}
                  </Button>
                </Card>
              </li>
            )
          })}
        </ul>
      )}

      <SectionTitle>
        <span className="inline-flex items-center gap-1">
          <History className="size-4" aria-hidden /> History
        </span>
      </SectionTitle>
      <Card className="p-0">
        <ol className="divide-y divide-border">
          {(events.data ?? []).map((e) => {
            const item = e.item_id ? itemById.get(e.item_id) : undefined
            const what = EVENT_LABEL[e.kind] ?? e.kind
            const detail = e.kind === 'issue_reported' || e.kind === 'reprint_ready' || e.kind === 'issue_resolved' ? ISSUE_LABEL[e.detail as IssueKind] ?? e.detail : e.detail
            return (
              <li key={e.id} className="flex gap-3 px-4 py-2.5 text-sm">
                <time className="tabular w-24 shrink-0 text-xs text-muted" dateTime={e.created_at}>
                  {timeFmt.format(new Date(e.created_at))}
                </time>
                <div className="min-w-0">
                  <div>
                    <strong>{what}</strong>
                    {e.qty != null && <span className="tabular"> · {e.qty > 0 ? e.qty : e.qty}</span>}
                  </div>
                  <div className="text-xs text-muted">
                    {[item ? `${item.product_title}${item.size ? ` (${item.size})` : ''}` : null, detail && !item ? detail : detail && detail !== item?.product_title ? detail : null, e.actor_role ? `by ${ROLE_LABEL[e.actor_role] ?? e.actor_role}` : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                </div>
              </li>
            )
          })}
          {!events.data?.length && <li className="px-4 py-3 text-sm text-muted">No history yet.</li>}
        </ol>
      </Card>

      <ReceiveSheet item={receiving} onClose={() => setReceiving(null)} />
      {/* Always in reach while scrolling the products: receive the delivery the quick way round. */}
      {outstanding > 0 && (
        <>
          <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 flex justify-center px-4 md:bottom-4 md:left-60">
            <div className="pointer-events-auto w-full max-w-xl rounded-2xl border border-border bg-surface/95 p-2 shadow-lg backdrop-blur">
              <Button variant="primary" size="lg" block icon={PackageCheck} disabled={!online} onClick={() => setReceivingBatch(true)}>
                Receive batch — mark what didn't arrive
              </Button>
            </div>
          </div>
          <div className="h-20" aria-hidden />
        </>
      )}
      <ReceiveBatchSheet open={receivingBatch} onOpenChange={setReceivingBatch} items={items.data ?? []} />
    </>
  )
}

/** Copies the products of this production batch as a plain list ("Title — Size"), grouped by category. */
/** The denim supplier order for the batch behind this production run (same card as on the batch screen). */
function RunDenimOrder({ batchId, batchRef }: { batchId: string; batchRef: string }) {
  const batchItems = useBatchItems(batchId)
  return <DenimOrderCard items={batchItems.data ?? []} batchRef={batchRef} className="mt-3" />
}

function CopyListButton({ batchId, items }: { batchId: string; items: ProdItemT[] }) {
  const batchItems = useBatchItems(batchId)
  const categories = useCategories()
  const toast = useToast()
  const copy = async () => {
    const categoryOf = new Map<string, string | null>()
    for (const b of batchItems.data ?? []) if (b.production_item_id && !categoryOf.has(b.production_item_id)) categoryOf.set(b.production_item_id, b.resolved_category_id)
    const text = formatProductionList(
      items.filter((i) => i.qty_required > 0).map((i) => ({ title: i.product_title, variant: i.variant_title ?? i.size, categoryId: categoryOf.get(i.id) ?? null })),
      categories.data ?? [],
    )
    const ok = text ? await copyText(text) : false
    toast({ tone: ok ? 'success' : 'error', message: ok ? 'List copied' : text ? 'Could not copy — your browser blocked it' : 'Nothing to copy' })
  }
  return (
    <Button icon={ClipboardCopy} disabled={!items.length || batchItems.isPending || categories.isPending} onClick={() => void copy()}>
      Copy list of products
    </Button>
  )
}

function Row({ label, value, warn }: { label: string; value: number | string; warn?: boolean }) {
  return (
    <div className="rounded-xl bg-surface-2 p-2">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={`text-lg font-semibold ${warn && Number(value) > 0 ? 'text-warn' : ''}`}>{value}</dd>
    </div>
  )
}

function ReceiveSheet({ item, onClose }: { item: ProdItemT | null; onClose: () => void }) {
  const receive = useReceive()
  const online = useOnline()
  const p = item ? itemProgress(item) : null
  const [qty, setQty] = useState(1)
  const [shown, setShown] = useState<string | null>(null)
  if (item && p && item.id !== shown) {
    setShown(item.id)
    setQty(Math.max(Math.min(p.readyNotReceived || p.notReceived, p.notReceived), p.notReceived ? 1 : 0))
  }
  return (
    <Sheet
      open={!!item}
      onOpenChange={(o) => !o && onClose()}
      title="Mark received"
      description="Only what physically reached Havenwear. Batch lines and stock update automatically."
      footer={
        item &&
        p && (
          <div className="flex flex-col gap-2">
            <Button
              variant="primary"
              size="lg"
              block
              icon={PackageCheck}
              disabled={!online || qty < 1 || qty > p.notReceived}
              loading={receive.isPending}
              onClick={() => {
                receive.mutate({ item: item.id, delta: qty })
                onClose()
              }}
            >
              Received {qty} piece{qty === 1 ? '' : 's'}
            </Button>
            {p.received > 0 && (
              <Button
                variant="ghost"
                icon={Undo2}
                disabled={!online}
                onClick={() => {
                  receive.mutate({ item: item.id, delta: -1 })
                  onClose()
                }}
              >
                Correction: remove 1 received
              </Button>
            )}
          </div>
        )
      }
    >
      {item && p && (
        <div className="flex flex-col gap-4">
          <ItemHeader it={item} />
          <ProductionBar required={p.required} ready={p.ready} received={p.received} />
          {p.notReceived > 0 ? (
            <Stepper label="Pieces received now" value={qty} onChange={setQty} min={1} max={p.notReceived} />
          ) : (
            <p className="text-sm text-muted">Everything for this product has been received.</p>
          )}
        </div>
      )}
    </Sheet>
  )
}
