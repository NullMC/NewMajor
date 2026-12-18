// Nomi e numeri dei giocatori: caratteri, misure e logo dentro il numero.
//
// - Caratteri: Archivo (variabile in larghezza) normale, stretto e largo, e Inter. Gli stessi
//   nell'anteprima 2D e 3D e nel file di produzione, che li disegna in vettoriale con le stesse
//   regole (lib/production/vectorText.ts).
// - Misure: il cliente sceglie altezza e larghezza (cm) entro quelle di stampa dell'area. Le lettere
//   maiuscole o le cifre sono alte esattamente quanto l'altezza scelta, uguali per tutti i giocatori;
//   la larghezza è il massimo: un nome o un numero più largo viene stretto in orizzontale (fino a
//   MIN_SQUEEZE, poi rimpicciolito), uno più corto resta com'è, centrato.
// - Logo nel numero (facoltativo, gratuito): lo stesso logo in basso dentro ogni cifra, alla
//   baseline, grande quanto entra nel tratto della cifra (uguale in tutte le cifre del numero) e
//   ritagliato sul numero, così non ne esce mai.

import type { TextFont, TextStyle } from '@/types/config'

export type TextKind = 'text' | 'name' | 'number'

export const TEXT_FONTS: { id: TextFont; label: string }[] = [
  { id: 'block', label: 'Sport' },
  { id: 'condensed', label: 'Stretto' },
  { id: 'wide', label: 'Largo' },
  { id: 'classic', label: 'Classico' },
]

const ARCHIVO = '"Archivo Variable", Archivo, sans-serif'
const INTER = '"Inter Variable", Inter, sans-serif'

export interface FontSpec { family: string; weight: number; stretch: 'normal' | 'condensed' | 'expanded'; css: { fontFamily: string; fontWeight: number; fontStretch: string } }

/** Carattere, peso e larghezza; `css` per le anteprime dei pulsanti. */
export function fontSpec(font: TextFont | undefined, kind: TextKind): FontSpec {
  const weight = kind === 'number' || font === 'condensed' || font === 'wide' ? 800 : 700
  const family = font === 'classic' ? INTER : ARCHIVO
  const stretch = font === 'condensed' ? 'condensed' : font === 'wide' ? 'expanded' : 'normal'
  return { family, weight, stretch, css: { fontFamily: family, fontWeight: weight, fontStretch: stretch === 'condensed' ? '75%' : stretch === 'expanded' ? '125%' : '100%' } }
}

/** Imposta il carattere sul canvas (la larghezza dopo `font`, che la azzera). */
export function applyFont(ctx: CanvasRenderingContext2D, spec: FontSpec, px: number) {
  ctx.font = `${spec.stretch === 'normal' ? '' : `${spec.stretch} `}${spec.weight} ${px}px ${spec.family}`
  const c = ctx as CanvasRenderingContext2D & { fontStretch?: string }
  if ('fontStretch' in c) c.fontStretch = spec.stretch
}

// Misure --------------------------------------------------------------------------------------

/** Misura minima di nomi e numeri scelta dal cliente (cm). */
export const TEXT_MIN_CM = 1

/**
 * Riquadro di stampa (cm) di un nome o di un numero: le misure scelte dal cliente, entro quelle
 * dell'area; senza scelta, quelle dell'area.
 */
export function textBoxCm(
  area: { print_width_cm: number | string; print_height_cm: number | string },
  ac?: { widthCm?: number; heightCm?: number } | null,
): { w: number; h: number } {
  const W = Number(area.print_width_cm), H = Number(area.print_height_cm)
  const pick = (v: number | undefined, max: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(max, Math.max(TEXT_MIN_CM, v)) : max)
  return { w: pick(ac?.widthCm, W), h: pick(ac?.heightCm, H) }
}

/** Larghezza minima rispetto a quella del carattere prima di rimpicciolire il testo. */
export const MIN_SQUEEZE = 0.55
/** Spessore del contorno, in frazione della dimensione del carattere. */
export const OUTLINE_EM = 0.09
/** Dimensione del carattere su cui si misura il testo (px). */
export const REF = 200

interface Metrics {
  left: number; right: number; ascent: number; descent: number
  /** Altezza di riferimento: cifra 0 per i numeri, maiuscola H per i nomi. */
  refAscent: number; refDescent: number
  /** Inizio di ogni carattere (avanzamento dal punto di partenza), più la fine. */
  stops: number[]
}

let measureCtx: CanvasRenderingContext2D | null = null
const metricsCache = new Map<string, Metrics>()

function measure(text: string, spec: FontSpec, kind: TextKind): Metrics {
  const key = `${spec.family}|${spec.weight}|${spec.stretch}|${kind}|${text}`
  const hit = metricsCache.get(key)
  if (hit) return hit
  measureCtx ??= document.createElement('canvas').getContext('2d')!
  const ctx = measureCtx
  applyFont(ctx, spec, REF)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  const m = ctx.measureText(text)
  const r = ctx.measureText(kind === 'number' ? '0' : 'H')
  const chars = Array.from(text)
  const stops = [0]
  for (let i = 1; i <= chars.length; i++) stops.push(ctx.measureText(chars.slice(0, i).join('')).width)
  const out: Metrics = {
    left: m.actualBoundingBoxLeft, right: m.actualBoundingBoxRight,
    ascent: m.actualBoundingBoxAscent, descent: m.actualBoundingBoxDescent,
    refAscent: r.actualBoundingBoxAscent, refDescent: kind === 'number' ? r.actualBoundingBoxDescent : 0,
    stops,
  }
  if (metricsCache.size > 500) metricsCache.clear()
  metricsCache.set(key, out)
  return out
}

/** Scala (rispetto a REF) e stretta orizzontale del testo nel riquadro. */
export function fitScale(
  m: { left: number; right: number; ascent: number; descent: number; refAscent: number; refDescent: number },
  rw: number, rh: number, outline: boolean,
): { k: number; sx: number } {
  const ol = outline ? OUTLINE_EM * REF : 0
  const inkH = Math.max(m.refAscent + m.refDescent, m.ascent + m.descent)
  const inkW = Math.max(1e-6, m.left + m.right)
  let k = rh / (inkH + ol)
  let sx = 1
  if (inkW * k + ol * k > rw) {
    sx = (rw - ol * k) / (inkW * k)
    if (sx < MIN_SQUEEZE) {
      sx = MIN_SQUEEZE
      k = rw / (inkW * MIN_SQUEEZE + ol)
    }
  }
  return { k, sx }
}

/**
 * Nome o numero nel riquadro (rx, ry, rw, rh): lettere o cifre alte quanto il riquadro, strette se
 * il testo è più largo, centrate. Con `logo` (solo numeri) il logo va in basso dentro ogni cifra.
 */
export function drawNameNumber(
  ctx: CanvasRenderingContext2D, text: string, rx: number, ry: number, rw: number, rh: number,
  style: TextStyle, kind: 'name' | 'number', logo?: CanvasImageSource | null,
) {
  if (!text || rw <= 0 || rh <= 0) return
  const spec = fontSpec(kind === 'number' ? style.numberFont ?? style.font : style.font, kind)
  const m = measure(text, spec, kind)
  const { k, sx } = fitScale(m, rw, rh, !!style.outline)
  const size = REF * k
  const ol = style.outline ? OUTLINE_EM * size : 0
  // baseline: la cifra o la maiuscola di riferimento centrata nel riquadro, poi dentro il riquadro
  let base = ry + rh / 2 + ((m.refAscent - m.refDescent) / 2) * k
  const top = base - m.ascent * k - ol / 2
  if (top < ry) base += ry - top
  const bottom = base + m.descent * k + ol / 2
  if (bottom > ry + rh) base -= bottom - (ry + rh)
  const cx = rx + rw / 2
  const x0 = -((m.right - m.left) / 2) * k // inizio del testo rispetto al centro, prima della stretta

  const paint = (c: CanvasRenderingContext2D, ox: number, oy: number, mode: 'fill' | 'stroke') => {
    c.save()
    c.translate(ox, oy)
    c.scale(sx, 1)
    applyFont(c, spec, size)
    c.textAlign = 'left'
    c.textBaseline = 'alphabetic'
    if (mode === 'stroke') {
      c.lineJoin = 'round'
      c.lineWidth = ol
      c.strokeStyle = style.outline!
      c.strokeText(text, x0, 0)
    } else {
      c.fillStyle = style.color
      c.fillText(text, x0, 0)
    }
    c.restore()
  }

  if (style.outline) paint(ctx, cx, base, 'stroke')
  const spots = kind === 'number' && logo ? logoSpots(text, spec, m, sx, imageAspect(logo)) : null
  if (!spots?.length) { paint(ctx, cx, base, 'fill'); return }

  // numero e loghi su un livello a parte: i loghi sono ritagliati sul numero (source-atop)
  const W = Math.max(1, Math.ceil(rw)), H = Math.max(1, Math.ceil(rh))
  const layer = document.createElement('canvas')
  layer.width = W
  layer.height = H
  const lc = layer.getContext('2d')!
  paint(lc, cx - rx, base - ry, 'fill')
  lc.globalCompositeOperation = 'source-atop'
  for (const s of spots) {
    // coordinate del testo (unità di REF, x dal centro dopo la stretta, y dalla baseline)
    lc.drawImage(logo!, cx - rx + s.x * k, base - ry + s.y * k, s.w * k, s.h * k)
  }
  ctx.drawImage(layer, rx, ry, W, H)
}

function imageAspect(img: CanvasImageSource): number {
  const w = (img as HTMLImageElement).naturalWidth || (img as { width?: number }).width || 1
  const h = (img as HTMLImageElement).naturalHeight || (img as { height?: number }).height || 1
  return Math.max(0.2, Math.min(5, Number(w) / Number(h)))
}

// Logo dentro le cifre --------------------------------------------------------------------------

/** Altezza massima e minima del logo rispetto all'altezza delle cifre; margine attorno al logo. */
export const LOGO_MAX = 0.2
const LOGO_MIN = 0.05
const LOGO_PAD = 0.018
/** Altezza delle cifre nella maschera su cui si cerca la posizione dei loghi (px). */
export const MASK_H = 160

export interface Spot { x: number; y: number; w: number; h: number }

const spotCache = new Map<string, Spot[]>()

/**
 * Posizione dei loghi per un numero, in unità di REF: x dal centro del testo (dopo la stretta),
 * y dalla baseline (verso il basso). Calcolata su una maschera del numero a bassa risoluzione.
 */
function logoSpots(text: string, spec: FontSpec, m: Metrics, sx: number, aspect: number): Spot[] {
  const key = `${spec.family}|${spec.weight}|${spec.stretch}|${text}|${sx.toFixed(3)}|${aspect.toFixed(2)}`
  const hit = spotCache.get(key)
  if (hit) return hit
  const refH = m.refAscent + m.refDescent
  const f = MASK_H / refH // px della maschera per unità di REF
  const pad = 4
  const inkW = (m.left + m.right) * sx
  const w = Math.ceil(inkW * f) + pad * 2, h = Math.ceil((m.ascent + m.descent) * f) + pad * 2
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  // centro del testo in x = w/2, baseline in y = pad + ascent
  const ox = w / 2, oy = pad + m.ascent * f
  const x0 = -((m.right - m.left) / 2)
  ctx.save()
  ctx.translate(ox, oy)
  ctx.scale(sx, 1)
  applyFont(ctx, spec, REF * f)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = '#000'
  ctx.fillText(text, x0 * f, 0)
  ctx.restore()
  const data = ctx.getImageData(0, 0, w, h).data
  const mask = new Uint8Array(w * h)
  for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4 + 3] > 200 ? 1 : 0
  const chars = Array.from(text)
  const ranges: [number, number][] = []
  chars.forEach((ch, i) => {
    if (!/\S/.test(ch)) return
    const a = ox + (x0 + m.stops[i]) * f * sx, b = ox + (x0 + m.stops[i + 1]) * f * sx
    ranges.push([Math.max(0, Math.floor(a)), Math.min(w, Math.ceil(b))])
  })
  const found = placeLogos(mask, w, h, ranges, aspect, MASK_H, Math.round(oy + m.refDescent * f))
  const out = found.map((s) => ({ x: (s.x - ox) / f, y: (s.y - oy) / f, w: s.w / f, h: s.h / f }))
  if (spotCache.size > 300) spotCache.clear()
  spotCache.set(key, out)
  return out
}

/** Tabella delle somme (integrale) della maschera, per controllare un rettangolo in O(1). */
function integral(mask: Uint8Array, w: number, h: number): Int32Array {
  const s = new Int32Array((w + 1) * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      row += mask[y * w + x]
      s[(y + 1) * (w + 1) + x + 1] = s[y * (w + 1) + x + 1] + row
    }
  }
  return s
}

/**
 * Loghi nelle cifre di un numero, sulla maschera (1 = numero). Per ogni cifra (intervallo di
 * colonne in `ranges`) il logo è centrato sul tratto più largo in fondo alla cifra (la pancia dello
 * 0, la base dell'1 o del 2, il gambo del 7) e sta tutto dentro il numero, con un margine, il più in
 * basso possibile. L'altezza è la stessa in tutte le cifre: la più grande che entra in ognuna, tra
 * LOGO_MIN e LOGO_MAX dell'altezza delle cifre (`digitH` px; `baseline` = riga più bassa delle cifre).
 * Funzione pura (testata in tests/patterns.test.ts).
 */
export function placeLogos(
  mask: Uint8Array, w: number, h: number, ranges: [number, number][], aspect: number, digitH: number, baseline: number,
): Spot[] {
  if (!ranges.length) return []
  const S = integral(mask, w, h)
  const full = (x: number, y: number, rw: number, rh: number) => {
    if (x < 0 || y < 0 || x + rw > w || y + rh > h) return false
    const a = S[y * (w + 1) + x], b = S[y * (w + 1) + x + rw], c = S[(y + rh) * (w + 1) + x], d = S[(y + rh) * (w + 1) + x + rw]
    return d - b - c + a === rw * rh
  }
  const pad = Math.max(1, Math.round(LOGO_PAD * digitH))
  const yMin = Math.max(0, Math.round(baseline - digitH * 0.55))
  const shift = Math.max(1, Math.round(0.03 * digitH))
  // centro del tratto in fondo a ogni cifra: il segmento di numero più lungo su una riga appena sopra
  // la base, dentro il tratto inferiore (risalendo se la riga è vuota)
  const centers = ranges.map(([x0, x1]) => {
    for (let y = Math.round(baseline - Math.max(2, 0.025 * digitH)); y >= yMin; y--) {
      let best: [number, number] | null = null
      let a = -1
      for (let x = x0; x <= x1; x++) {
        const ink = x < x1 && mask[y * w + x] === 1
        if (ink && a < 0) a = x
        if (!ink && a >= 0) {
          if (!best || x - a > best[1] - best[0]) best = [a, x]
          a = -1
        }
      }
      if (best) return (best[0] + best[1]) / 2
    }
    return null
  })
  /** Posizione più bassa per un logo alto L centrato (al più `shift` px di scarto) in `cx`, o null. */
  const spot = (cx: number, L: number): Spot | null => {
    const lw = Math.max(1, Math.round(L * aspect)), lh = Math.max(1, Math.round(L))
    const bw = lw + pad * 2, bh = lh + pad * 2
    const x0 = Math.round(cx - bw / 2)
    for (let y = Math.min(h, baseline + pad) - bh; y >= yMin; y--) {
      for (let d = 0; d <= shift; d++) {
        for (const x of d ? [x0 - d, x0 + d] : [x0]) {
          if (full(x, y, bw, bh)) return { x: x + pad, y: y + pad, w: lw, h: lh }
        }
      }
    }
    return null
  }
  const cs = centers.filter((c): c is number => c !== null)
  if (!cs.length) return []
  // altezza comune: la più grande che entra in ogni cifra (ricerca binaria in px)
  let lo = Math.max(1, Math.floor(LOGO_MIN * digitH)), hi = Math.ceil(LOGO_MAX * digitH)
  if (cs.some((c) => !spot(c, lo))) return []
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (cs.every((c) => spot(c, mid))) lo = mid
    else hi = mid - 1
  }
  return cs.map((c) => spot(c, lo)!)
}
