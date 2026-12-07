// Orienta le normali verso l'esterno. Molti modelli scaricati hanno normali incoerenti (pezzi di
// stoffa a un solo strato con il verso girato, fodere): l'anteprima usa la normale per scegliere la
// grafica di fronte/retro sui fianchi e per le maniche, quindi la normale deve guardare fuori.
// Il capo viene "guardato" da ~120 direzioni: ogni triangolo in vista vota per il lato da cui si vede;
// la normale di ogni vertice viene girata se punta contro la somma dei voti, e l'ordine dei vertici
// dei triangoli viene allineato alla normale. I triangoli mai in vista restano come sono.
// Uso: node orient_normals.mjs <in.glb> <out.glb>   (scrive un glb non compresso per optimize.mjs)
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dequantize, transformMesh } from '@gltf-transform/functions'
import { MeshoptDecoder } from 'meshoptimizer'

await MeshoptDecoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
const [input, output] = process.argv.slice(2)
const doc = await io.read(input)
await doc.transform(dequantize())
const root = doc.getRoot()
for (const n of root.listNodes()) { const m = n.getMesh(); if (m) transformMesh(m, n.getWorldMatrix()) }
for (const n of root.listNodes()) n.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1])

const prims = []
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) if (p.getIndices() && p.getAttribute('NORMAL')) prims.push(p)
// triangoli di tutte le primitive
const T = []
for (const [pi, p] of prims.entries()) {
  const pos = p.getAttribute('POSITION'), idx = p.getIndices()
  for (let i = 0; i < idx.getCount(); i += 3) {
    const ids = [idx.getScalar(i), idx.getScalar(i + 1), idx.getScalar(i + 2)]
    T.push({ pi, i, ids, P: ids.map((j) => pos.getElement(j, [0, 0, 0])), vote: [0, 0, 0] })
  }
}
let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]
for (const t of T) for (const p of t.P) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], p[a]); mx[a] = Math.max(mx[a], p[a]) }
const c = mn.map((v, a) => (v + mx[a]) / 2), half = Math.max(...mx.map((v, a) => v - mn[a])) * 0.55
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l) }

const S = 700
const dirs = []
for (let k = 0; k < 24; k++) for (const el of [-0.75, -0.4, 0, 0.4, 0.75]) { const th = (k / 24) * 2 * Math.PI, r = Math.cos(Math.asin(el)); dirs.push([r * Math.sin(th), el, r * Math.cos(th)]) }
dirs.push([0, 1, 0], [0, -1, 0])
for (const d of dirs) {
  const up = Math.abs(d[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0]
  const r = norm(cross(up, d)), u = cross(d, r)
  const zb = new Float32Array(S * S).fill(-Infinity), id = new Int32Array(S * S).fill(-1)
  T.forEach((t, ti) => {
    const Q = t.P.map((p) => { const v = [p[0] - c[0], p[1] - c[1], p[2] - c[2]]; return [(dot(v, r) / half + 1) / 2 * S, (1 - dot(v, u) / half) / 2 * S, dot(v, d)] })
    const den = (Q[1][1] - Q[2][1]) * (Q[0][0] - Q[2][0]) + (Q[2][0] - Q[1][0]) * (Q[0][1] - Q[2][1])
    if (!den) return
    const x0 = Math.max(0, Math.floor(Math.min(Q[0][0], Q[1][0], Q[2][0]))), x1 = Math.min(S - 1, Math.ceil(Math.max(Q[0][0], Q[1][0], Q[2][0])))
    const y0 = Math.max(0, Math.floor(Math.min(Q[0][1], Q[1][1], Q[2][1]))), y1 = Math.min(S - 1, Math.ceil(Math.max(Q[0][1], Q[1][1], Q[2][1])))
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const a = ((Q[1][1] - Q[2][1]) * (x + 0.5 - Q[2][0]) + (Q[2][0] - Q[1][0]) * (y + 0.5 - Q[2][1])) / den
      const b = ((Q[2][1] - Q[0][1]) * (x + 0.5 - Q[2][0]) + (Q[0][0] - Q[2][0]) * (y + 0.5 - Q[2][1])) / den
      const g = 1 - a - b
      if (a < 0 || b < 0 || g < 0) continue
      const z = a * Q[0][2] + b * Q[1][2] + g * Q[2][2], k = y * S + x
      if (z > zb[k]) { zb[k] = z; id[k] = ti }
    }
  })
  for (const ti of id) if (ti >= 0) { const v = T[ti].vote; v[0] += d[0]; v[1] += d[1]; v[2] += d[2] }
}

// voti per vertice (per primitiva) e verso delle normali
let flippedV = 0, flippedT = 0, seen = 0
for (const [pi, p] of prims.entries()) {
  const nor = p.getAttribute('NORMAL'), idx = p.getIndices()
  const votes = new Map()
  for (const t of T) if (t.pi === pi) for (const j of t.ids) { const v = votes.get(j) ?? [0, 0, 0]; v[0] += t.vote[0]; v[1] += t.vote[1]; v[2] += t.vote[2]; votes.set(j, v) }
  for (const [j, v] of votes) {
    if (!(Math.hypot(...v) > 0)) continue
    const n = nor.getElement(j, [0, 0, 0])
    if (dot(n, v) < 0) { nor.setElement(j, n.map((x) => -x)); flippedV++ }
  }
  // ordine dei vertici concorde con la normale media
  const arr = idx.getArray()
  for (const t of T) if (t.pi === pi) {
    if (Math.hypot(...t.vote) > 0) seen++
    const fn = cross(t.P[1].map((v, a) => v - t.P[0][a]), t.P[2].map((v, a) => v - t.P[0][a]))
    const vn = t.ids.reduce((s, j) => { const n = nor.getElement(j, [0, 0, 0]); return [s[0] + n[0], s[1] + n[1], s[2] + n[2]] }, [0, 0, 0])
    if (dot(fn, vn) < 0) { const tmp = arr[t.i + 1]; arr[t.i + 1] = arr[t.i + 2]; arr[t.i + 2] = tmp; flippedT++ }
  }
  idx.setArray(arr)
}
for (const e of root.listExtensionsUsed()) if (['EXT_meshopt_compression', 'KHR_mesh_quantization'].includes(e.extensionName)) e.dispose()
await io.write(output, doc)
console.log(JSON.stringify({ tris: T.length, seen, flippedVertices: flippedV, flippedTriangles: flippedT }))
