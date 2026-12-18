// Versioni del file di produzione: lo stesso piano con solo alcuni livelli applicati.
//
// - completa: tutto;
// - loghi e sponsor, senza nomi e numeri;
// - senza nomi, numeri e sponsor: grafica, colori delle sezioni, fasce, righe e loghi (anche grafiche
//   e testi delle aree di stampa);
// - solo grafica all-over e dettagli: grafica all-over, colori delle sezioni, fasce e righe.
// Il fondo dei pezzi, la grafica all-over, i colori delle sezioni, le fasce e le righe ci sono sempre.
// La disposizione sul rotolo resta per capo (stessi pezzi e quantità della versione completa).
// Funzioni pure (testate in tests/patterns.test.ts).

import { elementLayer, type PlacementLayer, type PlanResult } from './plan'

export type ProductionVersion = 'full' | 'no_names' | 'no_sponsors' | 'base'

export const PRODUCTION_VERSIONS: { id: ProductionVersion; label: string; hint: string; suffix: string }[] = [
  { id: 'full', label: 'Completa', hint: 'Grafica, righe e fasce, loghi, sponsor, nomi e numeri.', suffix: '' },
  { id: 'no_names', label: 'Loghi e sponsor, senza nomi e numeri', hint: 'Grafica, righe e fasce, loghi e sponsor.', suffix: '_senza-nomi-numeri' },
  { id: 'no_sponsors', label: 'Senza nomi, numeri e sponsor', hint: 'Grafica, righe e fasce e loghi (anche grafiche e testi delle aree di stampa).', suffix: '_senza-sponsor-nomi-numeri' },
  { id: 'base', label: 'Solo grafica all-over e dettagli', hint: 'Grafica all-over, colori delle sezioni, fasce e righe scelte dal cliente.', suffix: '_solo-grafica' },
]

/** Livelli applicati in ogni versione. */
export const VERSION_LAYERS: Record<ProductionVersion, PlacementLayer[]> = {
  full: ['logo', 'sponsor', 'name', 'number'],
  no_names: ['logo', 'sponsor'],
  no_sponsors: ['logo'],
  base: [],
}

export const versionInfo = (v: ProductionVersion) => PRODUCTION_VERSIONS.find((x) => x.id === v) ?? PRODUCTION_VERSIONS[0]

/** Piano con i soli livelli della versione: pezzi, transfer DTF e schede di posizionamento. */
export function planForVersion<P extends Pick<PlanResult, 'jobs' | 'transfers' | 'specs'>>(plan: P, version: ProductionVersion): P {
  if (version === 'full') return plan
  const keep = new Set(VERSION_LAYERS[version])
  const players = keep.has('name') || keep.has('number')
  return {
    ...plan,
    jobs: plan.jobs.map((j) => ({
      ...j,
      placements: j.placements.filter((p) => keep.has(p.layer)),
      // senza nomi e numeri i capi si distinguono solo per taglia (etichetta "capo N")
      ...(players ? {} : { playerName: null, playerNumber: null }),
    })),
    transfers: plan.transfers.filter((t) => keep.has(t.layer)),
    specs: plan.specs
      .map((sh) => ({ ...sh, items: sh.items.filter((it) => keep.has(elementLayer(it.kind))) }))
      .filter((sh) => sh.items.length > 0),
  }
}
