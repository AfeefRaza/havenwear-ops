import { ClipboardCopy, TriangleAlert } from 'lucide-react'
import { useMemo } from 'react'
import { buildDenimOrder, countsForDenimOrder, denimFor, denimOrderText, washLabel } from '../domain/denim'
import type { Item } from '../domain/schemas'
import { copyText } from '../lib/clipboard'
import { useToast } from './Toast'
import { Button, Card, Pill } from './ui'

/**
 * Plain denim to order from the denim supplier for this batch: plain, graphic (by base wash) and bundle
 * jeans added up per wash and size. Counts lines allocated to / pushed to / received from Supplier.
 * Hidden when the batch has no denim.
 */
export function DenimOrderCard({ items, batchRef, className }: { items: readonly Item[]; batchRef: string; className?: string }) {
  const toast = useToast()
  const counted = useMemo(() => items.filter(countsForDenimOrder), [items])
  const order = useMemo(() => buildDenimOrder(counted), [counted])
  const notAllocated = useMemo(
    () => items.filter((i) => i.status === 'pending' && !countsForDenimOrder(i) && denimFor(i.product_name)).reduce((n, i) => n + i.qty, 0),
    [items],
  )

  if (!order.total && !order.unknown.length && !notAllocated) return null

  const copy = async () => {
    const ok = await copyText(denimOrderText(order, batchRef))
    toast({ tone: ok ? 'success' : 'error', message: ok ? 'Denim order copied' : 'Could not copy — your browser blocked it' })
  }

  return (
    <Card className={`flex flex-col gap-3 ${className ?? ''}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Denim supplier order</h2>
        <Pill tone="info">{order.total} pcs</Pill>
      </div>

      {order.washes.length === 0 ? (
        <p className="text-xs text-muted">No denim allocated to Supplier yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {order.washes.map((w) => {
            const plain = w.sizes.reduce((n, s) => n + s.plain, 0)
            const graphic = w.sizes.reduce((n, s) => n + s.graphic, 0)
            const bundle = w.sizes.reduce((n, s) => n + s.bundle, 0)
            return (
              <li key={w.wash.id} className="rounded-xl bg-surface-2 p-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold">{washLabel(w.wash)}</span>
                  <span className="tabular text-sm font-semibold">{w.total} pcs</span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {w.sizes.map((s) => (
                    <span key={s.size} className="tabular rounded-lg bg-surface px-2 py-1 text-xs font-semibold">
                      {s.size} × {s.qty}
                    </span>
                  ))}
                </div>
                <div className="mt-1 text-[11px] text-muted">
                  {[plain && `${plain} plain`, graphic && `${graphic} graphic`, bundle && `${bundle} in bundles`].filter(Boolean).join(' · ')}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {order.unknown.length > 0 && (
        <div className="flex flex-col gap-1 rounded-xl bg-warn-bg p-2.5 text-xs text-warn">
          <span className="flex items-center gap-1.5 font-semibold">
            <TriangleAlert className="size-4" aria-hidden /> Not in the order — base wash unknown
          </span>
          {order.unknown.map((u) => (
            <span key={u.name}>
              {u.name} × {u.qty}
            </span>
          ))}
          <span className="text-muted">New design? Its base wash needs adding to the denim list.</span>
        </div>
      )}
      {notAllocated > 0 && (
        <p className="text-xs text-muted">
          {notAllocated} more denim piece{notAllocated === 1 ? '' : 's'} in this batch {notAllocated === 1 ? 'is' : 'are'} not allocated to Supplier yet, so not counted.
        </p>
      )}

      {order.total > 0 && (
        <Button icon={ClipboardCopy} onClick={() => void copy()}>
          Copy denim order for supplier
        </Button>
      )}
    </Card>
  )
}
