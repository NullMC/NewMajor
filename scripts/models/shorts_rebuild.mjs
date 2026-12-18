// Pantaloncino 3D pulito: ricostruisce le due gambe di un pantaloncino (shorts.glb, short_shorts.glb) come
// griglia regolare e simmetrica, misurata sulle sezioni orizzontali del modello di partenza.
//
// Il modello scaricato e semplificato aveva gambe diverse tra loro (orli a quote diverse, larghezze diverse),
// pieghe minute e irregolari (superficie bitorzoluta, ombre a macchie), gambe che si compenetravano
// all'interno coscia e cuciture centrali delle due gambe che non combaciavano. Qui:
//  1. ogni gamba viene tagliata con piani orizzontali; ogni sezione (mezzo bacino sopra il cavallo, aperta
//     sulle cuciture centrali; anello della gamba sotto) viene ricampionata a T + 1 punti: metà dal bordo
//     "davanti" del pezzo al fianco, metà dal fianco al bordo "dietro", come le UV di leg_uv.mjs
//     (t = 0 centro davanti o interno gamba, 0,5 fianco, 1 centro dietro o interno gamba);
//  2. la gamba destra, specchiata, viene mediata con la sinistra: il capo diventa simmetrico e le cuciture
//     centrali delle due gambe coincidono punto per punto;
//  3. la griglia viene smussata (Taubin, senza restringere) lungo il giro e in altezza: spariscono le pieghe
//     minute, resta la forma; sotto il cavallo le gambe restano staccate di qualche millimetro;
//  4. la vita (resa orizzontale) e l'orlo hanno un risvolto sottile verso l'interno: lo spessore della stoffa;
//  5. le UV sono esatte: t dalla colonna della griglia, s = altezza (0 in cima, 1 in fondo) come leg_uv.mjs;
//     il risvolto interno ripete in specchio le righe vicine al bordo.
// Poi: node leg_crotch.mjs (LEG_MODEL_CROTCH in garment/pieces.ts) e node outlines.mjs (sagome).
//
// Uso: node shorts_rebuild.mjs <in.glb> <out.glb>   (in e out possono coincidere)
// Dipendenze: @gltf-transform/core, @gltf-transform/extensions, @gltf-transform/functions, meshoptimizer.
import { Document, NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import { dequantize, quantize, transformMesh } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'

const [input, output] = process.argv.slice(2)
const T = 80 // punti per giro (pari): colonne 0..T
const STEP = 0.015 // passo delle sezioni, in frazioni dell'altezza del modello (alto 1)
const FOLD = 0.004 // raggio del risvolto (metà dello spessore della stoffa)
const WAIST_IN = 0.045 // altezza della fascia interna in vita
const HEM_IN = 0.03 // altezza del risvolto interno all'orlo
const HEM_KEEP = 0.025 // sopra l'orlo le sezioni del modello di partenza sono già nella piega: si prolunga la gamba
const WAIST_TAPER = 0.06 // fascia elastica: si stringe un poco verso il bordo della vita (frazione del giro)
const WAIST_ROUND = 0.75 // e si arrotonda verso un'ellisse (i fianchi del modello sono quasi un rettangolo)
const ITER_T = 40, ITER_S = 14 // passate di smussatura lungo il giro e in altezza
const GAP = [0.004, 0.014] // distanza minima di ogni gamba dal centro, al cavallo e all'orlo

await MeshoptDecoder.ready
await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })
const src = await io.read(input)
await src.transform(dequantize())
for (const n of src.getRoot().listNodes()) { const m = n.getMesh(); if (m) transformMesh(m, n.getWorldMatrix()) }

/** Gamba come vertici saldati e triangoli; la destra specchiata sul lato sinistro (x > 0). */
function readLeg(name, mirror) {
  const node = src.getRoot().listNodes().find((n) => n.getName() === name)
  if (!node) throw new Error(`manca la mesh ${name}`)
  const V = [], F = [], ids = new Map()
  for (const p of node.getMesh().listPrimitives()) {
    const pos = p.getAttribute('POSITION'), idx = p.getIndices()
    const map = []
    for (let i = 0; i < pos.getCount(); i++) {
      const [x, y, z] = pos.getElement(i, [])
      const q = [mirror ? -x : x, y, z]
      const k = q.map((v) => Math.round(v * 1e5)).join(',')
      if (!ids.has(k)) { ids.set(k, V.length); V.push(q) }
      map.push(ids.get(k))
    }
    const n = idx ? idx.getCount() : pos.getCount()
    for (let i = 0; i < n; i += 3) {
      const f = [0, 1, 2].map((k) => map[idx ? idx.getScalar(i + k) : i + k])
      if (f[0] !== f[1] && f[1] !== f[2] && f[0] !== f[2]) F.push(f)
    }
  }
  return { V, F }
}

/** Sezione a quota y: catene di punti [x, z] (aperte o chiuse). */
function slice({ V, F }, y) {
  const pts = new Map(), adj = new Map()
  const key = (i, j) => (i < j ? i * 1e6 + j : j * 1e6 + i)
  const at = (i, j) => {
    const k = key(i, j)
    if (!pts.has(k)) { const a = V[i], b = V[j], f = (y - a[1]) / (b[1] - a[1]); pts.set(k, [a[0] + f * (b[0] - a[0]), a[2] + f * (b[2] - a[2])]) }
    return k
  }
  const link = (a, b) => { if (!adj.has(a)) adj.set(a, []); adj.get(a).push(b) }
  for (const f of F) {
    const hit = []
    for (let e = 0; e < 3; e++) { const i = f[e], j = f[(e + 1) % 3]; if ((V[i][1] < y) !== (V[j][1] < y)) hit.push(at(i, j)) }
    if (hit.length === 2) { link(hit[0], hit[1]); link(hit[1], hit[0]) }
  }
  const seen = new Set(), chains = []
  const walk = (s) => {
    const out = [s]
    seen.add(s)
    let prev = null, cur = s
    for (;;) {
      const nx = (adj.get(cur) ?? []).find((k) => k !== prev && !seen.has(k))
      if (nx == null) break
      out.push(nx); seen.add(nx); prev = cur; cur = nx
    }
    return { pts: out.map((k) => pts.get(k)), closed: out.length > 2 && (adj.get(cur) ?? []).includes(s) }
  }
  for (const [k, nb] of adj) if (nb.length === 1 && !seen.has(k)) chains.push(walk(k))
  for (const k of adj.keys()) if (!seen.has(k)) chains.push(walk(k))
  return chains
}

const len = (pts, closed) => { let l = 0; for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return closed ? l + Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) : l }
const area = (pts) => { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1] } return a / 2 }

/** Punti della catena dove incrocia z = z0, come posizione lungo la catena (arco) e x. */
function crossings(pts, cum, z0) {
  const out = []
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1]
    if ((a[1] < z0) !== (b[1] < z0)) { const f = (z0 - a[1]) / (b[1] - a[1]); out.push({ s: cum[i] + f * (cum[i + 1] - cum[i]), x: a[0] + f * (b[0] - a[0]) }) }
  }
  return out
}

/**
 * Sezione della gamba ricampionata (T + 1 punti [x, z]) o null se la sezione non è completa (sopra la vita
 * più bassa). zStart: per gli anelli, quota z del punto interno da cui parte il giro (t = 0).
 */
function row(leg, y, zStart) {
  const chains = slice(leg, y).map((c) => ({ ...c, l: len(c.pts, c.closed) })).filter((c) => c.l > 0.1)
  if (!chains.length) return null
  const open = chains.filter((c) => !c.closed).sort((a, b) => b.l - a.l)[0]
  const loops = chains.filter((c) => c.closed).sort((a, b) => Math.abs(area(b.pts)) - Math.abs(area(a.pts)))
  let pts, closed
  if (open && (!loops.length || open.l > len(loops[0].pts, true))) {
    const a = open.pts[0], b = open.pts.at(-1)
    if (Math.max(a[0], b[0]) > 0.02) return null // aperta non sulle cuciture centrali: sopra la vita
    // il mezzo bacino gira attorno al centro del suo riquadro (più di mezzo giro); una sezione che passa sulla
    // piega della fascia in vita (ripiegata all'interno) va e torna sulla cucitura dietro: niente giro
    const oz = open.pts.map((p) => p[1]), mz = (Math.min(...oz) + Math.max(...oz)) / 2
    const ox = open.pts.map((p) => p[0]), mx = (Math.min(...ox) + Math.max(...ox)) / 2
    let sweep = 0
    for (let i = 1; i < open.pts.length; i++) {
      const p = open.pts[i - 1], q = open.pts[i]
      let d = Math.atan2(q[1] - mz, q[0] - mx) - Math.atan2(p[1] - mz, p[0] - mx)
      if (d > Math.PI) d -= 2 * Math.PI
      if (d < -Math.PI) d += 2 * Math.PI
      sweep += d
    }
    if (Math.abs(sweep) < 0.6 * Math.PI) return null
    pts = a[1] >= b[1] ? open.pts : [...open.pts].reverse() // dal centro davanti
    closed = false
  } else if (loops.length) {
    pts = area(loops[0].pts) < 0 ? loops[0].pts : [...loops[0].pts].reverse() // interno → davanti → fianco → dietro
    pts = [...pts, pts[0]]
    closed = true
  } else return null
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  const L = cum.at(-1)
  const zs = pts.map((p) => p[1]), cz = (Math.min(...zs) + Math.max(...zs)) / 2
  const xs = pts.map((p) => p[0]), cx = (Math.min(...xs) + Math.max(...xs)) / 2
  let s0 = 0
  if (closed) {
    const c = crossings(pts, cum, zStart ?? cz).filter((q) => q.x < cx).sort((a, b) => a.x - b.x)[0]
    if (!c) return null
    s0 = c.s
  }
  const side = crossings(pts, cum, cz).filter((q) => q.x > cx).sort((a, b) => b.x - a.x)[0]
  if (!side) return null
  const dSide = ((side.s - s0) % L + L) % L
  const at = (d) => {
    let s = closed ? (s0 + d) % L : Math.min(L, d)
    let i = 1
    while (i < cum.length - 1 && cum[i] < s) i++
    const f = (s - cum[i - 1]) / Math.max(1e-12, cum[i] - cum[i - 1])
    return [pts[i - 1][0] + f * (pts[i][0] - pts[i - 1][0]), pts[i - 1][1] + f * (pts[i][1] - pts[i - 1][1])]
  }
  const out = []
  for (let i = 0; i <= T; i++) out.push(at(i <= T / 2 ? (i / (T / 2)) * dSide : dSide + ((i - T / 2) / (T / 2)) * (L - dSide)))
  if (closed) out[T] = out[0].slice()
  return { pts: out, closed, cz, ends: closed ? null : (pts[0][1] + pts.at(-1)[1]) / 2 }
}

// quote delle sezioni misurate: dalla sezione completa più alta (sotto la piega della fascia in vita) fino a
// poco sopra l'orlo
let yTop = -Infinity, yBot = Infinity
const legs = [readLeg('leg_left', false), readLeg('leg_right', true)]
for (const l of legs) for (const v of l.V) { yTop = Math.max(yTop, v[1]); yBot = Math.min(yBot, v[1]) }
const H = yTop - yBot
const ys = []
for (let y = yBot + HEM_KEEP; y < yTop; y += STEP) ys.unshift(y)

// prima passata: cavallo (ultima sezione aperta) e quota del punto interno di partenza degli anelli
const first = ys.map((y) => legs.map((l) => row(l, y)))
const complete = ys.map((_, j) => first[j].some(Boolean))
const jTop = complete.findIndex(Boolean)
let jCrotch = -1
for (let j = jTop; j < ys.length; j++) if (first[j].some((r) => r && !r.closed)) jCrotch = j
if (jTop < 0 || jCrotch < 0) throw new Error('sezioni non trovate')
const zCrotch = first[jCrotch].filter((r) => r && !r.closed).reduce((a, r, _, arr) => a + r.ends / arr.length, 0)
const yCrotch = ys[jCrotch] - STEP / 2
// sotto il cavallo il punto interno parte dalla quota del cavallo e va verso il centro della gamba
const czLoops = ys.map((_, j) => { const r = first[j].filter((q) => q && q.closed); return r.length ? r.reduce((a, q) => a + q.cz, 0) / r.length : null })
const zStartAt = (j) => {
  const c = czLoops[j] ?? zCrotch
  const k = Math.min(1, Math.max(0, (yCrotch - ys[j]) / 0.12))
  return zCrotch + (c - zCrotch) * k * k * (3 - 2 * k)
}

// griglia media delle due gambe
const G = [], closedRow = [], gy = []
for (let j = jTop; j < ys.length; j++) {
  const rs = legs.map((l) => row(l, ys[j], j > jCrotch ? zStartAt(j) : undefined)).filter((r) => r && (j > jCrotch ? r.closed : !r.closed))
  if (!rs.length) continue
  G.push(Array.from({ length: T + 1 }, (_, i) => [rs.reduce((a, r) => a + r.pts[i][0], 0) / rs.length, rs.reduce((a, r) => a + r.pts[i][1], 0) / rs.length]))
  closedRow.push(j > jCrotch)
  gy.push(ys[j])
}
const R = G.length

// smussatura di Taubin: λ avvicina ogni punto alla media dei vicini, μ lo riallontana (niente restringimento)
for (const [iters, alongT] of [[ITER_T, true], [ITER_S, false]]) {
  for (let it = 0; it < iters; it++) for (const f of [0.5, -0.53]) {
    if (alongT) {
      for (let j = 0; j < R; j++) {
        const r = G[j], c = closedRow[j], next = r.map((p) => p.slice())
        for (let i = 0; i <= T; i++) {
          if (!c && (i === 0 || i === T)) continue
          if (c && i === T) continue
          const a = r[c ? (i + T - 1) % T : i - 1], b = r[i + 1]
          for (const d of [0, 1]) next[i][d] = r[i][d] + f * ((a[d] + b[d]) / 2 - r[i][d])
        }
        if (c) next[T] = next[0].slice()
        G[j] = next
      }
    } else {
      const next = G.map((r) => r.map((p) => p.slice()))
      for (let j = 1; j < R - 1; j++) for (let i = 0; i <= T; i++) for (const d of [0, 1]) {
        next[j][i][d] = G[j][i][d] + f * ((G[j - 1][i][d] + G[j + 1][i][d]) / 2 - G[j][i][d])
      }
      // sotto il cavallo i due lati del pezzo sono lo stesso punto (interno gamba)
      for (let j = 0; j < R; j++) if (closedRow[j]) { const m = [0, 1].map((d) => (next[j][0][d] + next[j][T][d]) / 2); next[j][0] = m; next[j][T] = m.slice() }
      G.splice(0, R, ...next)
    }
    // cuciture centrali sul piano di simmetria
    for (let j = 0; j < R; j++) if (!closedRow[j]) { G[j][0][0] = 0; G[j][T][0] = 0 }
  }
}

// gambe staccate all'interno coscia
for (let j = 0; j < R; j++) {
  if (!closedRow[j]) continue
  const k = Math.min(1, Math.max(0, (yCrotch - gy[j]) / (yCrotch - gy[R - 1])))
  const g = GAP[0] + (GAP[1] - GAP[0]) * k
  for (const p of G[j]) p[0] = Math.max(p[0], g)
}

// vita orizzontale e orlo: si prolungano la prima e l'ultima sezione fino ai bordi del capo
const yW = yTop - FOLD, yH = yBot + FOLD
const rows = [] // { y, pts: [x, z][], closed }
{
  // fascia elastica: la prima sezione prolungata fino alla vita, arrotondata verso un'ellisse (centro sul
  // piano di simmetria) e stretta dolcemente verso il bordo
  const zs = G[0].map((p) => p[1]), cz = (Math.min(...zs) + Math.max(...zs)) / 2
  const rx = Math.max(...G[0].map((p) => p[0])), rz = (Math.max(...zs) - Math.min(...zs)) / 2
  const ell = G[0].map(([x, z]) => { const a = Math.atan2((z - cz) / rz, x / rx); return [rx * Math.cos(a), cz + rz * Math.sin(a)] })
  for (let y = yW; y > gy[0] + STEP * 0.4; y -= STEP) {
    const f = (y - gy[0]) / (yW - gy[0]), k = 1 - WAIST_TAPER * f * f, w = WAIST_ROUND * f * (2 - f)
    const pts = G[0].map((p, i) => { const x = p[0] + (ell[i][0] - p[0]) * w, z = p[1] + (ell[i][1] - p[1]) * w; return [x * k, cz + (z - cz) * k] })
    rows.push({ y, pts, closed: closedRow[0] })
  }
}
for (let j = 0; j < R; j++) rows.push({ y: gy[j], pts: G[j], closed: closedRow[j] })
const tail = []
for (let y = yH; y < gy[R - 1] - STEP * 0.4; y += STEP) tail.unshift({ y, pts: G[R - 1].map((p) => p.slice()), closed: true })
rows.push(...tail)

/** Normale orizzontale verso l'esterno della stoffa per ogni punto di una sezione. */
function outward(r) {
  const p = r.pts, n = []
  const xs = p.map((q) => q[0]), zs = p.map((q) => q[1])
  const c = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2]
  for (let i = 0; i <= T; i++) {
    const a = p[r.closed ? (i + T - 1) % T : Math.max(0, i - 1)], b = p[r.closed ? (i + 1) % T : Math.min(T, i + 1)]
    let v = [b[1] - a[1], -(b[0] - a[0])]
    const l = Math.hypot(...v) || 1
    v = v.map((x) => x / l)
    if (!r.closed && (i === 0 || i === T)) v = [0, Math.sign(v[1]) || (i === 0 ? 1 : -1)]
    // verso l'esterno: lontano dal centro della sezione (sopra il cavallo il centro è sul piano di simmetria)
    const o = r.closed ? [p[i][0] - c[0], p[i][1] - c[1]] : [p[i][0], p[i][1] - c[1]]
    if (v[0] * o[0] + v[1] * o[1] < 0) v = v.map((x) => -x)
    n.push(v)
  }
  return n
}
const inset = (r, d) => { const n = outward(r); return r.pts.map((p, i) => [p[0] - d * n[i][0], p[1] - d * n[i][1]]) }

// percorso della stoffa dall'alto: fascia interna in vita (dal basso verso l'alto), risvolto, esterno fino
// all'orlo, risvolto, risvolto interno dell'orlo (dal basso verso l'alto)
const path = []
const K = 5
const waistIn = rows.filter((r) => r.y >= yW - WAIST_IN + 1e-6)
for (const r of [...waistIn].reverse()) path.push({ y: r.y, pts: inset(r, 2 * FOLD), closed: r.closed })
{
  const r = rows[0], n = outward(r)
  for (let k = K - 1; k >= 1; k--) {
    const a = (k / K) * Math.PI
    path.push({ y: yW + FOLD * Math.sin(a), pts: r.pts.map((p, i) => [p[0] - FOLD * n[i][0] + FOLD * Math.cos(a) * n[i][0], p[1] - FOLD * n[i][1] + FOLD * Math.cos(a) * n[i][1]]), closed: r.closed })
  }
}
for (const r of rows) path.push(r)
{
  const r = rows.at(-1), n = outward(r)
  for (let k = 1; k < K; k++) {
    const a = (k / K) * Math.PI
    path.push({ y: yH - FOLD * Math.sin(a), pts: r.pts.map((p, i) => [p[0] - FOLD * n[i][0] + FOLD * Math.cos(a) * n[i][0], p[1] - FOLD * n[i][1] + FOLD * Math.cos(a) * n[i][1]]), closed: true })
  }
}
const hemIn = rows.filter((r) => r.y <= yH + HEM_IN + 1e-6)
for (const r of [...hemIn].reverse()) path.push({ y: r.y, pts: inset(r, 2 * FOLD), closed: r.closed })
const NR = path.length

// posizioni, normali e UV della gamba sinistra
const P = path.map((r) => r.pts.map((p) => [p[0], r.y, p[1]]))
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l) }
const N = P.map((r, j) => r.map((_, i) => {
  const c = path[j].closed
  const ia = c ? (i + T - 1) % T : Math.max(0, i - 1), ib = c ? (i + 1) % T : Math.min(T, i + 1)
  const dt = sub(r[ib], r[ia])
  const ds = sub(P[Math.min(NR - 1, j + 1)][i], P[Math.max(0, j - 1)][i])
  let n = norm(cross(ds, dt))
  if (!c && (i === 0 || i === T)) n = norm([0, n[1], n[2]]) // cuciture centrali: normale sul piano di simmetria
  return n
}))
const UV = P.map((r) => r.map((_, i) => [i / T, Math.min(1, Math.max(0, (yTop - r[0][1]) / H))]))
for (let j = 0; j < NR; j++) for (let i = 0; i <= T; i++) UV[j][i][1] = Math.min(1, Math.max(0, (yTop - P[j][i][1]) / H))

const doc = new Document()
doc.getRoot().getAsset().generator = src.getRoot().getAsset().generator
const buffer = doc.createBuffer()
const scene = doc.createScene()
const mat = doc.createMaterial('Fabric').setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(0.85).setMetallicFactor(0).setDoubleSided(true)
for (const [name, sx] of [['leg_left', 1], ['leg_right', -1]]) {
  const pos = [], nor = [], uv = [], idx = []
  for (let j = 0; j < NR; j++) for (let i = 0; i <= T; i++) {
    pos.push(P[j][i][0] * sx, P[j][i][1], P[j][i][2])
    nor.push(N[j][i][0] * sx, N[j][i][1], N[j][i][2])
    uv.push(...UV[j][i])
  }
  const v = (i, j) => j * (T + 1) + i
  for (let j = 0; j + 1 < NR; j++) for (let i = 0; i < T; i++) {
    const a = v(i, j), b = v(i + 1, j), c = v(i, j + 1), d = v(i + 1, j + 1)
    // faccia anteriore dal lato della normale (ds × dt); specchiando si inverte il verso
    if (sx > 0) idx.push(a, c, b, b, c, d)
    else idx.push(a, b, c, b, d, c)
  }
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buffer))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(nor)).setBuffer(buffer))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(uv)).setBuffer(buffer))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(buffer))
    .setMaterial(mat)
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)))
}
await doc.transform(quantize())
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
await io.write(output, doc)
console.log(JSON.stringify({
  rows: NR, columns: T + 1, triangles: 2 * (NR - 1) * T * 2,
  crotchY: +yCrotch.toFixed(4), crotchS: +((yTop - yCrotch) / H).toFixed(4), firstCompleteY: +ys[jTop].toFixed(4),
}))
