// Pantaloncino corto 3D (sagoma `short_shorts`, volley femminile): il pantaloncino (shorts.glb) accorciato e
// stretto sulla dima delle gambe.
//
// Le gambe del modello hanno le UV di leg_uv.mjs (t = giro attorno alla gamba, s = altezza: 0 in vita,
// 1 all'orlo), che il configuratore adatta riga per riga al pezzo della dima. Il cavallo del modello è
// l'altezza s dove il bordo davanti (t = 0) e il bordo dietro (t = 1) del pezzo si incontrano (sotto il
// cavallo sono cuciti insieme: interno gamba). La gamba viene tagliata a s = cavallo / (frazione del
// cavallo sulla dima, dall'alto), così dopo aver riportato s su 0..1 cavallo e orlo cadono dove sono sulla
// dima. Sotto il cavallo la gamba si stringe verso l'orlo fino al giro della dima (larghezza del pezzo
// all'orlo), in proporzione all'altezza. Poi centrato e portato ad altezza 1 come optimize.mjs.
//
// Uso: node shorts_cut.mjs public/models/shorts.glb <dima.json> public/models/short_shorts.glb
//   dima.json: { "leg_left": [[x, y], ...], "leg_right": [...] } contorni delle gambe in mm, y verso l'alto.
//   Stampa l'altezza reale del modello ritagliato (mm) da mettere in outlines.mjs.
// Dipendenze: @gltf-transform/core, @gltf-transform/extensions, @gltf-transform/functions, meshoptimizer, gl-matrix.
import fs from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import { dequantize, getBounds, prune, quantize, transformMesh } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
import { mat4 } from 'gl-matrix'
import { bounds, compact, cut, readPrim, refine, writePrim } from './cut_lib.mjs'

const [input, dimaJson, output] = process.argv.slice(2)
const MODEL_MM = 500 // altezza reale del pantaloncino (outlines.mjs)
const REFINE = (process.env.REFINE ?? '0').split(',').filter(Boolean).map(Number)
await MeshoptDecoder.ready
await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })
const doc = await io.read(input)
await doc.transform(dequantize())
const root = doc.getRoot()
const DIMA = JSON.parse(fs.readFileSync(dimaJson, 'utf8'))

// geometrie nelle coordinate del mondo (come optimize.mjs), nodi azzerati
for (const n of root.listNodes()) { const m = n.getMesh(); if (m) transformMesh(m, n.getWorldMatrix()) }
for (const n of root.listNodes()) n.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1])
const legs = ['leg_left', 'leg_right'].map((name) => {
  const node = root.listNodes().find((n) => n.getName() === name)
  return { name, prim: node.getMesh().listPrimitives()[0] }
})
const H = (() => { const b = getBounds(root.listScenes()[0]); return b.max[1] - b.min[1] })()

// --- dima: cavallo (i punti più esterni del pezzo) e larghezza all'orlo ------------------------------
function dimaLeg(o) {
  const b = bounds(o)
  const li = o.reduce((a, p, i) => (p[0] < o[a][0] ? i : a), 0), ri = o.reduce((a, p, i) => (p[0] > o[a][0] ? i : a), 0)
  const crotchY = (o[li][1] + o[ri][1]) / 2
  const hem = o.filter((p) => p[1] < b.minY + 1)
  return { frac: (b.maxY - crotchY) / b.height, hemW: Math.max(...hem.map((p) => p[0])) - Math.min(...hem.map((p) => p[0])), crotchW: o[ri][0] - o[li][0] }
}
const dl = [dimaLeg(DIMA.leg_left), dimaLeg(DIMA.leg_right)]
const frac = (dl[0].frac + dl[1].frac) / 2, hemW = (dl[0].hemW + dl[1].hemW) / 2

// --- modello: cavallo dove il bordo davanti e quello dietro del pezzo si incontrano --------------------
function crotchS(m) {
  const f = m.uv.map((uv, i) => [uv, m.pos[i]]).filter(([uv]) => uv[0] < 0.005), b = m.uv.map((uv, i) => [uv, m.pos[i]]).filter(([uv]) => uv[0] > 0.995)
  const gap = (s) => {
    const fs_ = f.filter(([uv]) => Math.abs(uv[1] - s) < 0.006), bs = b.filter(([uv]) => Math.abs(uv[1] - s) < 0.006)
    let d = Infinity
    for (const [, p] of fs_) for (const [, q] of bs) d = Math.min(d, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]))
    return d * (MODEL_MM / H)
  }
  for (let s = 0.3; s < 0.95; s += 0.005) if (gap(s) < 2) return s
  throw new Error('cavallo non trovato')
}

const data = legs.map((l) => ({ ...l, m: readPrim(l.prim) }))
const sc = data.map((d) => crotchS(d.m)).reduce((a, b) => a + b) / data.length
const sCut = sc / frac
console.log('cavallo del modello a s', sc.toFixed(3), '| dima: cavallo a', frac.toFixed(3), 'dall\'alto, orlo largo', hemW.toFixed(0), 'mm → taglio a s', sCut.toFixed(3))

// giro della gamba (mm) e asse alle diverse altezze, dai vertici di una fascia di s
function ring(m, s) {
  const band = m.pos.filter((_, i) => Math.abs(m.uv[i][1] - s) < 0.008)
  const cx = band.reduce((a, p) => a + p[0], 0) / band.length, cz = band.reduce((a, p) => a + p[2], 0) / band.length
  band.sort((a, b) => Math.atan2(a[2] - cz, a[0] - cx) - Math.atan2(b[2] - cz, b[0] - cx))
  let L = 0
  for (let i = 0; i < band.length; i++) { const a = band[i], b = band[(i + 1) % band.length]; L += Math.hypot(a[0] - b[0], a[2] - b[2]) }
  return { cx, cz, girth: L * (MODEL_MM / H) }
}

for (const d of data) {
  const m = d.m, before = m.idx.length / 3
  const dist = m.uv.map(([, s]) => sCut - s)
  for (const r of REFINE) { refine(m, dist, r); dist.forEach((x, i) => { if (x == null) dist[i] = sCut - m.uv[i][1] }) }
  cut(m, dist)
  const c = compact(m)
  // stretta sotto il cavallo: da 1 al cavallo al rapporto giro dima / giro modello all'orlo
  const atHem = ring(c, sCut - 0.01)
  const k = hemW / atHem.girth
  const axis = []
  for (let s = sc; s <= sCut + 1e-6; s += 0.01) axis.push({ s, ...ring(c, Math.min(s, sCut - 0.01)) })
  const axisAt = (s) => axis.reduce((a, x) => (Math.abs(x.s - s) < Math.abs(a.s - s) ? x : a))
  c.pos = c.pos.map((p, i) => {
    const s = c.uv[i][1]
    if (s <= sc) return p
    const f = 1 + (k - 1) * Math.min(1, (s - sc) / (sCut - sc)), a = axisAt(s)
    return [a.cx + (p[0] - a.cx) * f, p[1], a.cz + (p[2] - a.cz) * f]
  })
  c.uv = c.uv.map(([t, s]) => [t, Math.min(1, Math.max(0, s / sCut))])
  writePrim(d.prim, c)
  console.log(`${d.name}: ${before} → ${c.idx.length / 3} triangoli, giro all'orlo ${atHem.girth.toFixed(0)} mm → ${hemW.toFixed(0)} (×${k.toFixed(3)})`)
}

// centrato e ad altezza 1 (come optimize.mjs)
const b = getBounds(root.listScenes()[0])
const h = b.max[1] - b.min[1]
const ctr = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2]
const mtx = mat4.create()
mat4.scale(mtx, mtx, [1 / h, 1 / h, 1 / h])
mat4.translate(mtx, mtx, [-ctr[0], -ctr[1], -ctr[2]])
for (const n of root.listNodes()) { const m = n.getMesh(); if (m) transformMesh(m, mtx) }
console.log('altezza reale del modello ritagliato', Math.round((h / H) * MODEL_MM), 'mm (outlines.mjs)')

await doc.transform(prune({ keepAttributes: true }), quantize())
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
await io.write(output, doc)
console.log('scritto', output, fs.statSync(output).size, 'byte')
