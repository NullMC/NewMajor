// Riepilogo per taglia (come la "distinta taglie" del modulo d'ordine): pezzi e numeri di maglia per
// ogni taglia, per componente nei kit.

export interface SizeCount { size: string; pieces: number; numbers: string[] }
export interface SizeGroup { id: string | null; label: string | null; sizes: SizeCount[]; pieces: number }
export interface SizeRow { size?: string | null; sizes?: Record<string, string> | null; quantity: number; number?: string | null }

const ORDER = ['4XS', '3XS', '2XS', 'XXS', 'XS', 'S', 'M', 'L', 'XL', '2XL', 'XXL', '3XL', 'XXXL', '4XL', 'XXXXL', '5XL']
const rank = (s: string) => {
  const i = ORDER.indexOf(s.toUpperCase())
  return i < 0 ? 100 : i
}
export const compareSizes = (a: string, b: string) => rank(a) - rank(b) || a.localeCompare(b, 'it', { numeric: true })

const NO_SIZE = '—'

function group(rows: SizeRow[], pick: (r: SizeRow) => string | null | undefined): SizeCount[] {
  const map = new Map<string, SizeCount>()
  for (const r of rows) {
    const size = pick(r) || NO_SIZE
    const q = Math.max(1, Number(r.quantity) || 1)
    const e = map.get(size) ?? { size, pieces: 0, numbers: [] }
    e.pieces += q
    if (r.number) e.numbers.push(r.number)
    map.set(size, e)
  }
  return [...map.values()]
    .map((e) => ({ ...e, numbers: [...e.numbers].sort((a, b) => Number(a) - Number(b) || a.localeCompare(b)) }))
    .sort((a, b) => (a.size === NO_SIZE ? 1 : b.size === NO_SIZE ? -1 : compareSizes(a.size, b.size)))
}

/**
 * `components`: i componenti del kit presenti (id, etichetta), null per un articolo semplice.
 * Componenti senza taglie in nessuna riga sono omessi.
 */
export function sizeSummary(rows: SizeRow[], components: { id: string; label: string }[] | null): SizeGroup[] {
  if (!rows.length) return []
  if (!components?.length) {
    const sizes = group(rows, (r) => r.size)
    if (sizes.length === 1 && sizes[0].size === NO_SIZE) return []
    return [{ id: null, label: null, sizes, pieces: sizes.reduce((s, e) => s + e.pieces, 0) }]
  }
  return components
    .map((c) => {
      const sizes = group(rows, (r) => r.sizes?.[c.id])
      return { id: c.id, label: c.label, sizes, pieces: sizes.reduce((s, e) => s + e.pieces, 0) }
    })
    .filter((g) => g.sizes.some((s) => s.size !== NO_SIZE))
}
