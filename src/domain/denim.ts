/**
 * Plain denim supplier order.
 *
 * Plain jeans come from a separate denim supplier and are used three ways:
 *   - plain denim sold as is ("Coal Black Essential Denim"),
 *   - graphic denim printed on a plain base ("Sakura Bloom Baggy Denim" = Coal Black base),
 *   - the jeans inside a "Hoodie + Denim Bundle" ("Black & Drift Blue Hoodie + Denim Bundle" = Drift Blue).
 * This adds them all up per wash and size so the order can be copied straight to the supplier.
 *
 * ── To add a new design: add one line to GRAPHIC_DENIM below. To add a new wash: add it to DENIM_WASHES. ──
 * Display only: nothing in a batch is changed.
 */
import { parseSize } from './itemSort'
import { normalizeSearch } from './search'
import { splitLineName } from './shopifyCatalog'

export interface DenimWash {
  id: string
  /** The wash name used on the store and with the supplier. */
  name: string
  /** The name used for the graphic-denim base of the same jeans. */
  base: string
}

/** Order here = order on the supplier list. */
export const DENIM_WASHES: readonly DenimWash[] = [
  { id: 'coal-black', name: 'Coal Black', base: 'Black' },
  { id: 'drift-blue', name: 'Drift Blue', base: 'Sky Blue' },
  { id: 'sand-wash', name: 'Sand Wash', base: 'Beige' },
  { id: 'archive-indigo', name: 'Archive Indigo', base: 'Vintage' },
]

/** Graphic denim design (words in the product name) → the plain wash it is printed on. Longest match wins. */
export const GRAPHIC_DENIM: readonly (readonly [design: string, washId: DenimWash['id']])[] = [
  ['Cosmic Orbit', 'coal-black'],
  ['Skull Stack', 'coal-black'],
  ['Sakura Bloom', 'coal-black'],
  ['Ronin Skull', 'drift-blue'],
  ['Bloom', 'drift-blue'],
  ['Vintage Bloom', 'drift-blue'],
  ['Paradise', 'drift-blue'],
  ['Blue Star', 'sand-wash'],
  ['Spidey', 'sand-wash'],
  ['Ryujin', 'archive-indigo'],
]

export type DenimKind = 'plain' | 'graphic' | 'bundle'

export interface DenimMatch {
  wash: DenimWash
  kind: DenimKind
  /** Size of the jeans ("Medium"), or null when the line has no readable size. */
  size: string | null
}

const has = (text: string, words: string) => (' ' + normalizeSearch(text) + ' ').includes(' ' + normalizeSearch(words) + ' ')
const washById = new Map(DENIM_WASHES.map((w) => [w.id, w]))
const BUNDLE = /hoodie\s*\+\s*denim\s+bundle/i

/** Is this product name denim at all (used to list denim we could not place)? */
export const isDenimName = (name: string) => /\b(denim|jeans?)\b/i.test(name)

/**
 * Which plain jeans a batch line needs, or null when it needs none (not denim, or denim we don't recognise:
 * use isDenimName to tell those apart).
 */
export function denimFor(productName: string): DenimMatch | null {
  const { title, variant } = splitLineName(productName)

  // "Black & Drift Blue Hoodie + Denim Bundle - Large / Medium": hoodie colour & DENIM wash; sizes are hoodie / DENIM.
  if (BUNDLE.test(title)) {
    const denimPart = title.split('&')[1]?.replace(BUNDLE, '') ?? ''
    const wash = DENIM_WASHES.find((w) => has(denimPart, w.name))
    if (!wash) return null
    const denimSize = variant?.split('/')[1]?.trim() ?? null
    return { wash, kind: 'bundle', size: parseSize(denimSize).label }
  }

  if (!isDenimName(title)) return null
  const size = parseSize(variant).label

  // Graphic designs first (a design name never contains a wash name); the longest design name wins,
  // so "Sakura Bloom" and "Vintage Bloom" are not mistaken for "Bloom".
  const design = [...GRAPHIC_DENIM].sort((a, b) => b[0].length - a[0].length).find(([d]) => has(title, d))
  if (design) {
    const wash = washById.get(design[1])
    return wash ? { wash, kind: 'graphic', size } : null
  }

  const wash = DENIM_WASHES.find((w) => has(title, w.name))
  return wash ? { wash, kind: 'plain', size } : null
}

/** Batch lines that are ordered from suppliers: allocated / pushed / received from Supplier — not returns, not cancelled. */
export function countsForDenimOrder(it: { status: string; received_from: string | null; supplier_planned: boolean; production_item_id: string | null }): boolean {
  if (it.status === 'cancelled') return false
  if (it.status === 'received') return it.received_from === 'supplier'
  return it.supplier_planned || !!it.production_item_id
}

export interface DenimRequirement {
  wash: DenimWash
  sizes: { size: string; qty: number; plain: number; graphic: number; bundle: number }[]
  total: number
}

export interface DenimOrder {
  washes: DenimRequirement[]
  total: number
  /** Denim lines we could not place on a wash (new design?) — never silently dropped. */
  unknown: { name: string; qty: number }[]
}

export function buildDenimOrder(lines: readonly { product_name: string; qty: number }[]): DenimOrder {
  const byWash = new Map<string, Map<string, { rank: [number, number, string]; qty: number; plain: number; graphic: number; bundle: number }>>()
  const unknown = new Map<string, number>()
  for (const l of lines) {
    if (l.qty <= 0) continue
    const m = denimFor(l.product_name)
    if (!m) {
      if (isDenimName(splitLineName(l.product_name).title) || BUNDLE.test(l.product_name)) unknown.set(l.product_name, (unknown.get(l.product_name) ?? 0) + l.qty)
      continue
    }
    const sizes = byWash.get(m.wash.id) ?? new Map()
    const label = m.size ?? 'No size'
    const s = sizes.get(label) ?? { rank: parseSize(m.size).rank, qty: 0, plain: 0, graphic: 0, bundle: 0 }
    s.qty += l.qty
    s[m.kind] += l.qty
    sizes.set(label, s)
    byWash.set(m.wash.id, sizes)
  }
  const washes: DenimRequirement[] = DENIM_WASHES.filter((w) => byWash.has(w.id)).map((wash) => {
    const sizes = [...byWash.get(wash.id)!.entries()]
      .sort(([, a], [, b]) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || a.rank[2].localeCompare(b.rank[2]))
      .map(([size, s]) => ({ size, qty: s.qty, plain: s.plain, graphic: s.graphic, bundle: s.bundle }))
    return { wash, sizes, total: sizes.reduce((n, s) => n + s.qty, 0) }
  })
  return {
    washes,
    total: washes.reduce((n, w) => n + w.total, 0),
    unknown: [...unknown.entries()].map(([name, qty]) => ({ name, qty })).sort((a, b) => a.name.localeCompare(b.name)),
  }
}

export const washLabel = (w: DenimWash) => `${w.name} (${w.base})`

/** Plain text to send to the denim supplier. */
export function denimOrderText(order: DenimOrder, batchRef?: string): string {
  const out: string[] = [batchRef ? `Denim order — batch ${batchRef}` : 'Denim order', '']
  for (const w of order.washes) {
    out.push(`${washLabel(w.wash)} denim`)
    for (const s of w.sizes) out.push(`${s.size} × ${s.qty}`)
    out.push(`Total: ${w.total} ${w.total === 1 ? 'piece' : 'pieces'}`, '')
  }
  out.push(`Total denim: ${order.total} ${order.total === 1 ? 'piece' : 'pieces'}`)
  return out.join('\n')
}
