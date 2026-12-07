// Taglia un capo a una quota y (modello alto 1): via i triangoli sotto, i vertici rimasti sotto la quota portati sulla quota (orlo dritto).
// Uso: node cut.mjs <in.glb> <out.glb> <cutY>
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import { transformMesh, dequantize } from '@gltf-transform/functions'
await MeshoptDecoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
const [input, output, cutArg] = process.argv.slice(2)
const cut = Number(cutArg)
const doc = await io.read(input)
await doc.transform(dequantize()) // i modelli ottimizzati sono quantizzati: trasformarli in interi azzererebbe le normali
const root = doc.getRoot()
for (const n of root.listNodes()) { const m = n.getMesh(); if (m) transformMesh(m, n.getWorldMatrix()) }
for (const n of root.listNodes()) n.setTranslation([0,0,0]).setRotation([0,0,0,1]).setScale([1,1,1])
let kept = 0, dropped = 0
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) {
  const pos = p.getAttribute('POSITION'), idx = p.getIndices()
  const keep = []
  for (let i = 0; i < idx.getCount(); i += 3) {
    const ids = [idx.getScalar(i), idx.getScalar(i+1), idx.getScalar(i+2)]
    const cy = ids.reduce((s, j) => s + pos.getElement(j, [])[1], 0) / 3
    if (cy < cut) { dropped++; continue }
    kept++; keep.push(...ids)
  }
  idx.setArray(new Uint32Array(keep))
  for (const j of new Set(keep)) { const v = pos.getElement(j, []); if (v[1] < cut) { v[1] = cut; pos.setElement(j, v) } }
}
for (const e of root.listExtensionsUsed()) if (e.extensionName === 'EXT_meshopt_compression') e.dispose()
await io.write(output, doc)
console.log(JSON.stringify({ kept, dropped }))
