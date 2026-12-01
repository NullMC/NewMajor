// Facce dello spessore del tessuto (le strisce lungo i bordi dei pezzi esportate da CLO): le loro UV
// puntano a zone a caso del pezzo, quindi lungo le cuciture comparirebbero pezzetti di righe o di
// grafica fuori posto. Ogni loro vertice prende le UV del vertice più vicino della superficie del
// pezzo (la primitiva con più triangoli della stessa mesh): il bordo mostra quello che ha accanto.
// Va eseguito sul modello ottimizzato (dopo piece_uv.mjs e optimize.mjs).
// Uso: node edge_uv.mjs public/models/<modello>.glb [uscita.glb]
// Dipendenze: @gltf-transform/core, @gltf-transform/extensions, meshoptimizer.
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'

const [input, outputArg] = process.argv.slice(2)
const output = outputArg ?? input
await MeshoptDecoder.ready
await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })
const doc = await io.read(input)

for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh()
  const prims = mesh?.listPrimitives().filter((p) => p.getAttribute('TEXCOORD_0') && p.getIndices()) ?? []
  if (!mesh || prims.length < 2 || mesh.getName() === 'trim') continue
  const tris = (p) => p.getIndices().getCount() / 3
  const [main, ...edges] = [...prims].sort((a, b) => tris(b) - tris(a))
  const mPos = main.getAttribute('POSITION'), mUv = main.getAttribute('TEXCOORD_0')
  // griglia spaziale sui vertici della superficie per la ricerca del più vicino
  const pts = [], uvs = []
  for (let i = 0; i < mPos.getCount(); i++) { pts.push(mPos.getElement(i, [])); uvs.push(mUv.getElement(i, [])) }
  const lo = [0, 1, 2].map((d) => Math.min(...pts.map((p) => p[d]))), hi = [0, 1, 2].map((d) => Math.max(...pts.map((p) => p[d])))
  const N = 40, cell = (p) => [0, 1, 2].map((d) => Math.min(N - 1, Math.max(0, Math.floor(((p[d] - lo[d]) / (hi[d] - lo[d] || 1)) * N))))
  const grid = new Map()
  pts.forEach((p, i) => { const k = cell(p).join(','); (grid.get(k) ?? grid.set(k, []).get(k)).push(i) })
  const nearest = (p) => {
    const c = cell(p)
    for (let r = 0; r < N; r++) {
      let best = -1, bd = Infinity
      for (let x = c[0] - r; x <= c[0] + r; x++) for (let y = c[1] - r; y <= c[1] + r; y++) for (let z = c[2] - r; z <= c[2] + r; z++) {
        for (const i of grid.get(`${x},${y},${z}`) ?? []) {
          const d = (pts[i][0] - p[0]) ** 2 + (pts[i][1] - p[1]) ** 2 + (pts[i][2] - p[2]) ** 2
          if (d < bd) { bd = d; best = i }
        }
      }
      if (best >= 0) return best
    }
    return 0
  }
  let changed = 0
  const done = new Set()
  for (const e of edges) {
    const pos = e.getAttribute('POSITION'), uv = e.getAttribute('TEXCOORD_0')
    if (done.has(uv) || uv === mUv) continue
    done.add(uv)
    for (let i = 0; i < uv.getCount(); i++) { uv.setElement(i, uvs[nearest(pos.getElement(i, []))]); changed++ }
  }
  console.log(mesh.getName(), 'vertici del bordo aggiornati', changed)
}
await io.write(output, doc)
console.log('scritto', output)
