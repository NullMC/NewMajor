// Canotta 3D (sagoma `tank`) ricavata dal modello della maglia e ritagliata sulla dima della canotta.
//
// Il modello della maglia (jersey.glb, pezzi CLO con le UV di ogni pezzo, vedi piece_uv.mjs) viene
// portato sul davanti e sul dietro della dima con la stessa corrispondenza del configuratore
// (fitTable in garment/pieces.ts): larghezza in proporzione, altezza con ascella e orlo sulla
// cucitura allineati (seamRemap). Quello che sul cartamodello cade fuori da scollo e giromanica viene
// tolto, tagliando i triangoli lungo la linea; spalle, fianchi e orlo restano quelli del modello
// (le cuciture con l'altro pezzo). Maniche e colletto vengono tolti; lungo i nuovi bordi si aggiunge
// lo spessore del tessuto (nella primitiva dei bordi del pezzo, con le UV della superficie accanto).
// Il contorno dei pezzi ritagliati (UV del modello) va in pieceModels.ts sotto `tank`: serve alle
// fasce sulle cuciture del modello e all'allineamento di ascella e orlo.
//
// Uso: node tank_cut.mjs public/models/jersey.glb src/features/configurator/garment/pieceModels.ts <dima.json> public/models/tank.glb
//   dima.json: { "front": [[x, y], ...], "back": [[x, y], ...] } contorni della dima in mm, y verso
//   l'alto (come pattern_pieces.outline). REFINE=0,0 (predefinito): due suddivisioni dei triangoli
//   attraversati dal taglio, per una linea liscia.
// Dipendenze: @gltf-transform/core, @gltf-transform/extensions, @gltf-transform/functions, meshoptimizer.
import fs from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import { dequantize, prune, quantize } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'

const [input, piecesTs, dimaJson, output] = process.argv.slice(2)
const REFINE = (process.env.REFINE ?? '0,0').split(',').filter(Boolean).map(Number)
await MeshoptDecoder.ready
await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })
const doc = await io.read(input)
await doc.transform(dequantize())

const src = fs.readFileSync(piecesTs, 'utf8')
const json = src.match(/= (\{[\s\S]*\})\n/)[1]
const ALL = JSON.parse(json)
const MODEL = ALL.tshirt
const DIMA = JSON.parse(fs.readFileSync(dimaJson, 'utf8'))

// --- geometria: copia di src/lib/patterns/geometry.ts e seams.ts (devono restare uguali) -----------
function bounds(pts) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const [x, y] of pts) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y) }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY }
}
function pointInPolygon([x, y], pts) {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
function seamSides(outline) {
  if (outline.length < 3) return []
  const b = bounds(outline)
  if (b.width <= 0 || b.height <= 0) return []
  const cx = b.minX + b.width / 2, n = outline.length, sides = []
  for (const side of [-1, 1]) {
    let hi = -1
    const score = (p) => p[1] - 0.5 * Math.abs(p[0] - cx)
    outline.forEach((p, i) => { if ((p[0] - cx) * side > 0 && p[1] <= b.minY + b.height * 0.5 && (hi < 0 || score(p) < score(outline[hi]))) hi = i })
    if (hi < 0) continue
    const rise = (dir) => {
      for (let k = 1; k < n; k++) { const q = outline[(hi + dir * k + n * 2) % n]; if (Math.hypot(q[0] - outline[hi][0], q[1] - outline[hi][1]) > 1) return q[1] - outline[hi][1] }
      return 0
    }
    const dir = rise(1) >= rise(-1) ? 1 : -1
    let cur = outline[hi]
    for (let k = 1; k < n; k++) {
      const q = outline[(hi + dir * k + n * 2) % n]
      const dy = q[1] - cur[1], inward = (cur[0] - q[0]) * side
      if (Math.hypot(dy, inward) < 0.5) continue
      if (dy <= 0 || inward > dy * 0.35) break
      cur = q
    }
    if (cur[1] - outline[hi][1] > b.height * 0.1) sides.push({ side, hem: outline[hi], underarm: cur })
  }
  return sides
}
const meanY = (pts) => (pts.length ? pts.reduce((a, p) => a + p[1], 0) / pts.length : null)
const underarmY = (o) => meanY(seamSides(o).map((s) => s.underarm))
const hemCornerY = (o) => meanY(seamSides(o).map((s) => s.hem))
function seamRemap(from, to) {
  const ok = 1e-3 < from[0] && from[0] < from[1] && from[1] <= 1 && 1e-3 < to[0] && to[0] < to[1] && to[1] <= 1
  if (!ok) return (v) => v
  const xs = [0, from[0], from[1]], ys = [0, to[0], to[1]]
  if (from[1] < 1 - 1e-3 && to[1] < 1 - 1e-3) { xs.push(1); ys.push(1) }
  const n = xs.length
  const d = xs.slice(1).map((x, i) => (ys[i + 1] - ys[i]) / (x - xs[i]))
  const seam = d[1]
  const m = xs.map((_, i) => (i === 1 || i === 2 ? seam : i === 0 ? d[0] : d[n - 2]))
  for (const i of [0, 2]) {
    if (i >= n - 1) continue
    const a = m[i] / d[i], b = m[i + 1] / d[i]
    if (!(a >= 0 && b >= 0 && a * a + b * b <= 9)) { m[i] = d[i]; m[i + 1] = d[i] }
  }
  return (v) => {
    const x = Math.min(1, Math.max(0, v))
    let i = 0
    while (i < n - 2 && x > xs[i + 1]) i++
    if (i === 1) return ys[1] + (x - xs[1]) * seam
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1]
  }
}
/** Ascella e orlo sulla cucitura (v da 0 in alto), come modelToPattern in garment/pieces.ts. */
function knots(pts) {
  const b = bounds(pts), u = underarmY(pts), h = hemCornerY(pts)
  return u == null || h == null || b.height <= 0 ? null : [(b.maxY - u) / b.height, (b.maxY - h) / b.height]
}
const modelOutline = (m) => m.outline.map(([u, v]) => [u * m.mm[0], (1 - v) * m.mm[1]])

// --- corrispondenza modello → dima ---------------------------------------------------------------
function mapping(kind) {
  const outline = DIMA[kind], pb = bounds(outline)
  const from = knots(modelOutline(MODEL[kind])), to = knots(outline)
  if (!from || !to) throw new Error(`ascella/orlo non trovati (${kind})`)
  const remap = seamRemap(from, to)
  console.log(kind, 'ascella e orlo: modello', from.map((x) => x.toFixed(3)).join(' '), '→ dima', to.map((x) => x.toFixed(3)).join(' '))
  return (u, v) => [pb.minX + u * pb.width, pb.maxY - remap(v) * pb.height]
}

// --- regione da tenere: la dima, aperta oltre spalle, fianchi e orlo -------------------------------
// Si tolgono solo scollo e giromanica: dal collo (punto più alto di ogni lato) lungo lo scollo, e
// dall'estremo della spalla lungo il giromanica fino all'ascella.
function keepPolygon(kind) {
  const o = DIMA[kind], n = o.length, b = bounds(o), cx = b.minX + b.width / 2, E = 400
  const top = (side) => o.reduce((best, p, i) => ((p[0] - cx) * side > 0 && (best < 0 || p[1] > o[best][1]) ? i : best), -1)
  const hps = { [-1]: top(-1), [1]: top(1) }
  // spalla: il vertice accanto al collo più lontano dal centro
  const shoulder = (side) => {
    const i = hps[side], a = (i + 1) % n, c = (i - 1 + n) % n
    return (o[a][0] - cx) * side > (o[c][0] - cx) * side ? a : c
  }
  const sp = { [-1]: shoulder(-1), [1]: shoulder(1) }
  const sides = seamSides(o)
  const idx = (p) => (p ? o.findIndex((q) => q[0] === p[0] && q[1] === p[1]) : -1)
  const ap = { [-1]: idx(sides.find((s) => s.side < 0)?.underarm), [1]: idx(sides.find((s) => s.side > 0)?.underarm) }
  if ([hps[-1], hps[1], sp[-1], sp[1], ap[-1], ap[1]].some((i) => i < 0)) throw new Error(`punti della dima non trovati (${kind})`)
  // tratto del contorno da i a j nel verso che non passa per `avoid`
  const walk = (i, j, avoid) => {
    for (const dir of [1, -1]) {
      const out = [o[i]]
      let k = i, bad = false
      while (k !== j) { k = (k + dir + n) % n; if (avoid.includes(k)) { bad = true; break } out.push(o[k]) }
      if (!bad) return out
    }
    throw new Error('tratto non trovato')
  }
  const neck = walk(hps[1], hps[-1], [sp[1], sp[-1]])
  const armR = walk(ap[1], sp[1], [hps[1], hps[-1]])
  const armL = walk(sp[-1], ap[-1], [hps[1], hps[-1]])
  const r = (p) => p.map((x) => Math.round(x)).join(',')
  console.log(kind, 'dima: collo', r(o[hps[-1]]), r(o[hps[1]]), '| spalla', r(o[sp[-1]]), r(o[sp[1]]), '| ascella', r(o[ap[-1]]), r(o[ap[1]]))
  return [
    [b.minX - E, b.minY - E], [b.maxX + E, b.minY - E], [b.maxX + E, o[ap[1]][1]],
    ...armR, [o[sp[1]][0], b.maxY + E], [o[hps[1]][0], b.maxY + E],
    ...neck, [o[hps[-1]][0], b.maxY + E], [o[sp[-1]][0], b.maxY + E],
    ...armL, [b.minX - E, o[ap[-1]][1]],
  ]
}
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}
/** Distanza con segno (mm sulla dima) dal bordo della regione: positiva dentro. */
const sdf = (P) => (p) => {
  let d = Infinity
  for (let i = 0; i < P.length; i++) d = Math.min(d, segDist(p, P[i], P[(i + 1) % P.length]))
  return pointInPolygon(p, P) ? d : -d
}

// --- mesh ---------------------------------------------------------------------------------------
function readPrim(prim) {
  const get = (s) => { const a = prim.getAttribute(s); return a ? Array.from({ length: a.getCount() }, (_, i) => a.getElement(i, [])) : null }
  return { pos: get('POSITION'), nor: get('NORMAL'), uv: get('TEXCOORD_0'), idx: Array.from(prim.getIndices().getArray()) }
}
function writePrim(prim, m) {
  for (const [s, arr] of [['POSITION', m.pos], ['NORMAL', m.nor], ['TEXCOORD_0', m.uv]]) if (arr) prim.getAttribute(s).setArray(new Float32Array(arr.flat()))
  prim.getIndices().setArray(m.pos.length > 65535 ? new Uint32Array(m.idx) : new Uint16Array(m.idx))
}
const lerp = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t)
const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l) }
function addVertex(m, a, b, t) {
  m.pos.push(lerp(m.pos[a], m.pos[b], t))
  if (m.nor) m.nor.push(norm(lerp(m.nor[a], m.nor[b], t)))
  m.uv.push(lerp(m.uv[a], m.uv[b], t))
  return m.pos.length - 1
}
const edgeKey = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`)

/** Suddivisione senza crepe dei triangoli attraversati dal taglio (o entro `radius` mm): lati marcati divisi a metà. */
function refine(m, d, radius) {
  const mark = (a, b) => d[a] * d[b] < 0 || Math.min(Math.abs(d[a]), Math.abs(d[b])) < radius
  const mid = new Map()
  const midOf = (a, b) => { const k = edgeKey(a, b); if (!mid.has(k)) { mid.set(k, addVertex(m, a, b, 0.5)); d.push(null) } return mid.get(k) }
  const out = []
  for (let t = 0; t < m.idx.length; t += 3) {
    const [a, b, c] = m.idx.slice(t, t + 3)
    let e = [mark(a, b), mark(b, c), mark(c, a)]
    const k = e.filter(Boolean).length
    if (k === 0) { out.push(a, b, c); continue }
    if (k === 3) { const ab = midOf(a, b), bc = midOf(b, c), ca = midOf(c, a); out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca); continue }
    let [p, q, r] = [a, b, c]
    while (!e[0]) { [p, q, r] = [q, r, p]; e = [e[1], e[2], e[0]] }
    if (k === 1) { const pq = midOf(p, q); out.push(p, pq, r, pq, q, r); continue }
    if (e[1]) { const pq = midOf(p, q), qr = midOf(q, r); out.push(p, pq, r, pq, q, qr, pq, qr, r) } else { const pq = midOf(p, q), rp = midOf(r, p); out.push(p, pq, rp, pq, q, r, pq, r, rp) }
  }
  m.idx = out
}

/** Taglio dei triangoli sulla linea d = 0 (interpolata lungo i lati): resta la parte con d >= 0. */
function cut(m, d) {
  const cross = new Map(), onCut = new Set()
  const at = (a, b) => {
    const k = edgeKey(a, b)
    if (!cross.has(k)) { const v = addVertex(m, a, b, d[a] / (d[a] - d[b])); d.push(0); onCut.add(v); cross.set(k, v) }
    return cross.get(k)
  }
  const out = []
  for (let t = 0; t < m.idx.length; t += 3) {
    const tri = m.idx.slice(t, t + 3)
    const ins = tri.map((v) => d[v] >= 0)
    if (ins.every(Boolean)) { out.push(...tri); continue }
    if (!ins.some(Boolean)) continue
    const poly = []
    for (let i = 0; i < 3; i++) {
      if (ins[i]) poly.push(tri[i])
      if (ins[i] !== ins[(i + 1) % 3]) poly.push(at(tri[i], tri[(i + 1) % 3]))
    }
    for (let i = 1; i + 1 < poly.length; i++) out.push(poly[0], poly[i], poly[i + 1])
  }
  m.idx = out
  d.forEach((x, i) => { if (x === 0) onCut.add(i) })
  return onCut
}

/** Toglie i vertici non più usati (keep: indici originali dei vertici rimasti). */
function compact(m) {
  const map = new Map(), keep = []
  for (const v of m.idx) if (!map.has(v)) { map.set(v, keep.length); keep.push(v) }
  const pick = (arr) => (arr ? keep.map((v) => arr[v]) : arr)
  return { pos: pick(m.pos), nor: pick(m.nor), uv: pick(m.uv), idx: m.idx.map((v) => map.get(v)), keep }
}

/** Lati di bordo (usati da un solo triangolo), con il verso del triangolo. */
function boundaryEdges(idx, key = (v) => v) {
  const count = new Map()
  for (let t = 0; t < idx.length; t += 3) for (let i = 0; i < 3; i++) {
    const a = idx[t + i], b = idx[t + (i + 1) % 3], ka = key(a), kb = key(b), k = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`
    const e = count.get(k) ?? count.set(k, { n: 0, e: [a, b] }).get(k)
    e.n++
  }
  return [...count.values()].filter((x) => x.n === 1).map((x) => x.e)
}

/** Contorno del pezzo nelle UV del modello: il giro di bordo più lungo, semplificato a ~1 mm (come piece_uv.mjs). */
function pieceOutline(m, [W, H]) {
  const key = (v) => m.uv[v].map((x) => Math.round(x * 1e5)).join(',')
  const next = new Map()
  for (const [a, b] of boundaryEdges(m.idx, key)) {
    const ka = key(a), kb = key(b)
    ;(next.get(ka) ?? next.set(ka, []).get(ka)).push(kb)
    ;(next.get(kb) ?? next.set(kb, []).get(kb)).push(ka)
  }
  let loop = []
  const seen = new Set()
  for (const start of next.keys()) {
    if (seen.has(start)) continue
    const cur = [start]; seen.add(start)
    let prev = null, at = start
    for (;;) {
      const nb = (next.get(at) ?? []).find((x) => x !== prev && !seen.has(x))
      if (!nb) break
      cur.push(nb); seen.add(nb); prev = at; at = nb
    }
    if (cur.length > loop.length) loop = cur
  }
  const pts = loop.map((k) => k.split(',').map((x) => Number(x) / 1e5))
  const tol = 1 / Math.max(W, H)
  const rdp = (p) => {
    if (p.length < 3) return p
    const [a, b] = [p[0], p[p.length - 1]]
    let best = -1, bd = tol
    for (let i = 1; i < p.length - 1; i++) {
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1
      const dd = Math.abs(dy * p[i][0] - dx * p[i][1] + b[0] * a[1] - b[1] * a[0]) / l
      if (dd > bd) { bd = dd; best = i }
    }
    return best < 0 ? [a, b] : [...rdp(p.slice(0, best + 1)).slice(0, -1), ...rdp(p.slice(best))]
  }
  const half = pts.length >> 1
  const outline = [...rdp(pts.slice(0, half + 1)).slice(0, -1), ...rdp([...pts.slice(half), pts[0]]).slice(0, -1)]
  return outline.map(([u, v]) => [Math.round(u * 1e4) / 1e4, Math.round(v * 1e4) / 1e4])
}

// --- lavorazione ---------------------------------------------------------------------------------
const nodes = doc.getRoot().listNodes()
const DROP = new Set(['sleeve_left', 'sleeve_right', 'sleeve_left_inner', 'sleeve_right_inner', 'trim'])
for (const node of nodes) if (DROP.has(node.getName())) node.dispose()

const tank = {}
for (const kind of ['front', 'back']) {
  const toPattern = mapping(kind)
  const dist = sdf(keepPolygon(kind))
  const outerNode = nodes.find((n) => n.getName() === kind), innerNode = nodes.find((n) => n.getName() === `${kind}_inner`)
  const byTris = (node) => [...node.getMesh().listPrimitives()].sort((a, b) => b.getIndices().getCount() - a.getIndices().getCount())
  // spessore del tessuto: distanza tipica tra superficie esterna e interna (coordinate del mondo)
  const world = (node, p) => { const s = node.getScale(), t = node.getTranslation(); return p.map((x, k) => x * s[k] + t[k]) }
  const op = readPrim(byTris(outerNode)[0]).pos.map((p) => world(outerNode, p)), ip = readPrim(byTris(innerNode)[0]).pos.map((p) => world(innerNode, p))
  const ds = []
  for (let i = 0; i < op.length; i += 7) ds.push(Math.min(...ip.map((q) => Math.hypot(op[i][0] - q[0], op[i][1] - q[1], op[i][2] - q[2]))))
  ds.sort((a, b) => a - b)
  const thick = ds[ds.length >> 1]

  for (const node of [outerNode, innerNode]) {
    const [surfacePrim, edgePrim] = byTris(node)
    const m = readPrim(surfacePrim)
    const before = m.idx.length / 3
    const d = m.uv.map(([u, v]) => dist(toPattern(u, v)))
    for (const r of REFINE) { refine(m, d, r); d.forEach((x, i) => { if (x == null) d[i] = dist(toPattern(...m.uv[i])) }) }
    const onCut = cut(m, d)
    const c = compact(m)
    writePrim(surfacePrim, c)
    let note = ''
    if (node === outerNode) {
      tank[kind] = { mm: MODEL[kind].mm, outline: pieceOutline(c, MODEL[kind].mm) }
      // bordi: quelli del modello fuori dalla dima vanno via; lungo il taglio una striscia verso
      // l'interno (lungo la normale) con le UV della superficie
      const e = readPrim(edgePrim)
      cut(e, e.uv.map(([u, v]) => dist(toPattern(u, v))))
      const ec = compact(e)
      const cutSet = new Set(c.keep.flatMap((v, i) => (onCut.has(v) ? [i] : [])))
      const tLocal = thick / node.getScale()[0]
      let added = 0
      for (const [a, b] of boundaryEdges(c.idx)) {
        if (!cutSet.has(a) || !cutSet.has(b)) continue
        const base = ec.pos.length
        for (const v of [a, b]) { ec.pos.push(c.pos[v]); ec.nor.push(c.nor[v]); ec.uv.push(c.uv[v]) }
        for (const v of [a, b]) { ec.pos.push(c.pos[v].map((x, k) => x - c.nor[v][k] * tLocal)); ec.nor.push(c.nor[v]); ec.uv.push(c.uv[v]) }
        ec.idx.push(base, base + 1, base + 3, base, base + 3, base + 2)
        added++
      }
      writePrim(edgePrim, ec)
      note = `, spessore ${added} lati`
    } else if (edgePrim) {
      edgePrim.dispose()
    }
    const { pieceRows, ...extras } = node.getMesh().getExtras() ?? {}
    node.getMesh().setExtras(extras)
    console.log(`${node.getName()}: ${before} → ${c.idx.length / 3} triangoli${note}`)
  }
  const check = knots(modelOutline(tank[kind]))
  console.log(kind, 'ascella e orlo del pezzo ritagliato', check?.map((x) => x.toFixed(3)).join(' '))
}

await doc.transform(prune({ keepAttributes: true }), quantize())
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
await io.write(output, doc)
ALL.tank = tank
fs.writeFileSync(piecesTs, src.replace(json, JSON.stringify(ALL)))
console.log('scritto', output, fs.statSync(output).size, 'byte; pezzi del modello in', piecesTs)
