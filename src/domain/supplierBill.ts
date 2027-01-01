/**
 * Expected supplier bill for one production batch.
 *
 * Rules (decided by the owner):
 *  - Only what was sent to production counts (production items, quantity still required). Lines fulfilled
 *    from return stock never reach production, so they are never billed. Plain garments that go to the
 *    supplier without printing are production items too, so they ARE billed.
 *  - Ready-made products bought in are left out completely (READY_MADE below).
 *  - Jeans come from a separate denim supplier: plain denim, the base of graphic denim and the jeans inside
 *    a "Hoodie + Denim Bundle" go on the denim bill (price per wash); printing on graphic denim is its own line.
 *  - A missing price is flagged, never assumed.
 * Display only: nothing in a batch or in production is changed.
 */
import { denimFor, isDenimName, washLabel, type DenimWash } from './denim'
import { normalizeSearch } from './search'

/** Ready-made products, never on the supplier bill. Matched on the start of the product title, whole words. */
export const READY_MADE: readonly string[] = [
  'Baggy Piping Trouser',
  'Black Baggy Piping Trouser',
  'Racing Baggy Trouser',
  'BMW Racing Trouser',
  'BMW Racing Baggy Trouser', // how "BMW Racing Trouser" is named on the store
]

export function isReadyMade(title: string): boolean {
  const t = normalizeSearch(title) + ' '
  return READY_MADE.some((r) => t.startsWith(normalizeSearch(r) + ' '))
}

export interface BillLine {
  /** Production item id. */
  key: string
  title: string
  variant: string | null
  color: string | null
  size: string | null
  /** Pieces sent to production (still required). */
  qty: number
  /** Supplier cost per piece from the batch lines (snapshot of category / rule cost); null = not known. */
  unitCost: number | null
}

export interface BillPrices {
  /** Denim supplier price per piece, by wash id; null/undefined = not set. */
  denim: Readonly<Record<string, number | null | undefined>>
  /** Printing charge per graphic denim piece; null = not set. */
  denimPrint: number | null
}

export interface BillRow {
  key: string
  product: string
  color: string | null
  size: string | null
  qty: number
  unit: number | null
  total: number | null
  /** Where the price comes from, or why it is missing. */
  note?: string
}

export interface BillSection {
  rows: BillRow[]
  /** Sum of the rows that have a price. */
  subtotal: number
  /** Rows without a price: the subtotal is incomplete while this is above 0. */
  missing: number
  pieces: number
}

export interface ExpectedBill {
  garment: BillSection
  denim: BillSection
  printing: BillSection
  excluded: { key: string; product: string; color: string | null; size: string | null; qty: number }[]
  combined: number
  missing: number
}

const priced = (n: number | null | undefined): number | null => (n != null && Number.isFinite(n) && n > 0 ? n : null)

function section(rows: BillRow[]): BillSection {
  return {
    rows,
    subtotal: rows.reduce((s, r) => s + (r.total ?? 0), 0),
    missing: rows.filter((r) => r.unit == null).length,
    pieces: rows.reduce((s, r) => s + r.qty, 0),
  }
}

const row = (key: string, product: string, color: string | null, size: string | null, qty: number, unit: number | null, note?: string): BillRow => ({
  key,
  product,
  color,
  size,
  qty,
  unit,
  total: unit == null ? null : Math.round(unit * qty * 100) / 100,
  ...(note ? { note } : {}),
})

export function computeExpectedBill(lines: readonly BillLine[], prices: BillPrices): ExpectedBill {
  const garment: BillRow[] = []
  const denim: BillRow[] = []
  const printing: BillRow[] = []
  const excluded: ExpectedBill['excluded'] = []
  const denimPrice = (w: DenimWash) => priced(prices.denim[w.id])

  for (const l of lines) {
    if (l.qty <= 0) continue
    if (isReadyMade(l.title)) {
      excluded.push({ key: l.key, product: l.title, color: l.color, size: l.size, qty: l.qty })
      continue
    }
    const m = denimFor(l.variant ? `${l.title} - ${l.variant}` : l.title)
    if (m) {
      const size = m.size ?? l.size
      if (m.kind === 'bundle') {
        // The hoodie half is the garment supplier's (line cost); the jeans half is the denim supplier's.
        garment.push(row(`${l.key}:g`, `${l.title} (hoodie)`, l.color, l.size, l.qty, priced(l.unitCost), priced(l.unitCost) ? undefined : 'No cost on the batch line'))
        const p = denimPrice(m.wash)
        denim.push(row(`${l.key}:d`, `${l.title} (jeans)`, washLabel(m.wash), size, l.qty, p, p ? undefined : `Set the ${m.wash.name} denim price`))
      } else if (m.kind === 'graphic') {
        const p = denimPrice(m.wash)
        denim.push(row(`${l.key}:d`, `${l.title} (plain base)`, washLabel(m.wash), size, l.qty, p, p ? undefined : `Set the ${m.wash.name} denim price`))
        const pp = priced(prices.denimPrint)
        printing.push(row(`${l.key}:p`, l.title, washLabel(m.wash), size, l.qty, pp, pp ? undefined : 'Set the denim printing charge'))
      } else {
        // Plain denim: the denim price for its wash; else the cost already on the batch line.
        const set = denimPrice(m.wash)
        const fromLine = priced(l.unitCost)
        const unit = set ?? fromLine
        denim.push(row(l.key, l.title, washLabel(m.wash), size, l.qty, unit, set ? undefined : fromLine ? 'Cost from the batch line (no denim price set)' : `Set the ${m.wash.name} denim price`))
      }
      continue
    }
    if (isDenimName(l.title)) {
      denim.push(row(l.key, l.title, l.color, l.size, l.qty, null, 'Base wash unknown — add the design to the denim list'))
      continue
    }
    const unit = priced(l.unitCost)
    garment.push(row(l.key, l.title, l.color, l.size, l.qty, unit, unit ? undefined : 'No cost on the batch line'))
  }

  const g = section(garment)
  const d = section(denim)
  const p = section(printing)
  return { garment: g, denim: d, printing: p, excluded, combined: g.subtotal + d.subtotal + p.subtotal, missing: g.missing + d.missing + p.missing }
}

export type InvoiceStatus = 'match' | 'over' | 'under'

/** Actual invoice vs expected. Within half a rupee counts as a match. */
export function compareInvoice(expected: number, actual: number) {
  const diff = Math.round((actual - expected) * 100) / 100
  const status: InvoiceStatus = Math.abs(diff) < 0.5 ? 'match' : diff > 0 ? 'over' : 'under'
  return { diff, pct: expected > 0 ? diff / expected : null, status }
}

/** Cost per piece for a production item, from its batch lines: weighted average, or null if any line has no cost. */
export function unitCostFromLines(lines: readonly { qty: number; unit_cost_pkr: number }[]): number | null {
  const counted = lines.filter((l) => l.qty > 0)
  if (!counted.length || counted.some((l) => !(l.unit_cost_pkr > 0))) return null
  const pieces = counted.reduce((s, l) => s + l.qty, 0)
  return Math.round((counted.reduce((s, l) => s + l.qty * l.unit_cost_pkr, 0) / pieces) * 100) / 100
}
