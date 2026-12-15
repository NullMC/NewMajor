// Pantaloncini e pantaloni (gambe intere): davanti e dietro ricomposti dal cartamodello delle gambe e
// corrispondenza con la sagoma del modello 3D.
//
// Le gambe sono pezzi interi (davanti e dietro in uno) con il riferimento al centro davanti e al centro
// dietro in vita. Un elemento del davanti o del dietro è in cm da quel riferimento e in produzione si
// colloca sulle due gambe alla stessa distanza (resta sulla gamba che lo contiene). Il pannello del lato
// è il capo come si vede cucito e steso, con la stessa geometria dell'anteprima in piano (flat.ts): di
// ogni gamba la metà tra il fianco e il centro, unite sul centro in vita, e sotto il cavallo le gambe che
// si aprono un poco. Ha il riferimento in (0, 0): come il davanti e il dietro delle maglie, è il pezzo su
// cui l'editor, le schede di posizionamento e i controlli misurano in cm.
//
// La sagoma del modello 3D ha proporzioni diverse dal cartamodello (la vita del cartamodello è più
// larga per l'elastico, il cavallo più basso): la corrispondenza porta vita, cavallo e orlo dell'una su
// quelli dell'altra e, su ogni riga, la posizione in proporzione tra il centro (o l'interno coscia) e il
// fianco. Così un'area disegnata sulla sagoma cade nello stesso punto del capo sul cartamodello.

import { bounds, clipHalf, simplify, type Vec } from './geometry'
import { anchorOf, horizontalHits, type ZonePiece } from './placement'
import { legSideLine } from './bands'

/** Apertura tra le gambe sotto il cavallo: rientro del bordo interno per mm di discesa (come flat.ts). */
export const LEG_OPENING = 0.25

type Leg = Pick<ZonePiece, 'outline' | 'anchor'>
type Side = 'front' | 'back'

/**
 * Metà visibile della gamba dal lato indicato, nel riferimento del lato: x = distanza dal centro verso
 * il fianco, y dalla vita al centro (in alto). `crotch`: quota del cavallo.
 */
export function legHalf(leg: Leg, side: Side): { poly: Vec[]; crotch: number } | null {
  if (leg.outline.length < 3) return null
  const [Ax, Ay] = anchorOf(leg, side)
  const line = legSideLine(leg)
  const x0 = line(0), g = line(1) - x0 // fianco: x = x0 + g·y
  // verso il centro del capo, nel pezzo
  const inward = Math.sign(Ax - line(Ay)) || 1
  // cavallo: il punto del contorno più verso il centro
  const yc = leg.outline.reduce((a, q) => (q[0] * inward > a[0] * inward ? q : a))[1]
  let half = clipHalf(leg.outline, inward, -inward * g, -inward * x0)
  half = clipHalf(half, -inward, 0, inward * Ax)
  half = clipHalf(half, -inward, LEG_OPENING, inward * Ax - LEG_OPENING * yc)
  if (half.length < 3) return null
  return { poly: half.map(([x, y]) => [(Ax - x) * inward, y - Ay] as Vec), crotch: yc - Ay }
}

/** Estensione [interno, esterno] della metà alla quota y (sopra il cavallo, fino alla vita, dal centro). */
function halfExtent(h: { poly: Vec[]; crotch: number }, y: number): [number, number] | null {
  const xs = horizontalHits(h.poly, y)
  if (xs.length < 2) return null
  return [y <= 0 && y > h.crotch ? 0 : xs[0], xs[xs.length - 1]]
}

const ROW_MM = 2

/**
 * Contorno del lato (mm, riferimento al centro in vita in (0, 0), y in alto) ricomposto dalle due gambe:
 * a destra di chi guarda c'è davanti la gamba sinistra di chi indossa, dietro la destra.
 */
export function legPanelOutline(left: Leg, right: Leg, side: Side): Vec[] | null {
  const R = legHalf(side === 'front' ? left : right, side)
  const L = legHalf(side === 'front' ? right : left, side)
  if (!R || !L) return null
  const br = bounds(R.poly), bl = bounds(L.poly)
  const top = Math.max(br.maxY, bl.maxY), bottom = Math.min(br.minY, bl.minY)
  const ys: number[] = []
  for (let y = top - 0.01; y > bottom + 0.01; y -= ROW_MM) ys.push(y)
  ys.push(bottom + 0.01)
  const rows = (h: typeof R) => ys.map((y) => [y, halfExtent(h, y)] as const).filter((r): r is readonly [number, [number, number]] => !!r[1])
  const rr = rows(R), lr = rows(L)
  const out: Vec[] = [
    // fianco destro in discesa, interno coscia destro in salita fino al cavallo
    ...rr.map(([y, e]) => [e[1], y] as Vec),
    ...rr.filter(([y]) => y < R.crotch).reverse().map(([y, e]) => [e[0], y] as Vec),
    [0, R.crotch], [0, L.crotch],
    // interno coscia sinistro in discesa, fianco sinistro in salita
    ...lr.filter(([y]) => y < L.crotch).map(([y, e]) => [-e[0], y] as Vec),
    ...lr.reverse().map(([y, e]) => [-e[1], y] as Vec),
  ]
  const s = simplify([...out, out[0]], 0.3)
  s.pop()
  return s.length >= 3 ? s.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100] as Vec) : null
}

const panelCache = new WeakMap<object, Partial<Record<Side, ZonePiece | null>>>()

/**
 * Pezzo del lato davanti o dietro ricomposto dalle gambe del componente (stessa taglia), se il
 * cartamodello ha le gambe intere e non un davanti e un dietro propri.
 */
export function legPanelPiece(zones: ZonePiece[], side: Side, kitItemId: string | null): ZonePiece | null {
  const mine = zones.filter((z) => (z.kitItemId ?? null) === (kitItemId ?? null) && !z.virtual)
  const left = mine.find((z) => z.zone === 'leg_left')
  const right = left && mine.find((z) => z.zone === 'leg_right' && z.size === left.size)
  if (!left || !right) return null
  let cached = panelCache.get(left)
  if (!cached) { cached = {}; panelCache.set(left, cached) }
  if (cached[side] === undefined) {
    const outline = legPanelOutline(left, right, side)
    cached[side] = outline ? {
      kitItemId: left.kitItemId ?? null, zone: side, size: left.size, name: side === 'front' ? 'Davanti (gambe)' : 'Dietro (gambe)',
      outline, anchor: { x: 0, y: 0 }, fromLegs: true,
    } : null
  }
  return cached[side] ?? null
}

/** Pezzo di riferimento di una zona: quello del cartamodello o, per pantaloncini e pantaloni, le gambe ricomposte. */
export function referencePiece(zones: ZonePiece[], zone: ZonePiece['zone'], kitItemId: string | null): ZonePiece | null {
  const own = zones.find((z) => z.zone === zone && (z.kitItemId ?? null) === (kitItemId ?? null)) ?? null
  if (own || (zone !== 'front' && zone !== 'back')) return own
  return legPanelPiece(zones, zone, kitItemId)
}

// Corrispondenza tra due pannelli di capo inferiore --------------------------------------------------

/** Una metà (destra +1, sinistra −1) di un pannello: quote di vita (0), cavallo e orlo e righe. */
interface PanelHalf { crotch: number; bottom: number; ext: (y: number) => [number, number] }

/** Quota del cavallo: dove il centro (x = 0), scendendo dalla vita, esce dal contorno. */
function crotchOf(outline: Vec[], bottom: number): number {
  const ys: number[] = []
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [x1, y1] = outline[j], [x2, y2] = outline[i]
    if ((x1 <= 0 && x2 > 0) || (x2 <= 0 && x1 > 0)) ys.push(y1 + ((0 - x1) / (x2 - x1)) * (y2 - y1))
  }
  ys.sort((a, b) => b - a)
  return ys.length >= 2 && ys[1] > bottom ? ys[1] : bottom
}

const N_ROWS = 160

function panelHalf(outline: Vec[], s: 1 | -1): PanelHalf {
  const b = bounds(outline)
  const crotch = crotchOf(outline, b.minY)
  // righe campionate: estensione della metà a ogni quota (intervallo dal lato di x indicato)
  // l'ultimo tratto in basso resta fuori: sull'orlo inclinato le righe sono cortissime e falserebbero
  // le proporzioni dei punti vicini
  const rows: { y: number; e: [number, number] }[] = []
  const span = b.height * 0.97 - 0.01
  for (let i = 0; i <= N_ROWS; i++) {
    const y = b.maxY - 0.01 - (span * i) / N_ROWS
    const xs = horizontalHits(outline, y)
    let e: [number, number] | null = null
    if (s > 0) {
      for (let k = xs.length - 2; k >= 0; k -= 2) if (xs[k + 1] > 0) { e = [Math.max(xs[k], 0), xs[k + 1]]; break }
    } else {
      for (let k = 0; k + 1 < xs.length; k += 2) if (xs[k] < 0) { e = [Math.max(-xs[k + 1], 0), -xs[k]]; break }
    }
    if (e && e[1] - e[0] > 1e-6) rows.push({ y, e })
  }
  const ext = (y: number): [number, number] => {
    if (!rows.length) return [0, 1]
    if (y >= rows[0].y) return rows[0].e
    const last = rows[rows.length - 1]
    if (y <= last.y) return last.e
    let i = 0
    while (i < rows.length - 1 && rows[i + 1].y > y) i++
    const a = rows[i], c = rows[i + 1]
    const t = (a.y - y) / (a.y - c.y || 1)
    return [a.e[0] + (c.e[0] - a.e[0]) * t, a.e[1] + (c.e[1] - a.e[1]) * t]
  }
  return { crotch: Math.min(crotch, -1e-3), bottom: Math.min(b.minY, crotch - 1e-3), ext }
}

/** Quota normalizzata: 0 in vita, 1 al cavallo, 2 all'orlo (fuori dall'intervallo prosegue in linea). */
const toT = (h: PanelHalf, y: number) => (y >= h.crotch ? y / h.crotch : 1 + (h.crotch - y) / (h.crotch - h.bottom))
const fromT = (h: PanelHalf, t: number) => (t <= 1 ? t * h.crotch : h.crotch - (t - 1) * (h.crotch - h.bottom))

/**
 * Corrispondenza tra due pannelli di capo inferiore visti dallo stesso lato (riferimento al centro in vita
 * in (0, 0), y in alto): vita, cavallo e orlo coincidono e su ogni riga la posizione resta in proporzione
 * tra il centro (o l'interno coscia) e il fianco.
 */
export function bottomMapping(from: Vec[], to: Vec[]): (p: Vec) => Vec {
  const F = { 1: panelHalf(from, 1), [-1]: panelHalf(from, -1) } as Record<1 | -1, PanelHalf>
  const T = { 1: panelHalf(to, 1), [-1]: panelHalf(to, -1) } as Record<1 | -1, PanelHalf>
  return ([x, y]) => {
    const s: 1 | -1 = x >= 0 ? 1 : -1
    const f = F[s], g = T[s]
    const [fi, fo] = f.ext(y)
    // fuori dal capo la proporzione prosegue, ma senza allontanarsi più di una larghezza
    const u = Math.max(-1, Math.min(2, (Math.abs(x) - fi) / (fo - fi || 1)))
    const y2 = fromT(g, toT(f, y))
    const [gi, go] = g.ext(y2)
    return [s * (gi + u * (go - gi)), y2]
  }
}
