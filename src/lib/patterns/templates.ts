// Modelli all-over pronti: motivi geometrici e astratti generati da codice, in alternativa alla
// grafica caricata dal cliente.
//
// Ogni motivo è un elenco di livelli (un colore pieno e i suoi poligoni) in millimetri reali, nelle
// coordinate del motivo: origine nel riferimento del pezzo (centro collo per davanti e dietro,
// sommità della manica, centro vita per le gambe) e y verso l'alto, come i cartamodelli. Così:
// - righe e motivi hanno la stessa misura su davanti, dietro e maniche e su tutte le taglie;
// - davanti e dietro si allineano sull'asse centrale;
// - lo stesso modello si disegna su canvas (anteprima), in SVG (archivio dell'ordine) e in
//   vettoriale nel PDF di produzione, senza perdita di risoluzione.
// I motivi casuali usano un generatore deterministico per cella: il risultato dipende solo dalla
// variante (`seed`) e dalla posizione, non dal pezzo su cui si disegna.

import type { PatternId, PatternSpec } from '@/types/config'
import { signedArea, type Vec } from './geometry'

export interface PatternLayer { color: string; polys: Vec[][] }
/** Riquadro in mm nelle coordinate del motivo. */
export interface Region { x0: number; y0: number; x1: number; y1: number }

export interface PatternInfo {
  id: PatternId
  name: string
  hint: string
  /** Il motivo usa il terzo colore (dettagli). */
  usesDetail: boolean
  /** Il motivo cambia con la variante. */
  random: boolean
}

export const PATTERNS: PatternInfo[] = [
  { id: 'pinstripe', name: 'Gessato', hint: 'Righe verticali sottili alternate', usesDetail: true, random: false },
  { id: 'bands', name: 'Bande verticali', hint: 'Bande larghe con filetti', usesDetail: true, random: false },
  { id: 'hoops', name: 'Strisce orizzontali', hint: 'Bande orizzontali con filetto', usesDetail: true, random: false },
  { id: 'slashes', name: 'Tagli diagonali', hint: 'Tratti affusolati in diagonale', usesDetail: true, random: true },
  { id: 'halftone', name: 'Puntinato sfumato', hint: 'Punti che sfumano dal petto in giù', usesDetail: false, random: false },
  { id: 'brush', name: 'Pennellate', hint: 'Fascia di pennellate sul petto', usesDetail: true, random: true },
  { id: 'shards', name: 'Schegge', hint: 'Sfaccettature con venature', usesDetail: true, random: true },
  { id: 'waves', name: 'Onde', hint: 'Linee ondulate', usesDetail: true, random: false },
  { id: 'chevron', name: 'Zig-zag', hint: 'Bande a spina di pesce', usesDetail: true, random: false },
  { id: 'camo', name: 'Mimetico', hint: 'Macchie astratte', usesDetail: true, random: true },
  { id: 'diamonds', name: 'Rombi', hint: 'Rombi tono su tono', usesDetail: false, random: false },
  { id: 'speedlines', name: 'Linee dinamiche', hint: 'Tratti orizzontali che si ispessiscono', usesDetail: false, random: true },
]

export const patternInfo = (id: PatternId) => PATTERNS.find((p) => p.id === id) ?? PATTERNS[0]

// Colori ---------------------------------------------------------------------------------------

const rgbOf = (hex: string): [number, number, number] => {
  const n = parseInt((hex || '#000000').replace('#', '').padEnd(6, '0').slice(0, 6), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const toHex = (c: number[]) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`.toUpperCase()
/** Colore intermedio (t = 0 → a, t = 1 → b): i motivi usano solo colori pieni, niente trasparenze. */
export const mix = (a: string, b: string, t: number) => {
  const x = rgbOf(a), y = rgbOf(b)
  return toHex(x.map((v, i) => v + (y[i] - v) * t))
}
const lum = (hex: string) => { const [r, g, b] = rgbOf(hex); return (0.299 * r + 0.587 * g + 0.114 * b) / 255 }

/** Tavolozza iniziale dai colori del capo: fondo, contrasto, dettaglio oro. */
export function defaultPalette(base: string, secondary: string | null): [string, string, string] {
  const contrast = secondary && secondary.toUpperCase() !== base.toUpperCase() ? secondary : lum(base) < 0.45 ? '#9A9AA2' : '#1C1C22'
  return [base.toUpperCase(), contrast.toUpperCase(), '#C9A24E']
}

// Casualità deterministica ------------------------------------------------------------------------

function hash(...n: number[]): number {
  let h = 2166136261
  for (const v of n) {
    h ^= Math.floor(v) + 0x9e3779b9
    h = Math.imul(h ^ (h >>> 16), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    h ^= h >>> 16
  }
  return h >>> 0
}
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Forme ------------------------------------------------------------------------------------------

const rect = (x0: number, y0: number, x1: number, y1: number): Vec[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
const circle = (cx: number, cy: number, r: number, n = 12): Vec[] =>
  Array.from({ length: n }, (_, i) => [cx + r * Math.cos((i / n) * Math.PI * 2), cy + r * Math.sin((i / n) * Math.PI * 2)] as Vec)

/** Polilinea con spessore costante (normali medie ai vertici). */
function thick(pts: Vec[], w: number): Vec[] {
  const h = w / 2
  const left: Vec[] = [], right: Vec[] = []
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1
    const nx = -dy / l, ny = dx / l
    left.push([pts[i][0] + nx * h, pts[i][1] + ny * h])
    right.push([pts[i][0] - nx * h, pts[i][1] - ny * h])
  }
  return [...left, ...right.reverse()]
}

/** Sistema ruotato: u lungo la direzione `deg`, v perpendicolare. */
function rotated(deg: number) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a)
  return {
    at: (u: number, v: number): Vec => [u * c - v * s, u * s + v * c],
    /** Estensione in (u, v) del riquadro. */
    span: (r: Region) => {
      const corners: Vec[] = [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]]
      const us = corners.map(([x, y]) => x * c + y * s), vs = corners.map(([x, y]) => -x * s + y * c)
      return { u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) }
    },
  }
}

const range = (a: number, b: number, step: number) => {
  const out: number[] = []
  for (let k = Math.floor(a / step) - 1; k <= Math.ceil(b / step) + 1; k++) out.push(k)
  return out
}

// Motivi --------------------------------------------------------------------------------------

interface Ctx { r: Region; s: number; c: [string, string, string]; seed: number }
type Gen = (x: Ctx) => PatternLayer[]

const GENERATORS: Record<PatternId, Gen> = {
  pinstripe: ({ r, s, c }) => {
    const P = 64 * s
    const main: Vec[][] = [], fine: Vec[][] = []
    for (const k of range(r.x0, r.x1, P)) {
      const x = k * P
      main.push(rect(x - 7 * s, r.y0, x + 7 * s, r.y1))
      fine.push(rect(x + P / 2 - 2 * s, r.y0, x + P / 2 + 2 * s, r.y1))
    }
    return [{ color: c[1], polys: main }, { color: c[2], polys: fine }]
  },

  bands: ({ r, s, c }) => {
    const P = 200 * s, half = P / 4, line = 5 * s
    const band: Vec[][] = [], pin: Vec[][] = []
    for (const k of range(r.x0, r.x1, P)) {
      const x = k * P
      band.push(rect(x - half, r.y0, x + half, r.y1))
      for (const e of [x - half - 9 * s, x + half + 9 * s]) pin.push(rect(e - line / 2, r.y0, e + line / 2, r.y1))
    }
    return [{ color: c[1], polys: band }, { color: c[2], polys: pin }]
  },

  hoops: ({ r, s, c }) => {
    const P = 130 * s
    const band: Vec[][] = [], pin: Vec[][] = []
    for (const k of range(r.y0, r.y1, P)) {
      const y = k * P - 40 * s
      band.push(rect(r.x0, y - 32 * s, r.x1, y + 32 * s))
      pin.push(rect(r.x0, y + P / 2 - 2.5 * s, r.x1, y + P / 2 + 2.5 * s))
    }
    return [{ color: c[1], polys: band }, { color: c[2], polys: pin }]
  },

  slashes: ({ r, s, c, seed }) => {
    const R = rotated(35)
    const { u0, u1, v0, v1 } = R.span(r)
    const V = 55 * s, U = 260 * s
    const main: Vec[][] = [], detail: Vec[][] = []
    for (const j of range(v0, v1, V)) {
      for (const i of range(u0, u1, U)) {
        const rnd = rng(hash(i, j, seed, 11))
        if (rnd() > 0.55) continue
        const u = i * U + rnd() * U * 0.5
        const v = j * V + (rnd() - 0.5) * V * 0.3
        const L = (90 + rnd() * 240) * s, w = (6 + rnd() * 20) * s
        const poly = [R.at(u - w * 0.8, v), R.at(u, v - w / 2), R.at(u + L, v - w * 0.06), R.at(u + L, v + w * 0.06), R.at(u, v + w / 2)]
        ;(rnd() < 0.78 ? main : detail).push(poly)
      }
    }
    return [{ color: c[1], polys: main }, { color: c[2], polys: detail }]
  },

  halftone: ({ r, s, c }) => {
    const g = 16 * s, row = g * 0.866
    const dots: Vec[][] = []
    for (const j of range(r.y0, r.y1, row)) {
      const y = j * row
      // pieno sopra il petto, poi sfuma fino a sparire circa 50 cm sotto il collo
      const t = Math.min(1, Math.max(0, (-y - 40 * s) / (480 * s)))
      const rad = 0.46 * g * (1 - t) ** 1.4
      if (rad < 0.6) continue
      for (const i of range(r.x0, r.x1, g)) dots.push(circle(i * g + (j % 2 ? g / 2 : 0), y, rad, 12))
    }
    return [{ color: c[1], polys: dots }]
  },

  brush: ({ r, s, c, seed }) => {
    const R = rotated(-20)
    const { u0, u1, v0, v1 } = R.span(r)
    const U = 150 * s, V = 13 * s, centre = -230 * s, spread = 210 * s
    const main: Vec[][] = [], detail: Vec[][] = []
    for (const j of range(v0, v1, V)) {
      const v = j * V
      const density = 0.92 * Math.exp(-(((v - centre) / spread) ** 2) * 1.6) + 0.04
      for (const i of range(u0, u1, U)) {
        const rnd = rng(hash(i, j, seed, 23))
        if (rnd() > density) continue
        const u = i * U + rnd() * U
        const L = (70 + rnd() * 420) * s, w = (1.5 + rnd() ** 2 * 15) * s
        const steps = 10, top: Vec[] = [], bottom: Vec[] = []
        for (let k = 0; k <= steps; k++) {
          const t = k / steps
          const taper = Math.min(1, t * 4, (1 - t) * 2.5) // attacco netto, coda sfilacciata
          const half = (w / 2) * Math.max(0.12, taper)
          top.push(R.at(u + t * L, v + half + (rnd() - 0.5) * w * 0.35))
          bottom.push(R.at(u + t * L, v - half + (rnd() - 0.5) * w * 0.35))
        }
        ;(rnd() < 0.86 ? main : detail).push([...top, ...bottom.reverse()])
      }
    }
    return [{ color: c[1], polys: main }, { color: c[2], polys: detail }]
  },

  shards: ({ r, s, c, seed }) => {
    const G = 130 * s
    const pt = (i: number, j: number): Vec => {
      const rnd = rng(hash(i, j, seed, 37))
      return [i * G + (rnd() - 0.5) * 0.72 * G, j * G + (rnd() - 0.5) * 0.72 * G]
    }
    const shades = new Map<string, Vec[][]>()
    const cracks: Vec[][] = []
    const add = (color: string, p: Vec[]) => { const l = shades.get(color); if (l) l.push(p); else shades.set(color, [p]) }
    const tone = (v: number) => mix(c[0], c[1], Math.round((0.04 + v * 0.42) * 8) / 8) // 8 toni: meno livelli nel PDF
    for (const i of range(r.x0, r.x1, G)) {
      for (const j of range(r.y0, r.y1, G)) {
        const rnd = rng(hash(i, j, seed, 41))
        const a = pt(i, j), b = pt(i + 1, j), cc = pt(i + 1, j + 1), d = pt(i, j + 1)
        const tris: Vec[][] = rnd() < 0.5 ? [[a, b, cc], [a, cc, d]] : [[a, b, d], [b, cc, d]]
        for (const t of tris) add(tone(rnd()), t)
        if (rnd() < 0.3) cracks.push(thick(rnd() < 0.5 ? [a, cc] : [b, d], 2.2 * s))
      }
    }
    return [...[...shades.entries()].map(([color, polys]) => ({ color, polys })), { color: c[2], polys: cracks }]
  },

  waves: ({ r, s, c }) => {
    const S = 46 * s, A = 16 * s, L = 300 * s, step = 10 * s
    const main: Vec[][] = [], detail: Vec[][] = []
    for (const j of range(r.y0 - A, r.y1 + A, S)) {
      const pts: Vec[] = []
      for (let x = r.x0 - step; x <= r.x1 + step; x += step) pts.push([x, j * S + A * Math.sin((2 * Math.PI * x) / L + j * 0.9)])
      if (j % 3 === 0) detail.push(thick(pts, 5 * s))
      else main.push(thick(pts, 11 * s))
    }
    return [{ color: c[1], polys: main }, { color: c[2], polys: detail }]
  },

  chevron: ({ r, s, c }) => {
    const S = 110 * s, A = 45 * s, P = 110 * s
    const main: Vec[][] = [], detail: Vec[][] = []
    const zig = (y: number) => {
      const pts: Vec[] = []
      for (const k of range(r.x0, r.x1, P / 2)) pts.push([(k * P) / 2, y + (k % 2 ? A / 2 : -A / 2)])
      return pts
    }
    for (const j of range(r.y0 - A, r.y1 + A, S)) {
      main.push(thick(zig(j * S), 26 * s))
      detail.push(thick(zig(j * S + S / 2), 5 * s))
    }
    return [{ color: c[1], polys: main }, { color: c[2], polys: detail }]
  },

  camo: ({ r, s, c, seed }) => {
    const G = 150 * s
    const tones = [mix(c[0], c[1], 0.5), c[1], c[2]]
    const layers = tones.map((color) => ({ color, polys: [] as Vec[][] }))
    for (const i of range(r.x0, r.x1, G)) {
      for (const j of range(r.y0, r.y1, G)) {
        for (let b = 0; b < 3; b++) {
          const rnd = rng(hash(i, j, b, seed, 53))
          const cx = (i + rnd()) * G, cy = (j + rnd()) * G, rad = (40 + rnd() * 60) * s
          const n = 14, phase = rnd() * 6
          const blob: Vec[] = Array.from({ length: n }, (_, k) => {
            const a = (k / n) * Math.PI * 2
            const rr = rad * (0.72 + 0.28 * Math.sin(a * 2 + phase) + 0.22 * (rnd() - 0.5))
            return [cx + rr * Math.cos(a) * 1.35, cy + rr * Math.sin(a) * 0.85] as Vec
          })
          layers[b].polys.push(blob)
        }
      }
    }
    return layers
  },

  diamonds: ({ r, s, c }) => {
    const D = 90 * s, h = D / 2
    const shade: Vec[][] = []
    for (const j of range(r.y0, r.y1, h)) {
      for (const i of range(r.x0, r.x1, D)) {
        if ((i + j) % 2 === 0) continue
        const cx = i * D + (j % 2 ? h : 0), cy = j * h
        shade.push([[cx, cy - h], [cx + h, cy], [cx, cy + h], [cx - h, cy]])
      }
    }
    return [{ color: mix(c[0], c[1], 0.35), polys: shade }]
  },

  speedlines: ({ r, s, c, seed }) => {
    const S = 18 * s
    const lines: Vec[][] = []
    for (const j of range(r.y0, r.y1, S)) {
      const y = j * S
      // sottili in alto, più spesse verso l'orlo
      const w = Math.min(1, Math.max(0, (-y - 120 * s) / (560 * s))) * 13 * s
      if (w < 0.8) continue
      const rnd = rng(hash(j, seed, 61))
      let x = r.x0 - rnd() * 300 * s
      while (x < r.x1) {
        const len = (120 + rnd() * 320) * s
        lines.push(rect(x, y - w / 2, x + len, y + w / 2))
        x += len + (18 + rnd() * 50) * s
      }
    }
    return [{ color: c[1], polys: lines }]
  },
}

const normalize = (p: Vec[]) => (signedArea(p) < 0 ? [...p].reverse() : p)

/** Livelli del motivo sul riquadro (coordinate del motivo), fondo compreso. */
export function patternLayers(spec: PatternSpec, region: Region): PatternLayer[] {
  const s = Math.max(0.4, Math.min(2.5, Number(spec.scale) || 1))
  const gen = GENERATORS[spec.id] ?? GENERATORS.pinstripe
  const layers = gen({ r: region, s, c: spec.colors, seed: spec.seed | 0 })
  return [{ color: spec.colors[0], polys: [rect(region.x0, region.y0, region.x1, region.y1)] }, ...layers]
    .filter((l) => l.polys.length)
    // stesso verso per tutti i poligoni: con la regola nonzero le sovrapposizioni restano piene
    .map((l) => ({ color: l.color.toUpperCase(), polys: l.polys.map(normalize) }))
}

const cache = new Map<string, PatternLayer[]>()

/**
 * Livelli del motivo per un pezzo, nelle coordinate del pezzo (mm, y verso l'alto): il motivo ha
 * origine nel riferimento `origin` e copre il riquadro del contorno più un margine (abbondanza).
 */
export function piecePattern(spec: PatternSpec, outline: Vec[], origin: Vec, marginMm = 40): PatternLayer[] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const [x, y] of outline) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y) }
  const region = { x0: x0 - origin[0] - marginMm, y0: y0 - origin[1] - marginMm, x1: x1 - origin[0] + marginMm, y1: y1 - origin[1] + marginMm }
  const key = `${spec.id}|${spec.colors.join(',')}|${spec.scale}|${spec.seed}|${[region.x0, region.y0, region.x1, region.y1, origin[0], origin[1]].map((v) => Math.round(v)).join(',')}`
  const hit = cache.get(key)
  if (hit) return hit
  const layers = patternLayers(spec, region).map((l) => ({ color: l.color, polys: l.polys.map((p) => p.map(([x, y]) => [x + origin[0], y + origin[1]] as Vec)) }))
  if (cache.size > 40) cache.delete(cache.keys().next().value!)
  cache.set(key, layers)
  return layers
}

/** Disegna i livelli su un canvas; `map` converte mm (y verso l'alto) in pixel. */
export function drawPatternCanvas(ctx: CanvasRenderingContext2D, layers: PatternLayer[], map: (v: Vec) => [number, number]) {
  for (const l of layers) {
    ctx.beginPath()
    for (const p of l.polys) {
      p.forEach((v, i) => { const [x, y] = map(v); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y) })
      ctx.closePath()
    }
    ctx.fillStyle = l.color
    ctx.fill('nonzero')
  }
}

const f1 = (v: number) => String(Math.round(v * 10) / 10)

/** SVG del motivo sul riquadro (coordinate del motivo), in millimetri reali. */
export function patternSvg(spec: PatternSpec, region: Region, title?: string): string {
  const w = region.x1 - region.x0, h = region.y1 - region.y0
  const paths = patternLayers(spec, region).map((l) => {
    const d = l.polys.map((p) => `M${p.map(([x, y]) => `${f1(x)} ${f1(-y)}`).join('L')}Z`).join('')
    return `<path fill="${l.color}" d="${d}"/>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f1(w)}mm" height="${f1(h)}mm" viewBox="${f1(region.x0)} ${f1(-region.y1)} ${f1(w)} ${f1(h)}">${title ? `<title>${title.replace(/[<&>]/g, '')}</title>` : ''}${paths.join('')}</svg>`
}

/** Riquadro di riferimento per archivio e miniature: busto di una maglia taglia M attorno al collo. */
export const REFERENCE_REGION: Region = { x0: -300, y0: -760, x1: 300, y1: 40 }
export const THUMB_REGION: Region = { x0: -190, y0: -470, x1: 190, y1: 20 }
