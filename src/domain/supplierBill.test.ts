import { describe, expect, it } from 'vitest'
import { compareInvoice, computeExpectedBill, isReadyMade, unitCostFromLines, type BillLine, type BillPrices } from './supplierBill'

let n = 0
const line = (title: string, variant: string | null, qty: number, unitCost: number | null = null, color: string | null = null): BillLine => ({
  key: `k${++n}`,
  title,
  variant,
  color,
  size: variant,
  qty,
  unitCost,
})
const prices: BillPrices = { denim: { 'coal-black': 1100, 'drift-blue': 1150 }, denimPrint: 250 }

describe('ready-made products', () => {
  it('the four listed products are excluded', () => {
    expect(isReadyMade('Baggy Piping Trouser')).toBe(true)
    expect(isReadyMade('Black Baggy Piping Trouser')).toBe(true)
    expect(isReadyMade('Racing Baggy Trouser')).toBe(true)
    expect(isReadyMade('Racing Baggy Trouser XL')).toBe(true)
    expect(isReadyMade('BMW Racing Baggy Trouser')).toBe(true)
    expect(isReadyMade('BMW Racing Trouser')).toBe(true)
  })
  it('similar products are NOT excluded', () => {
    expect(isReadyMade('Black Racing Trouser')).toBe(false)
    expect(isReadyMade('Green Racing Trouser')).toBe(false)
    expect(isReadyMade('Goku Trouser')).toBe(false)
    expect(isReadyMade('Essential Straight-Leg Trousers (Brown)')).toBe(false)
  })
})

describe('computeExpectedBill', () => {
  it('garments use the batch line cost; missing costs are flagged, not assumed', () => {
    const b = computeExpectedBill([line('Batman Oversized Hoodie', 'Large', 2, 1400, 'Black'), line('Mystery Tee', 'M', 3, null)], prices)
    expect(b.garment.rows.map((r) => [r.product, r.qty, r.unit, r.total])).toEqual([
      ['Batman Oversized Hoodie', 2, 1400, 2800],
      ['Mystery Tee', 3, null, null],
    ])
    expect(b.garment.subtotal).toBe(2800)
    expect(b.garment.missing).toBe(1)
    expect(b.missing).toBe(1)
  })

  it('plain garments sent to the supplier without printing are billed like any other', () => {
    const b = computeExpectedBill([line('Basic Oversized T-shirt', 'M', 4, 850)], prices)
    expect(b.garment.subtotal).toBe(3400)
  })

  it('ready-made products are left out of every total', () => {
    const b = computeExpectedBill([line('Racing Baggy Trouser', 'Large', 5, 1000), line('Black Racing Trouser', 'Large', 1, 1000)], prices)
    expect(b.excluded.map((e) => [e.product, e.qty])).toEqual([['Racing Baggy Trouser', 5]])
    expect(b.garment.subtotal).toBe(1000)
    expect(b.combined).toBe(1000)
  })

  it('graphic denim: plain base on the denim bill, printing on its own line', () => {
    const b = computeExpectedBill([line('Sakura Bloom Baggy Denim', 'Medium', 2, 0)], prices)
    expect(b.garment.rows).toEqual([])
    expect(b.denim.rows[0]).toMatchObject({ product: 'Sakura Bloom Baggy Denim (plain base)', color: 'Coal Black (Black)', size: 'Medium', qty: 2, unit: 1100, total: 2200 })
    expect(b.printing.rows[0]).toMatchObject({ qty: 2, unit: 250, total: 500 })
    expect(b.combined).toBe(2700)
  })

  it('plain denim: denim price for the wash, else the batch line cost, else flagged', () => {
    const set = computeExpectedBill([line('Coal Black Essential Denim', 'Large', 1, 1200)], prices)
    expect(set.denim.rows[0]).toMatchObject({ unit: 1100 })
    const fromLine = computeExpectedBill([line('Sand Wash Essential Denim', 'Large', 2, 1200)], prices)
    expect(fromLine.denim.rows[0]).toMatchObject({ unit: 1200, total: 2400 })
    expect(fromLine.denim.rows[0]!.note).toMatch(/batch line/)
    const none = computeExpectedBill([line('Sand Wash Essential Denim', 'Large', 2, 0)], prices)
    expect(none.denim.missing).toBe(1)
  })

  it('graphic denim without prices is flagged in both places', () => {
    const b = computeExpectedBill([line('Spidey Baggy Denim', 'Large', 1, 0)], { denim: {}, denimPrint: null })
    expect(b.denim.missing).toBe(1)
    expect(b.printing.missing).toBe(1)
    expect(b.combined).toBe(0)
  })

  it('bundles: hoodie half to the garment bill, jeans half to the denim bill', () => {
    const b = computeExpectedBill([line('Black & Drift Blue Hoodie + Denim Bundle', 'Large / Medium', 1, 1400)], prices)
    expect(b.garment.rows[0]).toMatchObject({ qty: 1, unit: 1400 })
    expect(b.denim.rows[0]).toMatchObject({ color: 'Drift Blue (Sky Blue)', size: 'Medium', unit: 1150 })
    expect(b.combined).toBe(2550)
  })

  it('denim with an unknown base wash is flagged on the denim bill', () => {
    const b = computeExpectedBill([line('Brand New Baggy Denim', 'Large', 1, 0)], prices)
    expect(b.denim.missing).toBe(1)
    expect(b.garment.rows).toEqual([])
  })

  it('lines with nothing left to make are ignored', () => {
    expect(computeExpectedBill([line('Batman Oversized Hoodie', 'Large', 0, 1400)], prices).garment.rows).toEqual([])
  })
})

describe('compareInvoice', () => {
  it('match within half a rupee, otherwise over / under with the difference', () => {
    expect(compareInvoice(10000, 10000.4).status).toBe('match')
    expect(compareInvoice(10000, 10500)).toMatchObject({ status: 'over', diff: 500, pct: 0.05 })
    expect(compareInvoice(10000, 9000)).toMatchObject({ status: 'under', diff: -1000 })
  })
})

describe('unitCostFromLines', () => {
  it('weighted average of the batch lines; null when any line has no cost', () => {
    expect(unitCostFromLines([{ qty: 2, unit_cost_pkr: 1400 }, { qty: 1, unit_cost_pkr: 1400 }])).toBe(1400)
    expect(unitCostFromLines([{ qty: 1, unit_cost_pkr: 1000 }, { qty: 1, unit_cost_pkr: 1200 }])).toBe(1100)
    expect(unitCostFromLines([{ qty: 1, unit_cost_pkr: 1400 }, { qty: 1, unit_cost_pkr: 0 }])).toBeNull()
    expect(unitCostFromLines([])).toBeNull()
  })
})
