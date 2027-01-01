import { describe, expect, it } from 'vitest'
import { buildDenimOrder, countsForDenimOrder, denimFor, denimOrderText } from './denim'

const wash = (name: string) => denimFor(name)?.wash.name ?? null

describe('denimFor', () => {
  it('plain washes', () => {
    expect(denimFor('Coal Black Essential Denim - Medium')).toMatchObject({ kind: 'plain', size: 'Medium', wash: { name: 'Coal Black' } })
    expect(wash('Drift Blue Essential Denim - XL')).toBe('Drift Blue')
    expect(wash('Sand Wash Essential Denim - Large')).toBe('Sand Wash')
    expect(wash('Archive Indigo Essential Denim - Small')).toBe('Archive Indigo')
  })

  it('every graphic design maps to its base wash', () => {
    expect(wash('Cosmic Orbit Baggy Denim - L')).toBe('Coal Black')
    expect(wash('Skull Stack Baggy Denim - M')).toBe('Coal Black')
    expect(wash('Sakura Bloom Baggy Denim - M')).toBe('Coal Black')
    expect(wash('Ronin Skull Baggy Denim - M')).toBe('Drift Blue')
    expect(wash('Bloom Baggy Denim - M')).toBe('Drift Blue')
    expect(wash('Vintage Bloom Baggy Denim - M')).toBe('Drift Blue')
    expect(wash('Paradise Baggy Denim - M')).toBe('Drift Blue')
    expect(wash('Blue Star Baggy Denim - M')).toBe('Sand Wash')
    expect(wash('Spidey Baggy Denim - M')).toBe('Sand Wash')
    expect(wash('Ryujin baggy denim - Small')).toBe('Archive Indigo')
    expect(denimFor('Spidey Baggy Denim - Medium')?.kind).toBe('graphic')
  })

  it('"Sakura Bloom" is not mistaken for "Bloom" (different washes)', () => {
    expect(wash('Sakura Bloom Baggy Denim - M')).toBe('Coal Black')
    expect(wash('Bloom Baggy Denim - M')).toBe('Drift Blue')
  })

  it('bundles: the second colour is the denim, the second size is the denim size', () => {
    expect(denimFor('Black & Drift Blue Hoodie + Denim Bundle - Large / Medium')).toMatchObject({ kind: 'bundle', size: 'Medium', wash: { name: 'Drift Blue' } })
    expect(denimFor('Sky Blue & Coal Black Hoodie + Denim Bundle - Small / XL')).toMatchObject({ size: 'XL', wash: { name: 'Coal Black' } })
    expect(wash('Beige & Archive Indigo Hoodie + Denim Bundle - M / L')).toBe('Archive Indigo')
  })

  it('non-denim products are ignored; unknown denim returns null', () => {
    expect(denimFor('Batman Oversized Hoodie - Large')).toBeNull()
    expect(denimFor('Goku Trouser - Large')).toBeNull()
    expect(denimFor('Brand New Graphic Denim - Large')).toBeNull()
  })
})

describe('buildDenimOrder', () => {
  it('the example: plain + graphic on the same base combine per size', () => {
    const o = buildDenimOrder([
      { product_name: 'Coal Black Essential Denim - Medium', qty: 3 },
      { product_name: 'Sakura Bloom Baggy Denim - Medium', qty: 2 },
      { product_name: 'Skull Stack Baggy Denim - Large', qty: 1 },
    ])
    expect(o.total).toBe(6)
    expect(o.washes).toHaveLength(1)
    expect(o.washes[0]!.sizes.map((s) => [s.size, s.qty])).toEqual([['Medium', 5], ['Large', 1]])
    expect(o.washes[0]!.sizes[0]).toMatchObject({ plain: 3, graphic: 2 })
  })

  it('keeps washes apart, sizes in clothing order, and lists unknown denim instead of dropping it', () => {
    const o = buildDenimOrder([
      { product_name: 'Drift Blue Essential Denim - XL', qty: 1 },
      { product_name: 'Bloom Baggy Denim - Small', qty: 2 },
      { product_name: 'Coal Black Essential Denim - Large', qty: 1 },
      { product_name: 'Brand New Graphic Denim - Large', qty: 4 },
      { product_name: 'Batman Oversized Hoodie - Large', qty: 9 },
    ])
    expect(o.washes.map((w) => [w.wash.name, w.total])).toEqual([['Coal Black', 1], ['Drift Blue', 3]])
    expect(o.washes[1]!.sizes.map((s) => s.size)).toEqual(['Small', 'XL'])
    expect(o.unknown).toEqual([{ name: 'Brand New Graphic Denim - Large', qty: 4 }])
    expect(o.total).toBe(4)
  })

  it('supplier text', () => {
    const o = buildDenimOrder([
      { product_name: 'Coal Black Essential Denim - Medium', qty: 3 },
      { product_name: 'Sakura Bloom Baggy Denim - Medium', qty: 2 },
      { product_name: 'Skull Stack Baggy Denim - Large', qty: 1 },
    ])
    expect(denimOrderText(o, '13nov26')).toBe(
      ['Denim order — batch 13nov26', '', 'Coal Black (Black) denim', 'Medium × 5', 'Large × 1', 'Total: 6 pieces', '', 'Total denim: 6 pieces'].join('\n'),
    )
  })
})

describe('countsForDenimOrder', () => {
  const base = { status: 'pending', received_from: null, supplier_planned: false, production_item_id: null }
  it('counts lines allocated to / pushed to / received from Supplier only', () => {
    expect(countsForDenimOrder(base)).toBe(false)
    expect(countsForDenimOrder({ ...base, supplier_planned: true })).toBe(true)
    expect(countsForDenimOrder({ ...base, production_item_id: 'x' })).toBe(true)
    expect(countsForDenimOrder({ ...base, status: 'received', received_from: 'supplier' })).toBe(true)
    expect(countsForDenimOrder({ ...base, status: 'received', received_from: 'return' })).toBe(false)
    expect(countsForDenimOrder({ ...base, status: 'cancelled', supplier_planned: true })).toBe(false)
  })
})
