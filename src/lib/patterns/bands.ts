// Fasce longitudinali (bande sportive) sui pezzi del cartamodello, in mm nelle coordinate del pezzo
// (y verso l'alto). I poligoni possono uscire dal contorno: chi disegna li ritaglia sul pezzo.
//
// - Maglie e capi superiori: la fascia parte dal colletto, dove davanti e dietro si uniscono sulla
//   cucitura della spalla, segue la spalla fino al giromanica e scende lungo la sommità della
//   manica fino al foro del braccio. Sul davanti e sul dietro c'è metà larghezza lungo la cucitura
//   della spalla (le due metà si uniscono cucendo il capo), sulla manica la larghezza intera
//   centrata sulla linea della sommità (riferimento del pezzo).
// - Pantaloncini e pantaloni con le gambe intere: la fascia corre lungo il lato esterno della
//   gamba, dalla vita all'orlo, sulla retta del fianco tra la metà della vita e la metà dell'orlo.

import type { HemStripes, LongStripes, StripesConfig } from '@/types/config'
import { bounds, type Vec } from './geometry'
import { anchorOf, horizontalHits, type ZonePiece } from './placement'

type PieceShape = Pick<ZonePiece, 'outline' | 'anchor'>
const OUT = 30 // mm oltre il bordo del pezzo, coperti dall'abbondanza e poi ritagliati

/** Riga colorata (poligono nelle coordinate del pezzo, ritagliato sul contorno da chi disegna). */
export interface StripeShape { color: string; poly: Vec[] }

/** Manica: striscia verticale centrata sulla sommità (riferimento), dalla testa al polsino. */
export function sleeveStripe(piece: PieceShape, widthMm: number): Vec[] {
  return sleeveStripeAt(piece, -widthMm / 2, widthMm / 2)
}

/** Manica: striscia verticale tra le distanze `a` e `b` (mm) dalla linea della sommità. */
export function sleeveStripeAt(piece: PieceShape, a: number, b: number): Vec[] {
  const bb = bounds(piece.outline)
  const [ax] = anchorOf(piece)
  return [[ax + a, bb.minY - OUT], [ax + b, bb.minY - OUT], [ax + b, bb.maxY + OUT], [ax + a, bb.maxY + OUT]]
}

/**
 * Davanti e dietro: due strisce (una per spalla) larghe metà fascia lungo la cucitura della spalla,
 * dal colletto al giromanica. La spalla va dall'angolo del collo (il punto più alto del lato) alla
 * punta della spalla (il punto più esterno nella parte alta del pezzo, dove inizia il giromanica).
 * `topFraction`: parte alta del pezzo (frazione dell'altezza sotto il collo) in cui si cerca la punta
 * della spalla; sulle sagome piane delle canotte il giromanica si allarga subito sotto la spalla e
 * va cercata solo in cima.
 */
export function shoulderStripes(piece: PieceShape, widthMm: number, topFraction?: number): Vec[][] {
  return shoulderStripesAt(piece, -OUT, widthMm / 2, topFraction)
}

/**
 * Strisce lungo le cuciture delle spalle tra le distanze `from` e `to` (mm) dalla cucitura, verso
 * l'interno del pezzo (valori negativi: oltre la cucitura, nell'abbondanza).
 */
export function shoulderStripesAt(piece: PieceShape, from: number, to: number, topFraction = 0.15): Vec[][] {
  const b = bounds(piece.outline)
  const [ax] = anchorOf(piece)
  const pts = piece.outline
  const n = pts.length
  const out: Vec[][] = []
  for (const side of [-1, 1]) {
    const idx = pts.map((_, i) => i).filter((i) => (pts[i][0] - ax) * side > 0)
    if (idx.length < 2) continue
    // a pari altezza (spalla orizzontale) l'angolo del collo è il punto più vicino al centro
    const neckI = idx.reduce((a, i) => (pts[i][1] > pts[a][1] || (pts[i][1] === pts[a][1] && Math.abs(pts[i][0] - ax) < Math.abs(pts[a][0] - ax)) ? i : a))
    const top = idx.filter((i) => pts[i][1] >= pts[neckI][1] - b.height * topFraction)
    const tipI = top.reduce((a, i) => ((pts[i][0] - ax) * side > (pts[a][0] - ax) * side ? i : a))
    // spalla troppo corta: 10 mm sui pezzi; le sagome piane, in unità più piccole, in proporzione
    if (Math.hypot(pts[tipI][0] - pts[neckI][0], pts[tipI][1] - pts[neckI][1]) < Math.min(10, b.height * 0.05)) continue
    // la cucitura vera: il tratto di contorno tra l'angolo del collo e la punta della spalla (dei due
    // versi di percorrenza, quello che resta in alto), non la corda tra i due punti
    const walk = (dir: 1 | -1) => {
      const chain: Vec[] = []
      for (let i = neckI, k = 0; k <= n; i = (i + dir + n) % n, k++) { chain.push(pts[i]); if (i === tipI) return chain }
      return null
    }
    const chains = [walk(1), walk(-1)].filter((c): c is Vec[] => !!c)
    const chain = chains.reduce((a, c) => (Math.min(...c.map((p) => p[1])) > Math.min(...a.map((p) => p[1])) ? c : a))
    // normale verso l'interno del pezzo (verso il basso) in ogni punto, dalla tangente media
    const normals = chain.map((_, i) => {
      const a = chain[Math.max(0, i - 1)], c = chain[Math.min(chain.length - 1, i + 1)]
      const tx = c[0] - a[0], ty = c[1] - a[1], l = Math.hypot(tx, ty) || 1
      let nx = -ty / l, ny = tx / l
      if (ny > 0) { nx = -nx; ny = -ny }
      return [nx, ny] as Vec
    })
    // ai due capi sborda oltre il contorno: oltre la punta della spalla non c'è più tessuto del pezzo
    // (il giromanica scende verso l'interno), e il contorno è semplificato rispetto al bordo vero del
    // capo, che arriva qualche millimetro più in fuori; senza margine resterebbe una tacca bianca
    // dove la fascia passa sulla manica. Al collo basta poco, il bordino del colletto lo copre.
    const NECK_END = 4, TIP_END = 30
    const ext = (p: Vec, q: Vec, d: number): Vec => { const l = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1; return [p[0] + ((p[0] - q[0]) / l) * d, p[1] + ((p[1] - q[1]) / l) * d] }
    const line = [ext(chain[0], chain[1], NECK_END), ...chain.slice(1, -1), ext(chain[chain.length - 1], chain[chain.length - 2], TIP_END)]
    const at = (k: number) => line.map((p, i) => [p[0] + normals[i][0] * k, p[1] + normals[i][1] * k] as Vec)
    out.push([...at(from), ...at(to).reverse()])
  }
  return out
}

/**
 * Quota della vita sul pezzo della gamba: l'angolo più basso tra centro davanti e centro dietro.
 * Sopra resta solo il triangolo del dietro (il dietro sale più del davanti), non l'intera riga.
 */
export function legWaistY(piece: PieceShape): number {
  const b = bounds(piece.outline)
  const ys = [piece.anchor?.y, piece.anchor?.by].filter((y): y is number => Number.isFinite(y) && y! > b.minY + b.height * 0.5)
  return Math.min(b.maxY, ...ys)
}

/**
 * Lato esterno della gamba (la linea del fianco del capo cucito): retta dal punto a metà della vita,
 * appena sotto l'angolo più basso della vita, al punto a metà dell'orlo. Il punto a metà di ogni
 * riga invece salta dove il cavallo allarga il pezzo, e una fascia lo seguirebbe con una tacca.
 */
export function legSideLine(piece: PieceShape): (y: number) => number {
  const b = bounds(piece.outline)
  const mid = (y: number) => { const xs = horizontalHits(piece.outline, y); return xs.length >= 2 ? (xs[0] + xs[xs.length - 1]) / 2 : (b.minX + b.maxX) / 2 }
  const yT = legWaistY(piece) - b.height * 0.01, yB = b.minY + b.height * 0.01
  const xT = mid(yT), xB = mid(yB)
  return (y: number) => xB + ((xT - xB) * (y - yB)) / (yT - yB || 1)
}

/** Gamba intera: striscia lungo il lato esterno (legSideLine), dalla vita all'orlo. */
export function legSideStripe(piece: PieceShape, widthMm: number): Vec[] {
  return legSideStripeAt(piece, -widthMm / 2, widthMm / 2)
}

/** Gamba intera: striscia tra le distanze `a` e `b` (mm) dal lato esterno, dritta come il fianco. */
export function legSideStripeAt(piece: PieceShape, a: number, bOff: number): Vec[] {
  const b = bounds(piece.outline)
  const x = legSideLine(piece)
  // prolunga oltre vita e orlo
  const yT = b.maxY + OUT, yB = b.minY - OUT
  return [[x(yT) + a, yT], [x(yT) + bOff, yT], [x(yB) + bOff, yB], [x(yB) + a, yB]]
}

/** Fasce del pezzo indicato per un capo superiore o inferiore (vuoto se il pezzo non ne ha). */
export function bandPolygons(kind: string, piece: PieceShape, widthMm: number, bottom: boolean): Vec[][] {
  if (!(widthMm > 0)) return []
  if (bottom) return kind === 'leg_left' || kind === 'leg_right' ? [legSideStripe(piece, widthMm)].filter((p) => p.length) : []
  if (kind === 'sleeve_left' || kind === 'sleeve_right') return [sleeveStripe(piece, widthMm)]
  if (kind === 'front' || kind === 'back') return shoulderStripes(piece, widthMm)
  return []
}

/**
 * Sagome piane dei pantaloni (anteprima senza cartamodello): metà fascia lungo il bordo esterno
 * sinistro e destro del davanti o del dietro (le due metà si uniscono sul fianco).
 */
export function outerEdgeStripes(outline: Vec[], halfWidth: number): Vec[][] {
  return outerEdgeStripesAt(outline, [[-halfWidth, halfWidth]])
}

/** Come `outerEdgeStripes`, con una striscia per intervallo [a, b] di distanza dal bordo esterno. */
export function outerEdgeStripesAt(outline: Vec[], intervals: [number, number][]): Vec[][] {
  const b = bounds(outline)
  const halfWidth = Math.max(0, ...intervals.map(([a, c]) => Math.max(Math.abs(a), Math.abs(c))))
  const left: Vec[] = [], right: Vec[] = []
  const STEPS = 60
  for (let i = 0; i <= STEPS; i++) {
    const y = b.maxY - (i / STEPS) * b.height * 0.999 - b.height * 0.0005
    const xs = horizontalHits(outline, y)
    if (xs.length < 2) continue
    left.push([xs[0], y]); right.push([xs[xs.length - 1], y])
  }
  if (left.length < 2) return []
  const ext = (pts: Vec[]) => { pts[0] = [pts[0][0], b.maxY + halfWidth]; pts[pts.length - 1] = [pts[pts.length - 1][0], b.minY - halfWidth]; return pts }
  ext(left); ext(right)
  const strip = (pts: Vec[], a: number, c: number) => [...pts.map(([x, y]) => [x + a, y] as Vec), ...[...pts].reverse().map(([x, y]) => [x + c, y] as Vec)]
  return intervals.flatMap(([a, c]) => [strip(left, a, c), strip(right, a, c)])
}

// Righe ---------------------------------------------------------------------------------------

const clampInt = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(Number(v) || lo)))
const posMm = (v: number, fallback: number) => (Number(v) > 0 ? Number(v) : fallback)

/** Intervalli [a, b] (mm) delle righe longitudinali, centrati sulla cucitura o sulla sommità. */
export function longIntervals(s: Pick<LongStripes, 'count' | 'lineMm' | 'gapMm'>): [number, number][] {
  const n = clampInt(s.count, 1, 5), w = posMm(s.lineMm, 10), g = Math.max(0, Number(s.gapMm) || 0)
  const total = n * w + (n - 1) * g
  return Array.from({ length: n }, (_, i) => { const a = -total / 2 + i * (w + g); return [a, a + w] as [number, number] })
}

/** Larghezza complessiva delle righe longitudinali (mm). */
export const longWidthMm = (s: Pick<LongStripes, 'count' | 'lineMm' | 'gapMm'>) => {
  const iv = longIntervals(s)
  return iv[iv.length - 1][1] - iv[0][0]
}

/** Quote più basse del contorno lungo la verticale x (fondo del pezzo in quel punto). */
function bottomAt(outline: Vec[], x: number): number | null {
  const ys: number[] = []
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [x1, y1] = outline[j], [x2, y2] = outline[i]
    if ((x1 > x) !== (x2 > x)) ys.push(y1 + ((x - x1) / (x2 - x1)) * (y2 - y1))
  }
  return ys.length ? Math.min(...ys) : null
}

/**
 * Righe parallele all'orlo: la linea dell'orlo è stimata sul fondo del contorno tra `xa` e `xb`
 * (retta ai minimi quadrati), le righe salgono da lì; ogni riga sborda di OUT ai lati.
 */
export function hemStripesIn(outline: Vec[], h: HemStripes, xa: number, xb: number, out = OUT): StripeShape[] {
  const colors = (h.colors ?? []).filter(Boolean).slice(0, 4)
  if (!colors.length) return []
  const w = posMm(h.lineMm, 10), g = Math.max(0, Number(h.gapMm) || 0), off = Math.max(0, Number(h.offsetMm) || 0)
  const pts: Vec[] = []
  for (let t = 0.15; t <= 0.851; t += 0.05) {
    const x = xa + (xb - xa) * t
    const y = bottomAt(outline, x)
    if (y != null) pts.push([x, y])
  }
  if (pts.length < 2) return []
  const n = pts.length
  const mx = pts.reduce((s, p) => s + p[0], 0) / n, my = pts.reduce((s, p) => s + p[1], 0) / n
  const sxx = pts.reduce((s, p) => s + (p[0] - mx) ** 2, 0)
  // pendenza limitata: un orlo molto inclinato è quasi sempre uno spacco o una curva
  const m = sxx > 0 ? Math.max(-0.6, Math.min(0.6, pts.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / sxx)) : 0
  // l'orlo passa per il punto più basso rispetto alla retta (nessuna riga sotto il bordo)
  const q = Math.min(...pts.map(([x, y]) => y - m * x))
  const k = Math.sqrt(1 + m * m) // distanza perpendicolare → scarto verticale
  const x0 = xa - out, x1 = xb + out
  return colors.map((color, i) => {
    const d1 = (off + i * (w + g)) * k, d2 = d1 + w * k
    const line = (x: number, d: number): Vec => [x, m * x + q + d]
    return { color, poly: [line(x0, d1), line(x1, d1), line(x1, d2), line(x0, d2)] }
  })
}

/** Righe sul fondo di un pezzo intero (manica o gamba). */
export function hemStripes(outline: Vec[], h: HemStripes): StripeShape[] {
  const b = bounds(outline)
  return hemStripesIn(outline, h, b.minX, b.maxX)
}

/**
 * Righe del pezzo indicato (coordinate del pezzo): longitudinali sulla spalla e sulla sommità della
 * manica o lungo il fianco della gamba; sul fondo di maniche e gambe. Vuoto se il pezzo non ne ha.
 */
export function stripeShapes(kind: string, piece: PieceShape, st: StripesConfig | null | undefined, bottom: boolean): StripeShape[] {
  if (!st) return []
  const out: StripeShape[] = []
  const leg = kind === 'leg_left' || kind === 'leg_right'
  const sleeve = kind === 'sleeve_left' || kind === 'sleeve_right'
  if (st.long?.color) {
    const iv = longIntervals(st.long)
    const polys = bottom
      ? (leg ? iv.map(([a, b]) => legSideStripeAt(piece, a, b)).filter((p) => p.length) : [])
      : sleeve
        ? iv.map(([a, b]) => sleeveStripeAt(piece, a, b))
        : kind === 'front' || kind === 'back'
          // le righe che attraversano la cucitura continuano nell'abbondanza, le altre restano sul pezzo
          ? iv.filter(([, b]) => b > 0).flatMap(([a, b]) => shoulderStripesAt(piece, a <= 0 ? -OUT : a, b))
          : []
    for (const poly of polys) out.push({ color: st.long.color, poly })
  }
  if (st.hem && ((bottom && leg) || (!bottom && sleeve))) out.push(...hemStripes(piece.outline, st.hem))
  return out
}

/** Righe con misure moltiplicate per `k` (es. unità della sagoma per mm). */
export function scaleStripes(st: StripesConfig, k: number): StripesConfig {
  return {
    long: st.long ? { ...st.long, lineMm: posMm(st.long.lineMm, 10) * k, gapMm: (Number(st.long.gapMm) || 0) * k } : null,
    hem: st.hem ? { ...st.hem, lineMm: posMm(st.hem.lineMm, 10) * k, gapMm: (Number(st.hem.gapMm) || 0) * k, offsetMm: (Number(st.hem.offsetMm) || 0) * k } : null,
  }
}

/** true se la configurazione contiene almeno una riga da disegnare. */
export const hasStripes = (st: StripesConfig | null | undefined) => !!(st && (st.long?.color || st.hem?.colors?.some(Boolean)))
