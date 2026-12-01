// Punto in cui la spalla (fine della cucitura tra davanti e dietro) incontra la manica sul modello 3D,
// in UV normalizzate della manica. Le righe delle maniche partono da qui, così proseguono quelle
// delle spalle senza scalini anche se la testa della manica non è al centro del pezzo.
// Va eseguito dopo piece_uv.mjs + optimize.mjs; aggiorna il campo `cap` delle maniche nel file dati.
// Uso: node cap_points.mjs public/models/<modello>.glb <sagoma> src/features/configurator/garment/pieceModels.ts
// Dipendenze: @gltf-transform/core, @gltf-transform/extensions, meshoptimizer.
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import fs from 'node:fs'

const [input, shapeName, dataPath] = process.argv.slice(2)
await MeshoptDecoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
const doc = await io.read(input)
const src = fs.readFileSync(dataPath, 'utf8')
const json = src.match(/= (\{[\s\S]*\})\n/)[1]
const all = JSON.parse(json)
const data = all[shapeName]

// vertici dei pezzi in coordinate mondo con le loro UV normalizzate
const verts = {}
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh()
  const name = mesh?.getName()
  if (!mesh || !['front', 'back', 'sleeve_left', 'sleeve_right'].includes(name)) continue
  const m = node.getWorldMatrix()
  for (const p of mesh.listPrimitives()) {
    const pos = p.getAttribute('POSITION'), uv = p.getAttribute('TEXCOORD_0')
    if (!uv) continue
    for (let i = 0; i < pos.getCount(); i++) {
      const q = pos.getElement(i, [])
      ;(verts[name] ??= []).push({ w: [0, 1, 2].map((r) => m[r] * q[0] + m[4 + r] * q[1] + m[8 + r] * q[2] + m[12 + r]), uv: uv.getElement(i, []) })
    }
  }
}

// punta della spalla sul pezzo del modello (stessa regola di src/lib/patterns/bands.ts)
const tipOf = (kind, side) => {
  const { mm: [W, H], outline } = data[kind]
  const pts = outline.map(([u, v]) => [u * W, (1 - v) * H])
  const ax = W / 2
  const mine = pts.filter(([x]) => (x - ax) * side > 0)
  const neck = mine.reduce((a, p) => (p[1] > a[1] ? p : a))
  const top = mine.filter(([, y]) => y >= neck[1] - H * 0.15)
  const tip = top.reduce((a, p) => ((p[0] - ax) * side > (a[0] - ax) * side ? p : a))
  return [tip[0] / W, 1 - tip[1] / H]
}
const dist = (a, b) => Math.hypot(...a.map((c, i) => c - b[i]))
const nearestUv = (list, uv) => list.reduce((a, v) => (dist(v.uv, uv) < dist(a.uv, uv) ? v : a))
const nearest3d = (list, w) => list.reduce((a, v) => (dist(v.w, w) < dist(a.w, w) ? v : a))

const caps = { sleeve_left: [], sleeve_right: [] }
for (const body of ['front', 'back']) for (const side of [-1, 1]) {
  const bv = nearestUv(verts[body], tipOf(body, side))
  const sleeve = bv.w[0] > 0 ? 'sleeve_left' : 'sleeve_right' // sinistra di chi indossa verso +x
  const sv = nearest3d(verts[sleeve], bv.w)
  caps[sleeve].push(sv.uv)
  console.log(body, side > 0 ? 'destra' : 'sinistra', '→', sleeve, sv.uv.map((x) => +x.toFixed(4)), 'scarto', +(dist(sv.w, bv.w) * 1000).toFixed(2), '(unità modello × 1000)')
}
for (const [sleeve, list] of Object.entries(caps)) {
  if (!list.length || !data[sleeve]) continue
  const avg = list[0].map((_, i) => list.reduce((s, uv) => s + uv[i], 0) / list.length)
  data[sleeve].cap = avg.map((x) => Math.round(x * 1e4) / 1e4)
}
fs.writeFileSync(dataPath, src.replace(json, JSON.stringify(all)))
console.log('punti di attacco salvati in', dataPath)
