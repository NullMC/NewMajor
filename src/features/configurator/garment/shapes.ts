// Sagome dei capi (vista frontale), in unità arbitrarie con y verso l'alto.
// La stessa sagoma genera la mesh 3D, la maschera della texture e le anteprime 2D,
// così le aree di personalizzazione (in % del riquadro) coincidono ovunque.

import type { ModelShape } from '@/types/db'
import { MODEL_OUTLINES, type ModelOutline } from './outlines'

export type Pt = [number, number]

class PathBuilder {
  pts: Pt[] = []
  private cur: Pt = [0, 0]
  move(x: number, y: number) { this.cur = [x, y]; this.pts.push([x, y]); return this }
  line(x: number, y: number) { this.cur = [x, y]; this.pts.push([x, y]); return this }
  quad(cx: number, cy: number, x: number, y: number, steps = 14) {
    const [x0, y0] = this.cur
    for (let i = 1; i <= steps; i++) {
      const t = i / steps
      const a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t
      this.pts.push([a * x0 + b * cx + c * x, a * y0 + b * cy + c * y])
    }
    this.cur = [x, y]
    return this
  }
}

/** Costruisce una sagoma simmetrica a partire dal lato destro (da orlo a centro collo). */
function mirrorRight(right: Pt[]): Pt[] {
  const left = right.slice(0, -1).reverse().map(([x, y]) => [-x, y] as Pt)
  const pts = [...right, ...left.slice(0)]
  // chiude togliendo il duplicato al centro
  return pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1])
}

export interface GarmentShape {
  front: Pt[]
  back: Pt[]
  bounds: { minX: number; maxX: number; minY: number; maxY: number }
  /** Linee da evidenziare con il colore secondario (collo, orli manica). */
  trims: { front: Pt[][]; back: Pt[][] }
  /** Spessore relativo del "cuscino" 3D. */
  bulge: number
  /** Quote dell'orlo del busto e del centro collo davanti/dietro sull'asse centrale (sagome dai modelli 3D). */
  hemY?: number
  neckY?: number
  backNeckY?: number
  /** Capo inferiore (pantaloncino, pantalone): la scala dei pezzi si misura in vita. */
  bottom?: boolean
}

/** Sagome generate dai modelli 3D reali (vedi outlines.ts). */
const GENERATED: Partial<Record<ModelShape, ModelOutline>> = MODEL_OUTLINES
const BOTTOMS: ModelShape[] = ['shorts', 'short_shorts', 'track_pants', 'leggings', 'skirt']

/** Capo inferiore (si indossa in vita): righe lungo il fianco, scala misurata in vita. */
export function isBottomShape(kind: ModelShape): boolean {
  return BOTTOMS.includes(kind)
}

/** Capo superiore senza maniche (canotta): fasce solo sulle spalle, niente righe sul fondo della manica. */
export function isSleevelessShape(kind: ModelShape): boolean {
  return kind === 'tank'
}

function tshirt(longSleeve: boolean, neckDepth: number): { outline: Pt[]; trims: Pt[][] } {
  const b = new PathBuilder().move(27.5, -10).quad(30.5, 22, 29, 50)
  let cuff: Pt[]
  if (longSleeve) {
    b.line(50, 6).line(60, 11)
    cuff = [[50, 6], [60, 11]]
    b.quad(46, 52, 19, 74)
  } else {
    b.line(46, 43).line(52, 55)
    cuff = [[46, 43], [52, 55]]
    b.quad(34, 66, 19, 74)
  }
  b.line(9.5, 76.5).quad(8, 76.5 - neckDepth, 0, 76.5 - neckDepth)
  const right = b.pts
  const neckStart = right.findIndex(([x, y]) => x === 9.5 && y === 76.5)
  const neckRight = right.slice(neckStart)
  const neck = [...neckRight, ...neckRight.slice(0, -1).reverse().map(([x, y]) => [-x, y] as Pt)]
  return {
    outline: mirrorRight(right),
    trims: [neck, cuff, cuff.map(([x, y]) => [-x, y] as Pt)],
  }
}

function tank(neckDepth: number): { outline: Pt[]; trims: Pt[][] } {
  const b = new PathBuilder().move(26, 0).quad(29, 26, 27, 50).quad(15, 54, 14, 76).line(8, 76).quad(7, 76 - neckDepth, 0, 76 - neckDepth)
  const right = b.pts
  const armStart = right.findIndex(([x, y]) => x === 27 && y === 50)
  const arm = right.slice(armStart, right.findIndex(([x, y]) => x === 14 && y === 76) + 1)
  const neckStart = right.findIndex(([x, y]) => x === 8 && y === 76)
  const neckRight = right.slice(neckStart)
  const neck = [...neckRight, ...neckRight.slice(0, -1).reverse().map(([x, y]) => [-x, y] as Pt)]
  return { outline: mirrorRight(right), trims: [neck, arm, arm.map(([x, y]) => [-x, y] as Pt)] }
}

/**
 * Maglia con manichine (divisa volley femminile): davanti con scollo a V e dietro con scollo rotondo sono
 * i contorni delle dime della taglia M in scala (86,5 / 706 unità per mm, come le altre sagome
 * disegnate), semplificati a 0,5 mm, così la corrispondenza tra pezzi e sagoma resta esatta anche
 * sull'orlo curvo; le manichine sono disegnate in posa come nel modello 3D.
 */
const CAP_SLEEVE: Record<'front' | 'back', { outline: Pt[]; trims: Pt[][] }> = {
  front: {
    outline: [[34.8, 57.3], [33.8, 61], [32.5, 64.4], [31.1, 67.4], [29.5, 70], [27.7, 72.3], [25.7, 74.2], [23.6, 75.7], [21.2, 76.9], [11, 78.6], [10.2, 75.8], [9, 73.1], [7.7, 70.5], [6.2, 68.2], [4.6, 66.2], [3, 64.7], [1.4, 63.6], [0, 63], [-1.4, 63.6], [-3, 64.7], [-4.6, 66.2], [-6.2, 68.2], [-7.7, 70.5], [-9.1, 73.1], [-10.2, 75.8], [-11, 78.6], [-21.2, 76.9], [-23.6, 75.7], [-25.7, 74.2], [-27.7, 72.3], [-29.5, 70], [-31.1, 67.4], [-32.5, 64.4], [-33.8, 61], [-34.8, 57.3], [-27.3, 47.8], [-26.2, 42.4], [-25.5, 37], [-25, 31.3], [-24.9, 25.4], [-25.1, 19.1], [-25.6, 12.3], [-26.3, 5], [-27.3, -2.9], [-24.2, -4.6], [-21, -6.1], [-17.8, -7.4], [-15.6, -8.1], [-12.2, -9], [-8.6, -9.6], [-6.2, -9.9], [-2.5, -10], [3.8, -10], [6.3, -9.8], [9.8, -9.4], [13.3, -8.7], [16.7, -7.8], [20, -6.6], [23.2, -5.2], [27.3, -2.9], [26.3, 5], [25.6, 12.3], [25.1, 19.1], [24.9, 25.4], [25, 31.3], [25.5, 37], [26.2, 42.4], [27.3, 47.8]] as Pt[],
    trims: [[[-11, 78.6], [-10.2, 75.8], [-9.1, 73.1], [-7.7, 70.5], [-6.2, 68.2], [-4.6, 66.2], [-3, 64.7], [-1.4, 63.6], [0, 63], [1.4, 63.6], [3, 64.7], [4.6, 66.2], [6.2, 68.2], [7.7, 70.5], [9, 73.1], [10.2, 75.8], [11, 78.6]], [[-27.3, 47.8], [-34.8, 57.3]], [[27.3, 47.8], [34.8, 57.3]]] as Pt[][],
  },
  back: {
    outline: [[34.9, 57.4], [33.9, 61.1], [32.6, 64.5], [31.2, 67.5], [29.6, 70.2], [27.8, 72.5], [25.8, 74.4], [23.7, 75.9], [21.3, 77.1], [11, 78.8], [10.3, 77.8], [9.4, 77.1], [8.3, 76.6], [6.7, 76.2], [4.5, 76], [0, 76.1], [-3.6, 76], [-6.4, 76.2], [-8.7, 76.7], [-9.4, 77.1], [-10.1, 77.6], [-11, 78.8], [-21.3, 77.1], [-23.7, 75.9], [-25.8, 74.4], [-27.8, 72.5], [-29.6, 70.2], [-31.2, 67.5], [-32.6, 64.5], [-33.9, 61.1], [-34.9, 57.4], [-27.4, 47.9], [-26.3, 42.6], [-25.5, 37.1], [-25.1, 31.5], [-25, 25.5], [-25.2, 19.2], [-25.6, 12.5], [-26.4, 5.2], [-27.4, -2.8], [-25.4, -4], [-22.3, -5.7], [-19, -7], [-15.6, -8.1], [-12.1, -9], [-8.5, -9.5], [-4.9, -9.9], [-1.2, -10], [3.6, -9.9], [7.3, -9.7], [10.9, -9.2], [14.4, -8.4], [17.9, -7.4], [21.2, -6.2], [24.4, -4.6], [27.4, -2.8], [26.4, 5.2], [25.6, 12.5], [25.2, 19.2], [25, 25.5], [25.1, 31.5], [25.5, 37.1], [26.3, 42.6], [27.4, 47.9]] as Pt[],
    trims: [[[-11, 78.8], [-10.1, 77.6], [-9.4, 77.1], [-8.7, 76.7], [-6.4, 76.2], [-3.6, 76], [0, 76.1], [4.5, 76], [6.7, 76.2], [8.3, 76.6], [9.4, 77.1], [10.3, 77.8], [11, 78.8]], [[-27.4, 47.9], [-34.9, 57.4]], [[27.4, 47.9], [34.9, 57.4]]] as Pt[][],
  },
}

const cache = new Map<ModelShape, GarmentShape>()

export function getShape(kind: ModelShape): GarmentShape {
  const hit = cache.get(kind)
  if (hit) return hit
  let front: { outline: Pt[]; trims: Pt[][] }
  let back: { outline: Pt[]; trims: Pt[][] }
  let bulge = 0.1
  const gen = GENERATED[kind]
  if (gen) {
    // il retro, visto da dietro, è il contorno frontale specchiato
    front = { outline: gen.outline, trims: [] }
    back = { outline: gen.outline.map(([x, y]) => [-x, y] as Pt).reverse(), trims: [] }
    if (BOTTOMS.includes(kind)) bulge = 0.08
  } else if (kind === 'tank') {
    front = tank(14); back = tank(6)
  } else if (kind === 'cap_sleeve') {
    front = CAP_SLEEVE.front; back = CAP_SLEEVE.back
  } else {
    front = tshirt(false, 8); back = tshirt(false, 2.5)
  }
  const all = [...front.outline, ...back.outline]
  const bounds = {
    minX: Math.min(...all.map((p) => p[0])),
    maxX: Math.max(...all.map((p) => p[0])),
    minY: Math.min(...all.map((p) => p[1])),
    maxY: Math.max(...all.map((p) => p[1])),
  }
  const shape: GarmentShape = {
    front: front.outline, back: back.outline, bounds, bulge,
    trims: { front: front.trims, back: back.trims },
    hemY: gen?.hemY, neckY: gen?.neckY, backNeckY: gen?.backNeckY, bottom: BOTTOMS.includes(kind),
  }
  cache.set(kind, shape)
  return shape
}

/** Converte un punto della sagoma in coordinate canvas (y verso il basso). */
export function toCanvas(p: Pt, b: GarmentShape['bounds'], w: number, h: number): Pt {
  return [((p[0] - b.minX) / (b.maxX - b.minX)) * w, ((b.maxY - p[1]) / (b.maxY - b.minY)) * h]
}

export function pointInPolygon(x: number, y: number, poly: Pt[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

export function distanceToPolygon(x: number, y: number, poly: Pt[]): number {
  let min = Infinity
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [x1, y1] = poly[j]
    const [x2, y2] = poly[i]
    const dx = x2 - x1, dy = y2 - y1
    const len = dx * dx + dy * dy
    const t = len ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len)) : 0
    const px = x1 + t * dx - x, py = y1 + t * dy - y
    const d = px * px + py * py
    if (d < min) min = d
  }
  return Math.sqrt(min)
}

export const SHAPE_LABEL: Record<ModelShape, string> = {
  tshirt: 'Maglia manica corta',
  longsleeve: 'Maglia manica lunga',
  tank: 'Canotta',
  cap_sleeve: 'Maglia con manichine',
  shorts: 'Pantaloncino',
  short_shorts: 'Pantaloncino corto',
  polo: 'Polo',
  hoodie: 'Felpa con cappuccio',
  track_jacket: 'Giacca tuta',
  track_pants: 'Pantalone tuta',
  jacket: 'Giubbotto con cappuccio',
  puffer: 'Piumino con cappuccio',
  backpack: 'Zaino',
  socks: 'Calza',
  leggings: 'Leggings',
  skirt: 'Pantagonna',
}
