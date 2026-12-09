// Disegno in piano del capo con i pezzi del cartamodello, per le anteprime salvate con l'ordine.
//
// Ogni pezzo è già disegnato come nel file di produzione (drawPieceCanvas: fondo, grafiche, fasce,
// nomi e numeri in mm sul contorno vero); qui i pezzi vengono solo ritagliati sul contorno e
// accostati come si vedono a capo cucito e steso, con le misure reali del cartamodello:
// - capi superiori: il busto del lato inquadrato; dietro lo scollo l'interno del dietro; le maniche
//   piegate sulla linea della sommità (si vede la metà davanti o dietro), con la sommità sulla punta
//   della spalla e la cucitura sotto il braccio verso l'ascella del busto;
// - pantaloncini e pantaloni (gambe intere): di ogni gamba la metà tra il fianco (legSideLine) e il
//   centro davanti o dietro, unite sul centro in vita; sotto il cavallo le gambe si aprono un poco,
//   come steso in piano. Il davanti della gamba destra di chi lo indossa sta a sinistra di chi guarda.
// I pezzi sono guardati dall'esterno, come nel cartamodello: nessuno va specchiato.

import { bounds, type Bounds, type PieceAnchor, type Vec } from '@/lib/patterns/geometry'
import { anchorOf } from '@/lib/patterns/placement'
import { legSideLine } from '@/lib/patterns/bands'
import { underarmPoints } from '@/lib/patterns/seams'

/**
 * Pezzo disegnato: canvas sul riquadro `box` (mm, y verso l'alto; senza, quello del contorno), come
 * drawPieceCanvas. Un margine attorno al contorno serve a coprire il giromanica (vedi topView).
 */
export interface FlatPiece { canvas: HTMLCanvasElement; outline: Vec[]; anchor: PieceAnchor; box?: Bounds }
export type FlatPieces = Partial<Record<'front' | 'back' | 'sleeve_left' | 'sleeve_right' | 'leg_left' | 'leg_right', FlatPiece>>

/** Affine nel formato del canvas: x' = a·x + c·y + e, y' = b·x + d·y + f. */
type Affine = [number, number, number, number, number, number]
const ID: Affine = [1, 0, 0, 1, 0, 0]
const mul = (A: Affine, B: Affine): Affine => [
  A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1],
  A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3],
  A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5],
]
const apply = (m: Affine, [x, y]: Vec): Vec => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
const translate = (x: number, y: number): Affine => [1, 0, 0, 1, x, y]
const rotate = (t: number): Affine => [Math.cos(t), Math.sin(t), -Math.sin(t), Math.cos(t), 0, 0]

/** Parte del poligono con nx·x + ny·y + c ≥ 0 (Sutherland–Hodgman su un semipiano). */
function clipHalf(poly: Vec[], nx: number, ny: number, c: number): Vec[] {
  const out: Vec[] = []
  const f = ([x, y]: Vec) => nx * x + ny * y + c
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length]
    const fp = f(p), fq = f(q)
    if (fp >= 0) out.push(p)
    if ((fp >= 0) !== (fq >= 0)) { const t = fp / (fp - fq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]) }
  }
  return out
}

/** Contenuto di un pezzo: la parte `poly` (mm del pezzo) portata sulla vista con `m`. */
interface FlatItem { piece: FlatPiece; poly: Vec[]; m: Affine }
/**
 * Parte del capo: uno o più ritagli dello stesso pezzo e il loro contorno sulla vista (mm, y in alto).
 * `shade`: interno del capo, più scuro e senza ombra; `bare`: solo tessuto, senza bordo né cucitura.
 */
interface FlatPart { items: FlatItem[]; outline: Vec[]; shade?: number; bare?: boolean }
export interface FlatView { parts: FlatPart[]; bounds: Bounds }

function view(parts: FlatPart[]): FlatView | null {
  const pts = parts.flatMap((p) => p.outline)
  return pts.length >= 3 ? { parts, bounds: bounds(pts) } : null
}

const part = (items: FlatItem[], outline?: Vec[], shade?: number): FlatPart =>
  ({ items, outline: outline ?? items.flatMap((it) => it.poly.map((p) => apply(it.m, p))), shade })

/** Margine (mm) dei canvas dei pezzi attorno al contorno. */
export const PIECE_MARGIN_MM = 40

/** Tratto di contorno tra due suoi punti, nel verso più corto. */
function chainBetween(outline: Vec[], a: Vec, b: Vec): Vec[] {
  const n = outline.length
  const idx = (q: Vec) => outline.findIndex((p) => p[0] === q[0] && p[1] === q[1])
  const ia = idx(a), ib = idx(b)
  if (ia < 0 || ib < 0) return [a, b]
  const walk = (dir: 1 | -1) => {
    const out: Vec[] = []
    for (let i = ia, k = 0; k <= n; i = (i + dir + n) % n, k++) { out.push(outline[i]); if (i === ib) break }
    return out
  }
  const len = (c: Vec[]) => c.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - c[i - 1][0], p[1] - c[i - 1][1]) : 0), 0)
  const f = walk(1), r = walk(-1)
  return len(f) <= len(r) ? f : r
}

/** Punte delle spalle: per lato, il punto più esterno nella parte alta (vedi shoulderStripesAt). */
function shoulderTips(outline: Vec[], ax: number): { left?: Vec; right?: Vec } {
  const b = bounds(outline)
  const tip = (side: -1 | 1) => {
    const pts = outline.filter((p) => (p[0] - ax) * side > 0)
    if (!pts.length) return undefined
    const neck = pts.reduce((a, p) => (p[1] > a[1] ? p : a))
    return pts.filter((p) => p[1] >= neck[1] - b.height * 0.15).reduce((a, p) => ((p[0] - ax) * side > (a[0] - ax) * side ? p : a))
  }
  return { left: tip(-1), right: tip(1) }
}

/** Punto più alto del contorno da ciascun lato del riferimento (angoli del collo). */
function neckCorners(outline: Vec[], ax: number): Vec[] {
  return [-1, 1].flatMap((side) => {
    const pts = outline.filter((p) => (p[0] - ax) * side > 0)
    return pts.length ? [pts.reduce((a, p) => (p[1] > a[1] ? p : a))] : []
  })
}

/** Capo superiore (davanti/dietro con maniche) visto dal lato indicato. */
export function topView(p: FlatPieces, side: 'front' | 'back'): FlatView | null {
  const body = p[side]
  if (!body) return null
  const parts: FlatPart[] = []
  const [ax, ay] = anchorOf(body)
  const bb = bounds(body.outline)

  // interno del dietro, visibile dentro lo scollo del davanti (più scuro)
  if (side === 'front' && p.back) {
    const back = p.back
    const m = translate(ax - anchorOf(back)[0], bb.maxY - bounds(back.outline).maxY)
    const corners = neckCorners(body.outline, ax)
    const half = Math.max(40, ...corners.map((c) => Math.abs(c[0] - ax))) + 5
    // riquadro dello scollo nelle coordinate del dietro (m è una traslazione)
    let poly = back.outline
    const [tx, ty] = [m[4], m[5]]
    poly = clipHalf(poly, 1, 0, -(ax - half - tx))
    poly = clipHalf(poly, -1, 0, ax + half - tx)
    poly = clipHalf(poly, 0, 1, -(ay - 10 - ty))
    if (poly.length >= 3) parts.push(part([{ piece: back, poly, m }], undefined, 0.38))
  }

  // maniche: a sinistra di chi guarda la manica destra (davanti) o sinistra (dietro), di cui si vede
  // la metà a destra della sommità; a destra l'altra, con la metà a sinistra
  const tips = shoulderTips(body.outline, ax)
  const arms = underarmPoints(body.outline, side)
  const sleeves = side === 'front'
    ? [['left', p.sleeve_right, 'sleeve_right', 1], ['right', p.sleeve_left, 'sleeve_left', -1]] as const
    : [['left', p.sleeve_left, 'sleeve_left', 1], ['right', p.sleeve_right, 'sleeve_right', -1]] as const
  for (const [at, sl, kind, half] of sleeves) {
    const S = tips[at], B = arms[at]
    if (!sl || !S || !B) continue
    const C = anchorOf(sl)
    const U = underarmPoints(sl.outline, kind)[half > 0 ? 'right' : 'left']
    if (!U) continue
    // la corda sommità → ascella della manica sulla corda spalla → ascella del busto
    const t = Math.atan2(B[1] - S[1], B[0] - S[0]) - Math.atan2(U[1] - C[1], U[0] - C[0])
    const m = mul(translate(S[0], S[1]), mul(rotate(t), translate(-C[0], -C[1])))
    const poly = clipHalf(sl.outline, half, 0, -half * C[0])
    if (poly.length < 3) continue
    parts.push(part([{ piece: sl, poly, m }]))
    // in piano il giromanica del busto è più incavato della testa della manica (che nel capo vero vi
    // gira attorno): lo spazio tra la corda spalla → ascella e il giromanica si copre con la manica,
    // fino alla cucitura del busto
    const inv = mul(translate(C[0], C[1]), mul(rotate(-t), translate(-S[0], -S[1])))
    const scoop = chainBetween(body.outline, S, B)
    if (scoop.length >= 3) parts.push({ items: [{ piece: sl, poly: scoop.map((q) => apply(inv, q)), m }], outline: scoop, bare: true })
  }

  parts.push(part([{ piece: body, poly: body.outline, m: ID }]))
  return view(parts)
}

/** Apertura tra le gambe sotto il cavallo: rientro del bordo interno per mm di discesa. */
const LEG_OPENING = 0.25
/** Sovrapposizione sul centro (mm): il cavallo non è perfettamente dritto, niente fessure tra le gambe. */
const CENTER_OVERLAP = 8

/** Pantaloncino o pantalone (gambe intere) visto dal lato indicato. */
export function bottomView(p: FlatPieces, side: 'front' | 'back'): FlatView | null {
  const legs = side === 'front' ? [[-1, p.leg_right], [1, p.leg_left]] as const : [[-1, p.leg_left], [1, p.leg_right]] as const
  const parts: FlatPart[] = []
  for (const [vs, leg] of legs) {
    if (!leg) return null
    const [Ax, Ay] = anchorOf(leg, side)
    const line = legSideLine(leg)
    const x0 = line(0), g = line(1) - x0 // fianco: x = x0 + g·y
    // verso il centro del capo, nel pezzo (+1: il centro è a destra del fianco)
    const inward = Math.sign(Ax - line(Ay)) || -vs
    // cavallo: il punto del contorno più verso il centro
    const yc = leg.outline.reduce((a, q) => (q[0] * inward > a[0] * inward ? q : a))[1]
    // la cucitura centrale sopra il cavallo può rientrare rispetto al riferimento (vita sagomata):
    // la gamba si accosta al centro di quel tanto, così tra le due gambe non resta una fessura
    const mid = (Ax + line(Ay)) / 2
    const seam = leg.outline.filter((q) => q[1] > yc && (q[0] - mid) * inward > 0).map((q) => (q[0] - Ax) * inward)
    const d = Math.max(0, -Math.min(0, ...seam))
    const reach = CENTER_OVERLAP - d // oltre il riferimento, nel pezzo
    // metà tra il fianco e il centro, con un filo di sovrapposizione oltre il centro; sotto il cavallo
    // il bordo interno si allontana dal centro (la gamba gira verso l'interno coscia): le gambe si
    // separano a V e il fianco resta dritto
    let half = clipHalf(leg.outline, inward, -inward * g, -inward * x0)
    half = clipHalf(half, -inward, 0, inward * Ax + reach)
    half = clipHalf(half, -inward, LEG_OPENING, inward * Ax + reach - LEG_OPENING * yc)
    if (half.length < 3) return null
    // nella vista il centro va verso il centro del capo (-vs): se il pezzo lo ha dall'altra parte, si specchia
    const flip = inward === -vs ? 1 : -1
    const m: Affine = mul([flip, 0, 0, 1, 0, 0], translate(-Ax + inward * d, -Ay))
    parts.push(part([{ piece: leg, poly: half, m }]))
  }
  return view(parts)
}

/** Pannello della composizione: disegno in piano o immagine della sagoma con la sua misura in mm. */
export type KitPanel = { kind: 'flat'; view: FlatView } | { kind: 'image'; canvas: HTMLCanvasElement; widthMm: number; heightMm: number }

const panelSize = (p: KitPanel) => p.kind === 'flat'
  ? { w: p.view.bounds.width, h: p.view.bounds.height }
  : { w: p.widthMm, h: p.heightMm }

function tracePoly(ctx: CanvasRenderingContext2D, poly: Vec[]) {
  ctx.beginPath()
  poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
  ctx.closePath()
}

/** Disegna una vista in piano con la trasformazione `V` (mm della vista → pixel); `px`: pixel per mm. */
function drawFlat(ctx: CanvasRenderingContext2D, v: FlatView, V: Affine, px: number) {
  const toPx = (poly: Vec[]) => poly.map((q) => apply(V, q))
  // ombra leggera sotto il capo: le sagome si disegnano fuori dal canvas e resta solo l'ombra
  const OFF = 20000
  ctx.save()
  ctx.shadowColor = 'rgba(14,14,16,.22)'
  ctx.shadowBlur = 18 * px
  ctx.shadowOffsetX = OFF
  ctx.shadowOffsetY = 6 * px
  ctx.fillStyle = '#000'
  for (const p of v.parts) { if (p.shade || p.bare) continue; tracePoly(ctx, toPx(p.outline).map(([x, y]) => [x - OFF, y])); ctx.fill() }
  ctx.restore()
  for (const p of v.parts) {
    for (const it of p.items) {
      const pb = it.piece.box ?? bounds(it.piece.outline)
      const kc = it.piece.canvas.width / Math.max(pb.width, 1e-6)
      // pixel del canvas del pezzo → mm del pezzo (y in alto)
      const P: Affine = [1 / kc, 0, 0, -1 / kc, pb.minX, pb.maxY]
      ctx.save()
      ctx.setTransform(...mul(V, it.m))
      tracePoly(ctx, it.poly)
      ctx.clip()
      ctx.setTransform(...mul(V, mul(it.m, P)))
      ctx.drawImage(it.piece.canvas, 0, 0)
      ctx.restore()
    }
    if (p.bare) continue
    const outline = toPx(p.outline)
    ctx.save()
    tracePoly(ctx, outline)
    ctx.clip()
    if (p.shade) { ctx.fillStyle = `rgba(14,14,16,${p.shade})`; ctx.fill() }
    // bordo un po' più scuro all'interno: dà spessore al tessuto
    ctx.lineWidth = 10 * px
    ctx.strokeStyle = 'rgba(14,14,16,.07)'
    ctx.stroke()
    ctx.restore()
    tracePoly(ctx, outline)
    ctx.lineWidth = Math.max(1, 1.2 * px)
    ctx.strokeStyle = 'rgba(14,14,16,.35)'
    ctx.stroke()
  }
}

/**
 * Composizione delle viste dei componenti uno sotto l'altro (maglia sopra, pantaloncino sotto), in
 * scala tra loro: l'immagine dell'ordine mostra l'intero kit dal lato indicato.
 */
export function composePanels(panels: KitPanel[], widthPx = 1200): HTMLCanvasElement {
  const sizes = panels.map(panelSize)
  const W = Math.max(1, ...sizes.map((s) => s.w))
  const gap = panels.length > 1 ? Math.max(40, W * 0.06) : 0
  const pad = W * 0.04
  const H = sizes.reduce((a, s) => a + s.h, 0) + gap * (panels.length - 1)
  const S = widthPx / (W + pad * 2)
  const c = document.createElement('canvas')
  c.width = Math.round(widthPx)
  c.height = Math.max(1, Math.round((H + pad * 2) * S))
  const ctx = c.getContext('2d')
  if (!ctx) return c
  ctx.imageSmoothingQuality = 'high'
  let top = pad
  panels.forEach((p, i) => {
    const { w, h } = sizes[i]
    const left = pad + (W - w) / 2
    if (p.kind === 'image') ctx.drawImage(p.canvas, left * S, top * S, w * S, h * S)
    else {
      const b = p.view.bounds
      // mm della vista (y in alto) → pixel della composizione
      const V: Affine = [S, 0, 0, -S, (left - b.minX) * S, (top + b.maxY) * S]
      drawFlat(ctx, p.view, V, S)
    }
    top += h + gap
  })
  return c
}

/** Un pezzo da solo, ritagliato sul contorno (anteprime delle maniche). */
export function pieceImage(piece: FlatPiece, widthPx = 900): HTMLCanvasElement {
  const v = view([part([{ piece, poly: piece.outline, m: ID }])])
  return v ? composePanels([{ kind: 'flat', view: v }], widthPx) : piece.canvas
}
