import { describe, expect, it } from 'vitest'
import { matchesSearch, normalizeSearch, searchWords } from './search'

describe('search', () => {
  const name = 'Batman Detective Oversized Hoodie (Charcoal) - Large'

  it('empty query matches everything', () => {
    expect(searchWords('   ')).toEqual([])
    expect(matchesSearch([], name)).toBe(true)
  })

  it('every word must appear, any order, any capitals', () => {
    expect(matchesSearch(searchWords('HOODIE batman'), name)).toBe(true)
    expect(matchesSearch(searchWords('batman denim'), name)).toBe(false)
  })

  it('matches parts of words', () => {
    expect(matchesSearch(searchWords('bat char lar'), name)).toBe(true)
  })

  it('ignores punctuation and accents', () => {
    expect(normalizeSearch('Café — (Pack of Two)')).toBe('cafe pack of two')
    expect(matchesSearch(searchWords('straight leg'), 'Essential Straight-Leg Trousers (Brown)')).toBe(true)
  })

  it('searches across several fields, e.g. order number and batch', () => {
    expect(matchesSearch(searchWords('#haven32540'), name, '#haven32540')).toBe(true)
    expect(matchesSearch(searchWords('13nov26 hoodie'), name, null, '13nov26')).toBe(true)
  })
})
