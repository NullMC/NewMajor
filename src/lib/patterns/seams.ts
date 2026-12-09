// Grafiche all-over che si incontrano sulle cuciture.
//
// I modelli pronti sono disegnati in mm reali attorno a un riferimento del pezzo. Usando il centro
// collo di ogni pezzo, davanti e dietro avrebbero righe sfasate sul fianco: il collo davanti è più
// basso di quello dietro (scollo a V, girocollo), quindi la stessa quota del motivo cade più in
// basso sul davanti. Qui il riferimento dei pezzi del busto e delle maniche viene allineato
// all'ascella, il punto in cui giromanica, fianco e cucitura della manica si incontrano: una volta
// cuciti, davanti, dietro e maniche hanno il motivo alla stessa quota lungo i fianchi e sotto il
// braccio. Il dietro resta il riferimento (motivo invariato attorno al suo centro collo).

import { bounds, type PieceAnchor, type PieceKind, type Vec } from './geometry'
import { anchorOf } from './placement'

const isBody = (k: string) => k === 'front' || k === 'back'
const isSleeve = (k: string) => k === 'sleeve_left' || k === 'sleeve_right'

/** Il pezzo ha un'ascella (busto o manica)? */
export const hasUnderarm = (kind: string) => isBody(kind) || isSleeve(kind)

/**
 * Fianco (o cucitura della manica) di ciascun lato del pezzo: dall'angolo dell'orlo, in basso e
 * all'esterno anche con l'orlo curvo, si risale il contorno finché va verso l'alto; dove piega
 * verso l'interno di più di una ventina di gradi comincia il giromanica (o la testa della manica): lì c'è
 * l'ascella. Funziona anche con il fianco sagomato in vita e con la spalla più larga dell'ascella.
 */
function seamSides(outline: Vec[], kind: string): { side: -1 | 1; hem: Vec; underarm: Vec }[] {
  if (!hasUnderarm(kind) || outline.length < 3) return []
  const b = bounds(outline)
  if (b.width <= 0 || b.height <= 0) return []
  const cx = b.minX + b.width / 2
  const n = outline.length
  const sides: { side: -1 | 1; hem: Vec; underarm: Vec }[] = []
  for (const side of [-1, 1] as const) {
    let hi = -1
    const score = (p: Vec) => p[1] - 0.5 * Math.abs(p[0] - cx)
    outline.forEach((p, i) => {
      if ((p[0] - cx) * side > 0 && p[1] <= b.minY + b.height * 0.5 && (hi < 0 || score(p) < score(outline[hi]))) hi = i
    })
    if (hi < 0) continue
    // verso di percorrenza: quello in cui il contorno sale dall'angolo
    const rise = (dir: number) => {
      for (let k = 1; k < n; k++) { const q = outline[(hi + dir * k + n * 2) % n]; if (Math.hypot(q[0] - outline[hi][0], q[1] - outline[hi][1]) > 1) return q[1] - outline[hi][1] }
      return 0
    }
    const dir = rise(1) >= rise(-1) ? 1 : -1
    let cur = outline[hi]
    for (let k = 1; k < n; k++) {
      const q = outline[(hi + dir * k + n * 2) % n]
      const dy = q[1] - cur[1], inward = (cur[0] - q[0]) * side
      if (Math.hypot(dy, inward) < 0.5) continue
      // oltre ~20° verso l'interno: il fianco sagomato in vita resta sotto, il giromanica piega di più
      if (dy <= 0 || inward > dy * 0.35) break
      cur = q
    }
    if (cur[1] - outline[hi][1] > b.height * 0.1) sides.push({ side, hem: outline[hi], underarm: cur })
  }
  return sides
}

/** Ascelle del pezzo (mm): a sinistra e a destra del centro del riquadro, guardando il pezzo dall'esterno. */
export function underarmPoints(outline: Vec[], kind: string): { left?: Vec; right?: Vec } {
  const s = seamSides(outline, kind)
  return { left: s.find((x) => x.side < 0)?.underarm, right: s.find((x) => x.side > 0)?.underarm }
}

const meanY = (pts: Vec[]) => (pts.length ? pts.reduce((a, p) => a + p[1], 0) / pts.length : null)

/** Quota dell'ascella (mm, y verso l'alto), media dei due lati; null se il pezzo non ne ha. */
export const underarmY = (outline: Vec[], kind: string) => meanY(seamSides(outline, kind).map((s) => s.underarm))

/** Quota dell'orlo sulla cucitura (mm), dove finisce il fianco o la cucitura della manica. */
export const hemCornerY = (outline: Vec[], kind: string) => meanY(seamSides(outline, kind).map((s) => s.hem))

type SeamPiece = { piece: PieceKind | string; outline: Vec[]; anchor: PieceAnchor }

/**
 * Riferimento dei modelli all-over pronti per un pezzo, tra i pezzi dello stesso capo e taglia:
 * busto e maniche alla stessa distanza dall'ascella del dietro (vedi in testa al file), gli altri
 * pezzi sul loro riferimento. Senza dietro fa da riferimento il davanti.
 */
export function seamOrigin(piece: SeamPiece, pieces: SeamPiece[]): Vec {
  const base = anchorOf(piece)
  if (!hasUnderarm(piece.piece)) return base
  const ref = pieces.find((p) => p.piece === 'back') ?? pieces.find((p) => p.piece === 'front')
  if (!ref) return base
  const refU = underarmY(ref.outline, ref.piece)
  const u = underarmY(piece.outline, piece.piece)
  if (refU == null || u == null) return base
  return [base[0], u + (anchorOf(ref)[1] - refU)]
}

/**
 * Corrispondenza verticale tra due pezzi (es. modello 3D → cartamodello), con le quote v da 0 in
 * alto a 1 in basso: sommità e fondo restano tali, ascella `from[0]` → `to[0]` e orlo sulla cucitura
 * `from[1]` → `to[1]`. Lungo la cucitura (tra ascella e orlo) la corrispondenza è lineare, così due
 * pezzi cuciti insieme hanno il motivo alla stessa quota in ogni punto del fianco; sopra e sotto
 * un'interpolazione cubica monotona con la stessa pendenza all'attacco: niente spigoli sulle linee
 * oblique, righe orizzontali che restano orizzontali.
 */
export function seamRemap(from: [number, number], to: [number, number]): (v: number) => number {
  const ok = 1e-3 < from[0] && from[0] < from[1] && from[1] <= 1 && 1e-3 < to[0] && to[0] < to[1] && to[1] <= 1
  if (!ok) return (v) => v
  // nodi: sommità, ascella, orlo sulla cucitura e (se l'orlo scende al centro) fondo del pezzo
  const xs = [0, from[0], from[1]], ys = [0, to[0], to[1]]
  if (from[1] < 1 - 1e-3 && to[1] < 1 - 1e-3) { xs.push(1); ys.push(1) }
  const n = xs.length
  const d = xs.slice(1).map((x, i) => (ys[i + 1] - ys[i]) / (x - xs[i]))
  const seam = d[1]
  // pendenze ai nodi: lungo la cucitura quella della cucitura, agli estremi quella del tratto
  const m = xs.map((_, i) => (i === 1 || i === 2 ? seam : i === 0 ? d[0] : d[n - 2]))
  // monotonia (Fritsch–Carlson: a² + b² ≤ 9) nei tratti fuori dalla cucitura; se la pendenza della
  // cucitura è troppo diversa da quella del tratto, il tratto diventa lineare
  for (const i of [0, 2]) {
    if (i >= n - 1) continue
    const a = m[i] / d[i], b = m[i + 1] / d[i]
    if (!(a >= 0 && b >= 0 && a * a + b * b <= 9)) { m[i] = d[i]; m[i + 1] = d[i] }
  }
  return (v: number) => {
    const x = Math.min(1, Math.max(0, v))
    let i = 0
    while (i < n - 2 && x > xs[i + 1]) i++
    if (i === 1) return ys[1] + (x - xs[1]) * seam
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h
    const t2 = t * t, t3 = t2 * t
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1]
  }
}
