/**
 * Search used across the app's product lists. Every word typed must appear somewhere in the item
 * (product name, variant, order number, batch…), in any order, ignoring capitals, accents and
 * punctuation: "batman l" finds "Batman Detective Oversized Hoodie (Charcoal) - Large".
 */
export function normalizeSearch(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9#]+/g, ' ')
    .trim()
}

/** Words of a query; empty array = no search (show everything). */
export function searchWords(query: string): string[] {
  const n = normalizeSearch(query)
  return n ? n.split(' ') : []
}

export function matchesSearch(words: readonly string[], ...fields: (string | null | undefined)[]): boolean {
  if (!words.length) return true
  const hay = ' ' + normalizeSearch(fields.filter(Boolean).join(' ')) + ' '
  return words.every((w) => hay.includes(w))
}
