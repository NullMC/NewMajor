// Ricostruzione del capo dai pezzi del cartamodello: ogni pezzo (davanti, dietro, maniche) viene
// disegnato su un canvas esattamente come nel file di produzione (fondo o colore della sezione,
// grafica all-over, fascia, nomi, numeri e aree di stampa in mm) e applicato alla mesh del modello
// 3D che corrisponde allo stesso pezzo (UV normalizzate sul riquadro del pezzo, vedi
// scripts/models/piece_uv.mjs; per le gambe di pantaloncini e pantaloni scripts/models/leg_uv.mjs,
// adattate al pezzo con fitTable). Così l'anteprima mostra le grafiche
// dove verranno stampate e cucite.

import type { AssetRef, StripesConfig, TextStyle } from '@/types/config'
import { bounds, type Bounds, type PieceAnchor, type Vec } from '@/lib/patterns/geometry'
import { horizontalHits } from '@/lib/patterns/placement'
import { bandPolygons, legSideLine, legWaistY, stripeShapes, type StripeShape } from '@/lib/patterns/bands'
import { drawPatternCanvas, piecePattern } from '@/lib/patterns/templates'
import type { ModelPiece } from './pieceModels'
import type { Box } from '@/lib/printing'
import type { PieceJob } from '@/lib/production/plan'
import { drawFittedText } from './panel'
import { hemCornerY, seamRemap, underarmY } from '@/lib/patterns/seams'

export type PieceCanvasKind = 'front' | 'back' | 'sleeve_left' | 'sleeve_right' | 'leg_left' | 'leg_right'
export const PIECE_CANVAS_KINDS: PieceCanvasKind[] = ['front', 'back', 'sleeve_left', 'sleeve_right', 'leg_left', 'leg_right']

/**
 * Sagome con un modello 3D preparato per la ricostruzione dai pezzi (mesh nominate per pezzo e UV
 * normalizzate): con il cartamodello del prodotto l'anteprima usa i pezzi invece della proiezione.
 */
export const PIECE_MODELS: Partial<Record<string, PieceCanvasKind[]>> = {
  tshirt: ['front', 'back'], // pezzi indispensabili; le maniche se presenti
  tank: ['front', 'back'],
  cap_sleeve: ['front', 'back'], // le manichine se presenti
  shorts: ['leg_left', 'leg_right'],
  short_shorts: ['leg_left', 'leg_right'],
}

/**
 * Cavallo dei modelli 3D con le gambe: altezza s delle UV (0 in vita, 1 all'orlo) dove il bordo davanti
 * e il bordo dietro del pezzo si incontrano, misurata con scripts/models/leg_crotch.mjs (media delle due
 * gambe: sono simmetriche e un valore diverso per gamba sfalserebbe i motivi tra l'una e l'altra). Il
 * pezzo del cartamodello si adatta alla gamba con vita, cavallo e orlo allineati (fitTable).
 */
export const LEG_MODEL_CROTCH: Partial<Record<string, number>> = {
  shorts: 0.542,
  short_shorts: 0.746,
}

/** Cavallo della gamba del cartamodello (v dall'alto del pezzo): media delle punte davanti e dietro. */
export function legCrotchV(outline: Vec[]): number | null {
  if (outline.length < 3) return null
  const b = bounds(outline)
  const l = outline.reduce((a, q) => (q[0] < a[0] ? q : a)), r = outline.reduce((a, q) => (q[0] > a[0] ? q : a))
  const v = (b.maxY - (l[1] + r[1]) / 2) / (b.height || 1)
  return v > 0.05 && v < 0.98 ? v : null
}
export type PieceCanvases = Partial<Record<PieceCanvasKind, HTMLCanvasElement>>
/** Contorno e riferimenti dei pezzi disegnati (per adattare le UV delle gambe). */
export type PieceShapes = Partial<Record<PieceCanvasKind, { outline: Vec[]; anchor: PieceAnchor }>>
/**
 * Livello delle fasce disegnato sul pezzo del modello 3D (UV originali del modello): le righe restano
 * dritte sulla stoffa e si incontrano sulla cucitura della spalla, senza le deformazioni
 * dell'adattamento al cartamodello. Il file di produzione usa le fasce del cartamodello.
 */
export interface PieceSet { canvases: PieceCanvases; shapes: PieceShapes; overlays?: PieceCanvases }

/** Intervallo [sinistra, destra] (mm) del pezzo a ogni riga, dall'alto (riga 0) al basso (riga ROWS). */
function outlineRows(outline: Vec[], ROWS: number): [number, number][] {
  const b = bounds(outline)
  const rows: [number, number][] = []
  for (let i = 0; i <= ROWS; i++) {
    // un soffio dentro il riquadro per avere sempre un'intersezione
    const y = b.maxY - (i / ROWS) * b.height * 0.998 - b.height * 0.001
    const xs = horizontalHits(outline, y)
    rows.push(xs.length >= 2 ? [xs[0], xs[xs.length - 1]] : rows[rows.length - 1] ?? [b.minX, b.maxX])
  }
  return rows
}

/** Interpolazione di una tabella di righe alla quota v (0 in alto, 1 in basso). */
function rowAt(rows: [number, number][], v: number): [number, number] {
  const R = rows.length - 1
  const f = Math.min(1, Math.max(0, v)) * R, r0 = Math.floor(f), r1 = Math.min(R, r0 + 1), k = f - r0
  return [rows[r0][0] + (rows[r1][0] - rows[r0][0]) * k, rows[r0][1] + (rows[r1][1] - rows[r0][1]) * k]
}

/** Righe della tabella di adattamento (altezze campionate da v = 0 a v = 1). */
export const FIT_ROWS = 256

/**
 * Tabella dell'adattamento dal pezzo del modello 3D al canvas del pezzo del cartamodello: per FIT_ROWS
 * altezze v del modello (0 in alto, 1 in basso) [dl, dr, dv, dm]. Un punto (u, v) del modello va sul
 * canvas all'altezza dv, in larghezza da dl (u = 0) a dm (u = 0,5) a dr (u = 1). Il materiale la applica pixel per pixel (vedi ModelGarment):
 * calcolata solo ai vertici, tra un vertice e l'altro le linee delle grafiche diventerebbero spezzate.
 *
 * - Busto e maniche: le UV del modello sono già il suo pezzo in piano (piece_uv.mjs), che va sul
 *   riquadro del pezzo del cartamodello: in larghezza in proporzione, in altezza con l'ascella e
 *   l'orlo sulla cucitura del modello portati su quelli del cartamodello (seamRemap). Così le righe
 *   restano dritte e, con il riferimento dei motivi allineato all'ascella (seamOrigin), davanti,
 *   dietro e maniche si incontrano alla stessa quota sui fianchi e sotto il braccio. Adattare ogni
 *   riga alla larghezza dei contorni piegherebbe invece le linee dove giromanica e spalle dei due
 *   pezzi non sono alla stessa altezza. Il canvas è pieno fino ai bordi del riquadro, quindi nessuna
 *   parte resta scoperta; le fasce sono disegnate sul pezzo del modello (drawModelOverlay).
 * - Gambe: le UV del modello sono (t, s) di leg_uv.mjs, giro attorno alla gamba dal bordo "davanti"
 *   del pezzo a quello "dietro" e altezza dalla vita all'orlo. Ogni riga copre l'intera larghezza
 *   del pezzo a quell'altezza, con il lato esterno della gamba (u = 0,5) sulla retta del fianco del
 *   cartamodello (legSideLine): le fasce laterali, dritte sul pezzo, restano dritte sul fianco. In
 *   altezza il cavallo del modello (`crotch`, LEG_MODEL_CROTCH) va sul cavallo del cartamodello, come
 *   l'ascella delle maglie: tra cavallo e orlo in proporzione, sopra con la stessa curva dei busti.
 *   Sopra l'angolo più basso della vita le righe tengono la larghezza della vita.
 */
export function fitTable(shape: { outline: Vec[]; anchor: PieceAnchor }, kind: string, model?: ModelPiece | null, crotch?: number | null): Float32Array {
  const out = new Float32Array(FIT_ROWS * 4)
  const leg = kind === 'leg_left' || kind === 'leg_right'
  if (!leg) {
    const remap = model ? modelToPattern(kind, model, shape.outline) : null
    for (let j = 0; j < FIT_ROWS; j++) {
      const v = j / (FIT_ROWS - 1)
      out.set([0, 1, remap ? remap(v) : v, 0.5], j * 4)
    }
    return out
  }
  const b = bounds(shape.outline)
  const dst = outlineRows(shape.outline, 240)
  const nx = (x: number) => (x - b.minX) / b.width
  // il bordo "davanti" del pezzo è quello del centro davanti in vita (x, y), l'altro è il dietro (bx, by)
  const frontLeft = (shape.anchor.x ?? b.minX) <= (shape.anchor.bx ?? b.maxX)
  const side = legSideLine(shape)
  // sopra l'angolo più basso della vita il pezzo ha solo il triangolo del dietro: lì le righe tengono
  // la larghezza della vita, invece di stringere tutto il giro della gamba sul triangolo
  // (un soffio sotto l'angolo: le righe campionate a cavallo prenderebbero metà del bordo della vita)
  const vW = Math.max(0, Math.min(1, (b.maxY - legWaistY(shape)) / b.height + 0.01))
  const dimaCrotch = legCrotchV(shape.outline)
  const remap = crotch && dimaCrotch ? seamRemap([crotch, 1], [dimaCrotch, 1]) : (v: number) => v
  for (let j = 0; j < FIT_ROWS; j++) {
    const v = remap(j / (FIT_ROWS - 1))
    const vr = Math.max(v, vW)
    const [xl, xr] = rowAt(dst, vr)
    const xm = Math.min(xr - 1, Math.max(xl + 1, side(b.maxY - vr * b.height)))
    out.set([nx(frontLeft ? xl : xr), nx(frontLeft ? xr : xl), v, nx(xm)], j * 4)
  }
  return out
}

/**
 * Altezza sul pezzo del cartamodello (v, 0 in alto) di un'altezza del pezzo del modello: ascella e
 * orlo sulla cucitura dell'uno su quelli dell'altro; null se non si trovano.
 */
function modelToPattern(kind: string, model: ModelPiece, outline: Vec[]): ((v: number) => number) | null {
  const [W, H] = model.mm
  const mOutline: Vec[] = model.outline.map(([u, v]) => [u * W, (1 - v) * H])
  const knots = (pts: Vec[]) => {
    const b = bounds(pts)
    const u = underarmY(pts, kind), h = hemCornerY(pts, kind)
    return u == null || h == null || b.height <= 0 ? null : [(b.maxY - u) / b.height, (b.maxY - h) / b.height] as [number, number]
  }
  const from = knots(mOutline), to = knots(outline)
  return from && to ? seamRemap(from, to) : null
}

/** Le UV del modello portate sul canvas del pezzo con la tabella (stessi calcoli del materiale). */
export function fitUv(uvs: ArrayLike<number>, table: Float32Array): Float32Array {
  const out = new Float32Array(uvs.length)
  for (let i = 0; i < uvs.length; i += 2) {
    const u = uvs[i], v = uvs[i + 1]
    const f = Math.min(1, Math.max(0, v)) * (FIT_ROWS - 1), r0 = Math.floor(f), r1 = Math.min(FIT_ROWS - 1, r0 + 1), k = f - r0
    const [dl, dr, dv, dm] = [0, 1, 2, 3].map((c) => table[r0 * 4 + c] + (table[r1 * 4 + c] - table[r0 * 4 + c]) * k)
    const t = Math.min(1.05, Math.max(-0.05, u))
    out[i] = t < 0.5 ? dl + 2 * t * (dm - dl) : dm + (2 * t - 1) * (dr - dm)
    out[i + 1] = dv
  }
  return out
}

/** Riquadro (mm) coperto dal canvas di drawPieceCanvas: quello del contorno più il margine. */
export function pieceCanvasBox(cut: Vec[], marginMm = 0): Bounds {
  const b = bounds(cut)
  if (!marginMm) return b
  return { minX: b.minX - marginMm, minY: b.minY - marginMm, maxX: b.maxX + marginMm, maxY: b.maxY + marginMm, width: b.width + marginMm * 2, height: b.height + marginMm * 2 }
}

/** Guide sul pezzo (cm dal riferimento): area di stampa utilizzabile e aree fisse. */
/** `fixed`: aree del prodotto ancora da compilare (name vuoto = compilata ma selezionata: solo il contorno). */
/** Guide sul pezzo: aree di stampa del lato (`zones`), aree fisse; `color` del tratteggio delle aree. */
export interface PieceGuides { anchor: Vec; zones?: Box[]; color?: string; fixed?: { name: string; box: Box; highlight?: boolean }[] }

/**
 * Disegna il pezzo sul canvas (lato lungo `maxPx`), riempiendo l'intero riquadro: la mesh del
 * modello può uscire di poco dal contorno del cartamodello e non deve restare scoperta. Con
 * `marginMm` il canvas copre anche un margine attorno al riquadro (il motivo resta quello del pezzo).
 */
export function drawPieceCanvas(
  canvas: HTMLCanvasElement, job: PieceJob, image: (a: AssetRef) => CanvasImageSource | null, textStyle: TextStyle,
  guides?: PieceGuides | null, maxPx = 1024, marginMm = 0,
) {
  const b = pieceCanvasBox(job.cut, marginMm)
  const k = maxPx / Math.max(b.width, b.height)
  const w = Math.max(1, Math.round(b.width * k)), h = Math.max(1, Math.round(b.height * k))
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const X = (x: number) => (x - b.minX) * k
  const Y = (y: number) => (b.maxY - y) * k
  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = job.fill
  ctx.fillRect(0, 0, w, h)

  const cover = (img: CanvasImageSource, x: number, y: number, cw: number, ch: number) => {
    const iw = (img as HTMLImageElement).naturalWidth || (img as HTMLCanvasElement).width || 1
    const ih = (img as HTMLImageElement).naturalHeight || (img as HTMLCanvasElement).height || 1
    const s = Math.max(cw / iw, ch / ih)
    ctx.drawImage(img, x + (cw - iw * s) / 2, y + (ch - ih * s) / 2, iw * s, ih * s)
  }
  if (job.allOver?.template) {
    // modello pronto: motivo vettoriale in mm reali attorno al riferimento del pezzo
    drawPatternCanvas(ctx, piecePattern(job.allOver.template, job.cut, job.origin), (v) => [X(v[0]), Y(v[1])])
  } else if (job.allOver) {
    const img = image(job.allOver)
    if (img) {
      // come nel file di produzione: l'immagine copre il riquadro del pezzo; il margine (se c'è) ne
      // riceve una copia allargata sotto, solo per non restare a tinta unita
      const cb = bounds(job.cut)
      if (marginMm) cover(img, 0, 0, w, h)
      cover(img, X(cb.minX), Y(cb.maxY), cb.width * k, cb.height * k)
    }
  }
  for (const s of job.band?.shapes ?? []) {
    // righe: ognuna con il suo colore
    ctx.beginPath()
    s.poly.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))))
    ctx.closePath()
    ctx.fillStyle = s.color
    ctx.fill()
  }
  if (job.band) {
    // fasce longitudinali come nel file di produzione (spalla e manica, lato della gamba)
    for (const poly of job.band.polys) {
      ctx.save()
      ctx.beginPath()
      poly.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))))
      ctx.closePath()
      ctx.clip()
      if (job.band.color) { ctx.fillStyle = job.band.color; ctx.fillRect(0, 0, w, h) }
      else if (job.band.asset) {
        const img = image(job.band.asset)
        const pb = bounds(poly)
        if (img) cover(img, X(pb.minX), Y(pb.maxY), pb.width * k, pb.height * k)
      }
      ctx.restore()
    }
  }
  for (const p of job.placements) {
    const pw = p.w * k, ph = p.h * k
    let img: CanvasImageSource | null = null
    if (p.kind === 'text' && p.text) {
      const t = document.createElement('canvas')
      t.width = Math.max(1, Math.round(pw))
      t.height = Math.max(1, Math.round(ph))
      drawFittedText(t.getContext('2d')!, p.text, 0, 0, t.width, t.height, p.textStyle ?? textStyle, p.textKind ?? 'text', p.logo ? image(p.logo) : null)
      img = t
    } else if (p.asset) img = image(p.asset)
    if (!img) continue
    const iw = (img as HTMLImageElement).naturalWidth || (img as HTMLCanvasElement).width || 1
    const ih = (img as HTMLImageElement).naturalHeight || (img as HTMLCanvasElement).height || 1
    const s = Math.min(pw / iw, ph / ih)
    ctx.save()
    ctx.translate(X(p.center[0]), Y(p.center[1]))
    ctx.rotate((p.rotation * Math.PI) / 180) // rotazione oraria, y verso il basso
    ctx.drawImage(img, (-iw * s) / 2, (-ih * s) / 2, iw * s, ih * s)
    ctx.restore()
  }

  if (guides) {
    const [ax, ay] = guides.anchor
    const rect = (bx: Box) => [X(ax + bx.x1 * 10), Y(ay - bx.y1 * 10), (bx.x2 - bx.x1) * 10 * k, (bx.y2 - bx.y1) * 10 * k] as const
    ctx.save()
    ctx.lineWidth = Math.max(2, w / 300)
    ctx.setLineDash([ctx.lineWidth * 4, ctx.lineWidth * 3])
    for (const f of guides.fixed ?? []) {
      const [x, y, rw, rh] = rect(f.box)
      ctx.strokeStyle = f.highlight ? 'rgba(194,160,99,.95)' : 'rgba(80,80,90,.7)'
      ctx.strokeRect(x, y, rw, rh)
      if (!f.name) continue
      ctx.fillStyle = f.highlight ? 'rgba(194,160,99,1)' : 'rgba(80,80,90,.8)'
      ctx.font = `600 ${Math.max(12, w / 40)}px Inter, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(f.name, x + rw / 2, y + rh / 2)
    }
    for (const z of guides.zones ?? []) {
      const [x, y, rw, rh] = rect(z)
      ctx.strokeStyle = guides.color ?? 'rgba(194,160,99,.95)'
      ctx.strokeRect(x, y, rw, rh)
    }
    ctx.restore()
  }
}

/**
 * Fasce per l'anteprima 3D: calcolate sul pezzo del modello (le sue cuciture di spalla e giromanica
 * possono essere diverse da quelle del cartamodello, es. spalla scesa) e riportate sul pezzo del
 * prodotto con lo stesso adattamento riga per riga delle UV. Così sul modello la fascia segue la
 * cucitura della spalla e la sommità della manica; nel file di produzione resta quella del
 * cartamodello.
 */
export function modelBandPolys(kind: string, model: ModelPiece, shape: { outline: Vec[] }, widthMm: number): Vec[][] {
  const m = modelPieceShape(kind, model)
  return mapModelPolys(m, shape, bandPolygons(kind, m.piece, widthMm, false))
}

/** Righe calcolate sul pezzo del modello 3D e riportate sul pezzo del prodotto (vedi modelBandPolys). */
export function modelStripeShapes(kind: string, model: ModelPiece, shape: { outline: Vec[] }, stripes: StripesConfig): StripeShape[] {
  const m = modelPieceShape(kind, model)
  const shapes = stripeShapes(kind, m.piece, stripes, false)
  const polys = mapModelPolys(m, shape, shapes.map((s) => s.poly))
  return shapes.map((s, i) => ({ color: s.color, poly: polys[i] }))
}

function modelPieceShape(kind: string, model: ModelPiece) {
  const [W, H] = model.mm
  const mOutline: Vec[] = model.outline.map(([u, v]) => [u * W, (1 - v) * H])
  const top = mOutline.reduce((a, p) => (p[1] > a[1] ? p : a))
  // maniche: righe centrate dove la spalla incontra la manica (cap), altrimenti sulla testa della manica
  const ax = kind === 'sleeve_left' || kind === 'sleeve_right' ? (model.cap ? model.cap[0] * W : top[0]) : W / 2
  return { W, H, mOutline, piece: { outline: mOutline, anchor: { x: ax, y: H } } }
}

function mapModelPolys(m: ReturnType<typeof modelPieceShape>, shape: { outline: Vec[] }, polys: Vec[][]): Vec[][] {
  const { W, H, mOutline } = m
  const src = outlineRows(mOutline, 240)
  const dst = outlineRows(shape.outline, 240)
  const b = bounds(shape.outline)
  const scale = b.width / W
  return polys.map((poly) => poly.map(([x, y]) => {
    const v = (H - y) / H
    // righe cercate un po' dentro il pezzo: agli estremi un orlo curvo o una punta danno righe di un solo punto
    const vr = Math.min(0.97, Math.max(0.03, v))
    const [sl, sr] = rowAt(src, vr), [dl, dr] = rowAt(dst, vr)
    // righe molto strette (testa della manica, punte): distanza dal centro con la scala del pezzo,
    // altrimenti la posizione in proporzione alla larghezza della riga
    const X = sr - sl >= 60
      ? dl + ((x - sl) / (sr - sl)) * (dr - dl)
      : (dl + dr) / 2 + (x - (sl + sr) / 2) * scale
    return [X, b.maxY - v * b.height] as Vec
  }))
}

/** Fasce o righe del pezzo del modello, nelle sue coordinate (mm, y verso l'alto). */
export function modelOverlayItems(kind: string, model: ModelPiece, stripes: StripesConfig | null, widthMm: number): Vec[][] | StripeShape[] {
  const m = modelPieceShape(kind, model)
  return stripes ? stripeShapes(kind, m.piece, stripes, false) : bandPolygons(kind, m.piece, widthMm, false)
}

/**
 * Disegna il livello delle fasce sul canvas del pezzo del modello (riquadro W × H mm, trasparente
 * fuori dalle fasce). Righe con il loro colore; fascia unica in colore o con la grafica.
 */
export function drawModelOverlay(
  canvas: HTMLCanvasElement, model: ModelPiece,
  content: { shapes?: StripeShape[]; polys?: Vec[][]; color?: string | null; image?: CanvasImageSource | null } | null, maxPx = 1024,
) {
  const [W, H] = model.mm
  const k = maxPx / Math.max(W, H)
  const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k))
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, w, h)
  if (!content) return
  const path = (poly: Vec[]) => {
    ctx.beginPath()
    poly.forEach(([x, y], i) => (i ? ctx.lineTo(x * k, (H - y) * k) : ctx.moveTo(x * k, (H - y) * k)))
    ctx.closePath()
  }
  for (const s of content.shapes ?? []) { path(s.poly); ctx.fillStyle = s.color; ctx.fill() }
  for (const poly of content.polys ?? []) {
    if (content.color) { path(poly); ctx.fillStyle = content.color; ctx.fill(); continue }
    const img = content.image
    if (!img) continue
    const b = bounds(poly)
    const iw = (img as HTMLImageElement).naturalWidth || (img as HTMLCanvasElement).width || 1
    const ih = (img as HTMLImageElement).naturalHeight || (img as HTMLCanvasElement).height || 1
    const bx = b.minX * k, by = (H - b.maxY) * k, bw = b.width * k, bh = b.height * k
    const s = Math.max(bw / iw, bh / ih)
    ctx.save()
    path(poly)
    ctx.clip()
    ctx.drawImage(img, bx + (bw - iw * s) / 2, by + (bh - ih * s) / 2, iw * s, ih * s)
    ctx.restore()
  }
}
