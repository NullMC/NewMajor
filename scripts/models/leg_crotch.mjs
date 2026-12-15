// Cavallo dei modelli 3D con le gambe (UV di leg_uv.mjs: t = giro attorno alla gamba, s = altezza, 0 in
// vita e 1 all'orlo): l'altezza s dove il bordo davanti (t = 0) e il bordo dietro (t = 1) del pezzo si
// incontrano, cioè l'inizio dell'interno gamba (stesso criterio di shorts_cut.mjs). La media delle due
// gambe va in LEG_MODEL_CROTCH (src/features/configurator/garment/pieces.ts): il configuratore porta il
// cavallo del modello sul cavallo del cartamodello quando adatta il pezzo alla gamba.
//
// Uso: node leg_crotch.mjs public/models/shorts.glb [altri.glb ...]
// Dipendenze: @gltf-transform/core, @gltf-transform/extensions, @gltf-transform/functions, meshoptimizer.
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dequantize, getBounds, transformMesh } from '@gltf-transform/functions'
import { MeshoptDecoder } from 'meshoptimizer'

await MeshoptDecoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder })

for (const file of process.argv.slice(2)) {
  const doc = await io.read(file)
  await doc.transform(dequantize())
  const root = doc.getRoot()
  for (const n of root.listNodes()) { const m = n.getMesh(); if (m) transformMesh(m, n.getWorldMatrix()) }
  for (const n of root.listNodes()) n.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1])
  const b = getBounds(root.listScenes()[0])
  const H = b.max[1] - b.min[1]
  const out = []
  const found = []
  for (const name of ['leg_left', 'leg_right']) {
    const node = root.listNodes().find((n) => n.getName() === name)
    if (!node) { out.push(`${name}: -`); continue }
    const p = node.getMesh().listPrimitives()[0]
    const pos = p.getAttribute('POSITION'), uv = p.getAttribute('TEXCOORD_0')
    const pts = Array.from({ length: pos.getCount() }, (_, i) => ({ p: pos.getElement(i, []), u: uv.getElement(i, []) }))
    const front = pts.filter((q) => q.u[0] < 0.005), back = pts.filter((q) => q.u[0] > 0.995)
    // distanza tra i due bordi alla quota s, in frazioni dell'altezza del modello
    const gap = (s) => {
      let d = Infinity
      for (const a of front) if (Math.abs(a.u[1] - s) < 0.006) for (const c of back) if (Math.abs(c.u[1] - s) < 0.006) d = Math.min(d, Math.hypot(a.p[0] - c.p[0], a.p[1] - c.p[1], a.p[2] - c.p[2]))
      return d / H
    }
    let crotch = null
    for (let s = 0.2; s < 0.97; s += 0.0025) if (gap(s) < 0.004) { crotch = s; break }
    if (crotch != null) found.push(crotch)
    out.push(`${name}: cavallo s = ${crotch == null ? 'non trovato' : crotch.toFixed(4)}`)
  }
  const mean = found.length ? (found.reduce((a, c) => a + c, 0) / found.length).toFixed(3) : '-'
  console.log(file.split(/[\\/]/).pop(), '|', out.join(' | '), '| media', mean)
}
