// Nomi, numeri e testi in vettoriale per il file di produzione: contorni dei caratteri (Archivo e
// Inter variabili, letti con fontkit) disposti con le stesse regole dell'anteprima (lib/textFit.ts):
// lettere o cifre alte quanto il riquadro, strette in orizzontale se il testo è più largo, contorno
// dentro le misure, logo in basso dentro ogni cifra dei numeri. Così nel PDF i testi sono tracciati
// modificabili in Illustrator (non immagini).
//
// Coordinate: millimetri nel riquadro dell'elemento, origine in alto a sinistra, y verso il basso.
// Le funzioni sono pure, salvo la posizione dei loghi nei numeri (maschera su canvas, solo browser).

import { create, type Font } from 'fontkit'
import type { TextStyle } from '@/types/config'
import { fitScale, fontSpec, MASK_H, OUTLINE_EM, placeLogos, REF, type FontSpec, type Spot, type TextKind } from '@/lib/textFit'

/** Comando di un tracciato: spostamento, linea, curva di Bézier cubica, chiusura. */
export type PathCmd = ['M', number, number] | ['L', number, number] | ['C', number, number, number, number, number, number] | ['Z']

export interface VectorText {
  /** Contorni delle lettere (riempimento con regola nonzero). */
  path: PathCmd[]
  color: string
  /** Contorno del testo: tratto sullo stesso tracciato, sotto il riempimento. */
  outline: { color: string; width: number } | null
  /** Loghi dentro le cifre dei numeri, ritagliati sul tracciato. */
  logos: Spot[]
}

/** Caratteri in ordine di ricerca dei glifi (latino, poi latino esteso). */
export interface TextFonts { archivo: Font[]; inter: Font[] }

export function parseTextFonts(bytes: { archivo: Uint8Array[]; inter: Uint8Array[] }): TextFonts {
  const one = (b: Uint8Array) => {
    const f = create(b)
    if (!('layout' in f)) throw new Error('Carattere non valido.')
    return f as Font
  }
  return { archivo: bytes.archivo.map(one), inter: bytes.inter.map(one) }
}

// Istanze dei caratteri variabili (peso e larghezza), una per combinazione
const instances = new WeakMap<Font, Map<string, Font>>()
function instance(font: Font, axes: Record<string, number>): Font {
  const key = JSON.stringify(axes)
  let m = instances.get(font)
  if (!m) instances.set(font, (m = new Map()))
  let f = m.get(key)
  if (!f) m.set(key, (f = font.getVariation(axes)))
  return f
}

const isInter = (spec: FontSpec) => spec.family.includes('Inter')
/** Assi del carattere variabile come nell'anteprima: font-stretch condensed = 75%, expanded = 125%. */
export function fontAxes(spec: FontSpec): Record<string, number> {
  return isInter(spec) ? { wght: spec.weight } : { wght: spec.weight, wdth: spec.stretch === 'condensed' ? 75 : spec.stretch === 'expanded' ? 125 : 100 }
}

export interface Shaped {
  /** Contorni in unità di REF (corpo REF), y verso il basso, baseline a 0, x dall'inizio del testo. */
  cmds: PathCmd[]
  /** Ingombro dell'inchiostro come measureText: a sinistra e a destra dell'inizio, sopra e sotto la baseline. */
  left: number; right: number; ascent: number; descent: number
  /** Avanzamento totale. */
  advance: number
  /** Inizio di ogni carattere (avanzamento dall'inizio), più la fine. */
  stops: number[]
  /** Ascendente e discendente del carattere principale (unità di REF, positivi). */
  fontAscent: number; fontDescent: number
}

/** Contorni di un testo in un carattere (con i glifi mancanti presi dai caratteri successivi). */
export function shapeText(text: string, fonts: Font[], axes: Record<string, number>): Shaped {
  const chars = Array.from(text)
  const pick = (ch: string) => {
    const cp = ch.codePointAt(0)!
    const i = fonts.findIndex((f) => f.hasGlyphForCodePoint(cp))
    return i < 0 ? 0 : i
  }
  // gruppi consecutivi di caratteri dello stesso file
  const runs: { font: number; text: string; count: number }[] = []
  for (const ch of chars) {
    const fi = /\s/.test(ch) && runs.length ? runs[runs.length - 1].font : pick(ch)
    const last = runs[runs.length - 1]
    if (last && last.font === fi) { last.text += ch; last.count++ } else runs.push({ font: fi, text: ch, count: 1 })
  }
  const cmds: PathCmd[] = []
  let pen = 0
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  const stops = [0]
  for (const run of runs) {
    const font = instance(fonts[run.font], axes)
    const s = REF / font.unitsPerEm
    const gr = font.layout(run.text)
    const runStops: number[] = []
    gr.glyphs.forEach((g, i) => {
      const p = gr.positions[i]
      const gx = pen + p.xOffset * s, gy = p.yOffset * s
      const P = (x: number, y: number): [number, number] => [gx + x * s, -(gy + y * s)]
      let cur: [number, number] = [0, 0]
      let start: [number, number] = [0, 0]
      const path = g.path
      for (const c of path.commands) {
        const a = c.args
        if (c.command === 'moveTo') { cur = start = P(a[0], a[1]); cmds.push(['M', ...cur]) }
        else if (c.command === 'lineTo') { cur = P(a[0], a[1]); cmds.push(['L', ...cur]) }
        else if (c.command === 'quadraticCurveTo') {
          // quadratica → cubica: punti di controllo a 2/3 verso il controllo
          const q = P(a[0], a[1]), e = P(a[2], a[3])
          cmds.push(['C', cur[0] + (2 / 3) * (q[0] - cur[0]), cur[1] + (2 / 3) * (q[1] - cur[1]), e[0] + (2 / 3) * (q[0] - e[0]), e[1] + (2 / 3) * (q[1] - e[1]), e[0], e[1]])
          cur = e
        } else if (c.command === 'bezierCurveTo') {
          const c1 = P(a[0], a[1]), c2 = P(a[2], a[3]), e = P(a[4], a[5])
          cmds.push(['C', c1[0], c1[1], c2[0], c2[1], e[0], e[1]])
          cur = e
        } else { cmds.push(['Z']); cur = start }
      }
      const b = path.commands.length ? path.bbox : null
      if (b && Number.isFinite(b.minX) && b.maxX > b.minX) {
        minX = Math.min(minX, gx + b.minX * s); maxX = Math.max(maxX, gx + b.maxX * s)
        minY = Math.min(minY, gy + b.minY * s); maxY = Math.max(maxY, gy + b.maxY * s)
      }
      // inizio di ogni carattere: le legature dividono il loro avanzamento tra i caratteri
      const n = Math.max(1, g.codePoints.length)
      for (let j = 1; j <= n; j++) runStops.push(pen + (p.xAdvance * s * j) / n)
      pen += p.xAdvance * s
    })
    // se i glifi non corrispondono ai caratteri (scomposizioni), inizio in proporzione
    if (runStops.length === run.count) stops.push(...runStops)
    else for (let j = 1; j <= run.count; j++) stops.push(stops[stops.length - 1] + ((runStops[runStops.length - 1] ?? pen) - stops[stops.length - 1]) / (run.count - j + 1))
  }
  const main = instance(fonts[0], axes)
  const fs = REF / main.unitsPerEm
  const ink = Number.isFinite(minX)
  return {
    cmds,
    left: ink ? -minX : 0, right: ink ? maxX : 0, ascent: ink ? maxY : 0, descent: ink ? -minY : 0,
    advance: pen, stops,
    fontAscent: main.ascent * fs, fontDescent: Math.abs(main.descent) * fs,
  }
}

const mapPath = (cmds: PathCmd[], f: (x: number, y: number) => [number, number]): PathCmd[] =>
  cmds.map((c) => {
    if (c[0] === 'Z') return c
    if (c[0] === 'C') { const a = f(c[1], c[2]), b = f(c[3], c[4]), e = f(c[5], c[6]); return ['C', a[0], a[1], b[0], b[1], e[0], e[1]] }
    return [c[0], ...f(c[1], c[2])]
  })

/** Tracciato SVG (per Path2D e per i test). */
export function svgPath(cmds: PathCmd[], digits = 3): string {
  const n = (v: number) => String(Math.round(v * 10 ** digits) / 10 ** digits)
  return cmds.map((c) => c[0] + c.slice(1).map((v) => n(v as number)).join(' ')).join('')
}

/** Riquadro dei punti di un tracciato (punti di controllo compresi). */
export function pathBox(cmds: PathCmd[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const c of cmds) for (let i = 1; i < c.length; i += 2) {
    const x = c[i] as number, y = c[i + 1] as number
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y)
  }
  return { minX, minY, maxX, maxY }
}

/**
 * Testo nel riquadro (w × h mm), come drawFittedText dell'anteprima. `logoAspect` (larghezza/altezza
 * del logo nei numeri) attiva la ricerca della posizione dei loghi (solo nel browser).
 */
export function vectorText(text: string, kind: TextKind, w: number, h: number, style: TextStyle, fonts: TextFonts, logoAspect?: number | null): VectorText | null {
  if (!text.trim() || w <= 0 || h <= 0) return null
  return kind === 'text' ? freeText(text, w, h, style, fonts) : nameNumber(text, kind, w, h, style, fonts, logoAspect ?? null)
}

function nameNumber(text: string, kind: 'name' | 'number', rw: number, rh: number, style: TextStyle, fonts: TextFonts, logoAspect: number | null): VectorText | null {
  const spec = fontSpec(kind === 'number' ? style.numberFont ?? style.font : style.font, kind)
  const family = isInter(spec) ? fonts.inter : fonts.archivo
  const axes = fontAxes(spec)
  const sh = shapeText(text, family, axes)
  if (!sh.cmds.length) return null
  const ref = shapeText(kind === 'number' ? '0' : 'H', family, axes)
  const m = { left: sh.left, right: sh.right, ascent: sh.ascent, descent: sh.descent, refAscent: ref.ascent, refDescent: kind === 'number' ? ref.descent : 0 }
  const { k, sx } = fitScale(m, rw, rh, !!style.outline)
  const size = REF * k
  const ol = style.outline ? OUTLINE_EM * size : 0
  let base = rh / 2 + ((m.refAscent - m.refDescent) / 2) * k
  const top = base - m.ascent * k - ol / 2
  if (top < 0) base -= top
  const bottom = base + m.descent * k + ol / 2
  if (bottom > rh) base -= bottom - rh
  const cx = rw / 2
  const x0 = -((m.right - m.left) / 2) * k
  const path = mapPath(sh.cmds, (x, y) => [cx + sx * (x0 + x * k), base + y * k])
  const spots = kind === 'number' && logoAspect && typeof document !== 'undefined' ? logoSpots(text, sh, m, sx, logoAspect) : []
  return {
    path, color: style.color,
    outline: style.outline ? { color: style.outline, width: ol } : null,
    logos: spots.map((s) => ({ x: cx + s.x * k, y: base + s.y * k, w: s.w * k, h: s.h * k })),
  }
}

/** Testo delle aree di stampa: corpo pari al 78% dell'altezza, ridotto se non entra in larghezza, centrato. */
function freeText(text: string, rw: number, rh: number, style: TextStyle, fonts: TextFonts): VectorText | null {
  const spec = fontSpec(style.font, 'text')
  const sh = shapeText(text, isInter(spec) ? fonts.inter : fonts.archivo, fontAxes(spec))
  if (!sh.cmds.length || sh.advance <= 0) return null
  let size = rh * 0.78
  if ((sh.advance * size) / REF > rw * 0.96) size *= (rw * 0.96) / ((sh.advance * size) / REF)
  const k = size / REF
  const cy = rh / 2 + size * 0.04
  // baseline "middle" del canvas: a metà del riquadro dell'em del carattere
  const em = sh.fontAscent + sh.fontDescent
  const base = cy + ((sh.fontAscent - sh.fontDescent) / em / 2) * size
  const x0 = rw / 2 - (sh.advance * k) / 2
  return {
    path: mapPath(sh.cmds, (x, y) => [x0 + x * k, base + y * k]),
    color: style.color,
    outline: style.outline ? { color: style.outline, width: size * 0.09 } : null,
    logos: [],
  }
}

/** Path2D del tracciato con una trasformazione dei punti. */
export function toPath2D(cmds: PathCmd[], f: (x: number, y: number) => [number, number] = (x, y) => [x, y]): Path2D {
  const p = new Path2D()
  for (const c of mapPath(cmds, f)) {
    if (c[0] === 'M') p.moveTo(c[1], c[2])
    else if (c[0] === 'L') p.lineTo(c[1], c[2])
    else if (c[0] === 'C') p.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6])
    else p.closePath()
  }
  return p
}

/**
 * Loghi nelle cifre (unità di REF: x dal centro del testo dopo la stretta, y dalla baseline), come
 * nell'anteprima ma sulla maschera del tracciato vettoriale.
 */
function logoSpots(text: string, sh: Shaped, m: { left: number; right: number; ascent: number; descent: number; refAscent: number; refDescent: number }, sx: number, aspect: number): Spot[] {
  const refH = m.refAscent + m.refDescent
  if (refH <= 0) return []
  const f = MASK_H / refH
  const pad = 4
  const w = Math.ceil((m.left + m.right) * sx * f) + pad * 2, h = Math.ceil((m.ascent + m.descent) * f) + pad * 2
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  const ox = w / 2, oy = pad + m.ascent * f
  const x0 = -((m.right - m.left) / 2)
  ctx.fillStyle = '#000'
  ctx.fill(toPath2D(sh.cmds, (x, y) => [ox + sx * (x0 + x) * f, oy + y * f]))
  const data = ctx.getImageData(0, 0, w, h).data
  const mask = new Uint8Array(w * h)
  for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4 + 3] > 200 ? 1 : 0
  const ranges: [number, number][] = []
  Array.from(text).forEach((ch, i) => {
    if (!/\S/.test(ch) || i + 1 >= sh.stops.length) return
    const a = ox + (x0 + sh.stops[i]) * f * sx, b = ox + (x0 + sh.stops[i + 1]) * f * sx
    ranges.push([Math.max(0, Math.floor(a)), Math.min(w, Math.ceil(b))])
  })
  const found = placeLogos(mask, w, h, ranges, aspect, MASK_H, Math.round(oy + m.refDescent * f))
  return found.map((s) => ({ x: (s.x - ox) / f, y: (s.y - oy) / f, w: s.w / f, h: s.h / f }))
}
