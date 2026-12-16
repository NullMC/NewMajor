// Disegna un pannello (fronte o retro) del capo su canvas: colore base, grafiche
// all-over, profili, loghi/sponsor, nomi e numeri. Usato come texture 3D e per le
// anteprime PNG salvate con l'ordine.

import type { AreaType, AreaSide } from '@/types/db'
import type { TextStyle } from '@/types/config'
import { applyFont, drawNameNumber, fontSpec, type TextKind } from '@/lib/textFit'
import { getShape, toCanvas, type GarmentShape, type Pt } from './shapes'
import type { ModelShape } from '@/types/db'

export interface PanelArea {
  id: string
  name: string
  side: AreaSide
  area_type: AreaType
  x: number
  y: number
  width: number
  height: number
}

export interface PanelLayer {
  area: PanelArea
  image?: CanvasImageSource | null
  scale?: number
  text?: string
  /** Nomi e numeri: riquadro scelto dal cliente, in frazione dell'area (centrato). */
  box?: { sx: number; sy: number }
}

export interface PanelSpec {
  shape: ModelShape
  side: AreaSide
  baseColor: string
  secondaryColor?: string | null
  layers: PanelLayer[]
  textStyle: TextStyle
  guides?: boolean
  /**
   * Ombreggiatura del contorno (profondità nella vista piana). Va esclusa dai pannelli usati come
   * texture del modello 3D, dove il bordo della sagoma verrebbe proiettato come una linea.
   */
  edges?: boolean
  highlightId?: string | null
  /** Grafica all-over del cliente: copre l'intero pannello, sotto loghi, nomi e numeri. */
  allOver?: CanvasImageSource | null
  /** Fascia sul fondo (pantaloncini e pantaloni): immagine o colore pieno, altezza in unità della sagoma. */
  /** Fasce longitudinali (spalle e maniche, fianchi dei pantaloni): immagine o colore pieno dentro i poligoni, in unità della sagoma. */
  bands?: { image: CanvasImageSource; polys: Pt[][] } | null
  /** Righe in unità della sagoma, ognuna con il suo colore. */
  stripes?: { color: string; poly: Pt[] }[] | null
  /** Metà sinistra e destra con grafica/colore propri (gambe del pantaloncino). */
  allOverHalves?: { left: CanvasImageSource | null; right: CanvasImageSource | null } | null
  /** Aree massime di stampa (guide), in unità della sagoma: centro e dimensioni. */
  zoneRects?: { cx: number; cy: number; w: number; h: number }[]
  /** Loghi e sponsor liberi in unità della sagoma (centro, dimensioni, rotazione oraria in gradi). */
  elements?: { image: CanvasImageSource; cx: number; cy: number; w: number; h: number; rotation: number }[]
  /** Logo dentro i numeri (in basso in ogni cifra), se scelto dal cliente. */
  numberLogo?: CanvasImageSource | null
}

export const PANEL_WIDTH = 1536
/** Larghezza dei pannelli live del configuratore (texture 3D e vista piana): più leggeri da caricare sulla GPU. */
export const LIVE_PANEL_WIDTH = 1024

export function panelSize(shape: GarmentShape, width = PANEL_WIDTH) {
  const { minX, maxX, minY, maxY } = shape.bounds
  return { width, height: Math.round(width * ((maxY - minY) / (maxX - minX))) }
}

function luminance(hex: string) {
  const n = parseInt(hex.replace('#', ''), 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export const isDark = (hex: string) => luminance(hex) < 0.35

/**
 * Colore del tratteggio delle aree di stampa: oro chiaro sui capi scuri, oro scuro sui capi chiari
 * (sul bianco l'oro chiaro quasi non si vede).
 */
export const guideColor = (base: string) => (isDark(base) ? 'rgba(214,184,124,.95)' : 'rgba(146,108,38,.95)')

function tracePath(ctx: CanvasRenderingContext2D, pts: Pt[], shape: GarmentShape, w: number, h: number, close = true) {
  ctx.beginPath()
  pts.forEach((p, i) => {
    const [x, y] = toCanvas(p, shape.bounds, w, h)
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
  if (close) ctx.closePath()
}

function imageSize(img: CanvasImageSource): [number, number] {
  if (img instanceof HTMLImageElement) return [img.naturalWidth || img.width, img.naturalHeight || img.height]
  if (img instanceof HTMLCanvasElement || img instanceof ImageBitmap) return [img.width, img.height]
  if (typeof OffscreenCanvas !== 'undefined' && img instanceof OffscreenCanvas) return [img.width, img.height]
  return [1, 1]
}

function drawImageFit(
  ctx: CanvasRenderingContext2D, img: CanvasImageSource,
  rx: number, ry: number, rw: number, rh: number, mode: 'contain' | 'cover', scale = 1,
) {
  const [iw, ih] = imageSize(img)
  if (!iw || !ih) return
  const s = (mode === 'cover' ? Math.max(rw / iw, rh / ih) : Math.min(rw / iw, rh / ih)) * (mode === 'cover' ? 1 : scale)
  const dw = iw * s
  const dh = ih * s
  ctx.drawImage(img, rx + (rw - dw) / 2, ry + (rh - dh) / 2, dw, dh)
}

/**
 * Testo nel riquadro. Nomi e numeri dei giocatori (`name`, `number`) con le misure reali e il logo
 * nel numero (textFit.ts); i testi delle aree di stampa (`text`) adattati al riquadro.
 */
export function drawFittedText(
  ctx: CanvasRenderingContext2D, text: string, rx: number, ry: number, rw: number, rh: number,
  style: TextStyle, kind: TextKind, logo?: CanvasImageSource | null,
) {
  if (kind !== 'text') { drawNameNumber(ctx, text, rx, ry, rw, rh, style, kind, logo); return }
  const spec = fontSpec(style.font, kind)
  let size = rh * 0.78
  applyFont(ctx, spec, size)
  const measured = ctx.measureText(text).width
  if (measured > rw * 0.96) {
    size *= (rw * 0.96) / measured
    applyFont(ctx, spec, size)
  }
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const cx = rx + rw / 2
  const cy = ry + rh / 2 + size * 0.04
  if (style.outline) {
    ctx.lineJoin = 'round'
    ctx.lineWidth = Math.max(2, size * 0.09)
    ctx.strokeStyle = style.outline
    ctx.strokeText(text, cx, cy)
  }
  ctx.fillStyle = style.color
  ctx.fillText(text, cx, cy)
}

function strokeEdges(ctx: CanvasRenderingContext2D, outline: Pt[], shape: GarmentShape, w: number, h: number) {
  const unit = w / 100
  tracePath(ctx, outline, shape, w, h)
  ctx.lineWidth = unit * 5
  ctx.strokeStyle = 'rgba(0,0,0,0.10)'
  ctx.stroke()
  ctx.lineWidth = unit * 1.6
  ctx.strokeStyle = 'rgba(0,0,0,0.12)'
  ctx.stroke()
}

/** Ombreggiatura del contorno su un pannello disegnato senza (vista piana del configuratore). */
export function drawPanelEdges(ctx: CanvasRenderingContext2D, kind: ModelShape, side: AreaSide, w: number, h: number) {
  const shape = getShape(kind)
  const outline = side === 'front' ? shape.front : shape.back
  ctx.save()
  tracePath(ctx, outline, shape, w, h)
  ctx.clip()
  strokeEdges(ctx, outline, shape, w, h)
  ctx.restore()
}

/** Disegna il pannello sul canvas indicato (ridimensionandolo se necessario). */
export function drawPanel(canvas: HTMLCanvasElement, spec: PanelSpec, width = PANEL_WIDTH) {
  const shape = getShape(spec.shape)
  const { width: w, height: h } = panelSize(shape, width)
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const outline = spec.side === 'front' ? shape.front : shape.back
  const unit = w / 100

  ctx.save()
  ctx.clearRect(0, 0, w, h)
  tracePath(ctx, outline, shape, w, h)
  ctx.clip()

  ctx.fillStyle = spec.baseColor
  ctx.fillRect(0, 0, w, h)

  const rect = (a: PanelArea) => [(a.x / 100) * w, (a.y / 100) * h, (a.width / 100) * w, (a.height / 100) * h] as const
  const sideLayers = spec.layers.filter((l) => l.area.side === spec.side)

  // 1. Grafiche all-over: quella del cliente copre tutto il pannello, quelle in area riempiono l'area
  if (spec.allOver) drawImageFit(ctx, spec.allOver, 0, 0, w, h, 'cover')
  if (spec.allOverHalves?.left) drawImageFit(ctx, spec.allOverHalves.left, 0, 0, w / 2, h, 'cover')
  if (spec.allOverHalves?.right) drawImageFit(ctx, spec.allOverHalves.right, w / 2, 0, w / 2, h, 'cover')
  // fasce longitudinali, ritagliate dalla sagoma
  for (const poly of spec.bands?.polys ?? []) {
    const pts = poly.map((p) => toCanvas(p, shape.bounds, w, h))
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
    ctx.save()
    ctx.beginPath()
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
    ctx.closePath()
    ctx.clip()
    const x0 = Math.min(...xs), y0 = Math.min(...ys)
    drawImageFit(ctx, spec.bands!.image, x0, y0, Math.max(...xs) - x0, Math.max(...ys) - y0, 'cover')
    ctx.restore()
  }
  for (const s of spec.stripes ?? []) {
    tracePath(ctx, s.poly, shape, w, h)
    ctx.fillStyle = s.color
    ctx.fill()
  }
  for (const l of sideLayers) {
    if (l.area.area_type === 'all_over' && l.image) drawImageFit(ctx, l.image, ...rect(l.area), 'cover')
  }

  // 2. Profili in colore secondario
  if (spec.secondaryColor) {
    ctx.strokeStyle = spec.secondaryColor
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.lineWidth = unit * 3.2
    for (const t of spec.side === 'front' ? shape.trims.front : shape.trims.back) {
      tracePath(ctx, t, shape, w, h, false)
      ctx.stroke()
    }
  }

  // 3. Loghi e sponsor
  for (const l of sideLayers) {
    if ((l.area.area_type === 'logo' || l.area.area_type === 'sponsor') && l.image) {
      drawImageFit(ctx, l.image, ...rect(l.area), 'contain', l.scale ?? 1)
    }
  }

  // 3b. Loghi e sponsor liberi (posizionati dal cliente)
  for (const e of spec.elements ?? []) {
    const [cx, cy] = toCanvas([e.cx, e.cy], shape.bounds, w, h)
    const sx = w / (shape.bounds.maxX - shape.bounds.minX)
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate((e.rotation * Math.PI) / 180)
    ctx.drawImage(e.image, (-e.w * sx) / 2, (-e.h * sx) / 2, e.w * sx, e.h * sx)
    ctx.restore()
  }

  // 4. Nomi e numeri
  for (const l of sideLayers) {
    if ((l.area.area_type === 'text' || l.area.area_type === 'number') && l.text) {
      // riquadro scelto dal cliente, centrato nell'area
      const [x, y, rw, rh] = rect(l.area)
      const bw = rw * (l.box?.sx ?? 1), bh = rh * (l.box?.sy ?? 1)
      const num = l.area.area_type === 'number'
      drawFittedText(ctx, l.text, x + (rw - bw) / 2, y + (rh - bh) / 2, bw, bh, spec.textStyle, num ? 'number' : 'name', num ? spec.numberLogo : null)
    }
  }

  // 5. Ombreggiatura dei bordi (profondità nella vista piana)
  if (spec.edges !== false) strokeEdges(ctx, outline, shape, w, h)

  // 6a. Aree massime di stampa del cliente (guide tratteggiate oro)
  for (const r of spec.zoneRects ?? []) {
    const [cx, cy] = toCanvas([r.cx, r.cy], shape.bounds, w, h)
    const sx = w / (shape.bounds.maxX - shape.bounds.minX)
    ctx.setLineDash([unit * 1, unit * 0.8])
    ctx.lineWidth = unit * 0.45
    ctx.strokeStyle = guideColor(spec.baseColor)
    ctx.strokeRect(cx - (r.w * sx) / 2, cy - (r.h * sx) / 2, r.w * sx, r.h * sx)
    ctx.setLineDash([])
  }

  // 6. Guide delle aree (solo in modifica)
  if (spec.guides) {
    const dark = isDark(spec.baseColor)
    for (const l of sideLayers) {
      const filled = !!l.image || !!l.text
      const hl = spec.highlightId === l.area.id
      if (filled && !hl) continue
      // L'area all-over copre l'intero pannello: mostrala solo quando è evidenziata
      if (l.area.area_type === 'all_over' && !hl) continue
      const [x, y, rw, rh] = rect(l.area)
      ctx.setLineDash([unit * 1.2, unit * 0.9])
      ctx.lineWidth = unit * (hl ? 0.65 : 0.45)
      ctx.strokeStyle = hl ? '#C2A063' : dark ? 'rgba(255,255,255,0.55)' : 'rgba(14,14,16,0.4)'
      ctx.strokeRect(x, y, rw, rh)
      ctx.setLineDash([])
      if (!filled) {
        ctx.font = `600 ${Math.max(unit * 1.9, 11)}px "Inter Variable", Inter, sans-serif`
        ctx.fillStyle = hl ? '#C2A063' : dark ? 'rgba(255,255,255,0.7)' : 'rgba(14,14,16,0.5)'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(l.area.name, x + rw / 2, y + rh / 2, rw * 0.92)
      }
    }
  }
  ctx.restore()
}

export function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/png', quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

/** Assicura che i font usati per nomi/numeri siano caricati prima di disegnare. */
export async function ensureFonts() {
  if (!('fonts' in document)) return
  await Promise.allSettled([
    document.fonts.load('800 64px "Archivo Variable"'),
    document.fonts.load('700 64px "Inter Variable"'),
  ])
}
