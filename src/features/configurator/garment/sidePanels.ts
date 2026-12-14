// Fianchi degli articoli senza maniche con laterali stampabili (zaino). Le zone "manica" del
// prodotto diventano i laterali: sleeve_left è il fianco verso +x (laterale destro), sleeve_right
// quello verso -x (laterale sinistro). Nel modello 3D usano la stessa proiezione laterale delle
// maniche, con l'asse verticale: dal bordo superiore del corpo verso il basso, profondità lungo z.

import type { ModelShape } from '@/types/db'
import { MODEL_OUTLINES } from './outlines'

export interface SidePanel {
  /** Bordo superiore del corpo (y nel modello normalizzato, alto 1), riferimento delle misure. */
  topY: number
  /** Centro del fianco lungo la profondità (z). */
  z: number
  /** Da questa distanza dall'asse (|x|) la superficie appartiene ai fianchi. */
  minAbsX: number
  /** Profondità e altezza del fianco (unità del modello). */
  depth: number
  height: number
}

/**
 * Misure lette da public/models/backpack.glb (profilo della sezione a varie altezze): corpo da y 0,39
 * (sotto la maniglia) a y -0,48; il fianco piatto (|x| ≈ 0,27) va da z -0,05 (dietro, prima degli
 * spallacci, a z ≈ -0,22) a z 0,25 (davanti, prima della tasca frontale): centro 0,10, profondità 0,30.
 * Sopra y ≈ 0,27 il fianco curva verso l'alto: le aree laterali partono da ≈ 7 cm dal bordo superiore.
 */
export const SIDE_PANELS: Partial<Record<ModelShape, SidePanel>> = {
  backpack: { topY: 0.39, z: 0.1, minAbsX: 0.2, depth: 0.3, height: 0.87 },
}

export const hasSidePanels = (shape: ModelShape | null | undefined) => !!shape && !!SIDE_PANELS[shape]

/** Fianco in mm (taglia del modello): larghezza = profondità dell'articolo, altezza del corpo. */
export function sidePanelMm(shape: ModelShape): { width: number; height: number } | null {
  const p = SIDE_PANELS[shape]
  const k = (MODEL_OUTLINES as Partial<Record<ModelShape, { unitPerMm: number }>>)[shape]?.unitPerMm
  if (!p || !k) return null
  return { width: Math.round(p.depth / k), height: Math.round(p.height / k) }
}
