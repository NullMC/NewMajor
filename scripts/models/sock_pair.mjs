// Coppia di calzettoni da calcio dal modello "Socks White" (ym052411, CC BY): la calza originale è
// alta fino a metà polpaccio; qui si allunga solo il tubo della gamba (piede, caviglia e bordo
// elastico restano com'erano), con un polpaccio appena accennato, e si affianca la calza
// specchiata per l'altro piede. La calza originale (punta verso +x) è la sinistra: va a x > 0.
// Uso: node sock_pair.mjs <socks_white.glb> <coppia.glb>, poi
//   SIMPLIFY_ERROR=0.002 node optimize.mjs <coppia.glb> <s.glb> 0.09 "Socks White, ym052411, CC BY 4.0"
//   node orient_normals.mjs <s.glb> <o.glb>
//   node optimize.mjs <o.glb> public/models/socks.glb 1 "Socks White, ym052411, CC BY 4.0"
// e infine outlines.mjs (sagoma e distanza tra le calze).
import { Document, NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dequantize } from '@gltf-transform/functions'
import { MeshoptDecoder } from 'meshoptimizer'

await MeshoptDecoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
const [input, output] = process.argv.slice(2)
const doc = await io.read(input)
await doc.transform(dequantize())

// quote del modello originale (unità del file, ~mm): il tubo da allungare sta tra la caviglia e il bordo
const Y0 = 150, Y1 = 270 // tratto allungato
const TARGET = 490 // altezza finale della calza (mm, taglia M)
const CALF = 0.18 // polpaccio: aumento del raggio (pieno dietro, metà davanti)
const GAP = 22 // spazio tra le due gambe
const SMALL = 300 // pezzi più piccoli (triangoli) scartati
const KEEP_SMALL = ['Object_11'] // bordo superiore dell'apertura

let P = [], N = []
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh()
  if (!mesh) continue
  // via scritte ed etichette (pezzi piccoli sopra il tessuto), che con la grafica proiettata
  // resterebbero come macchie; i gommini antiscivolo restano perché sotto il tessuto è forato
  const tris = mesh.listPrimitives().reduce((t, p) => t + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0)
  if (tris < SMALL && !KEEP_SMALL.includes(node.getName())) continue
  const m = node.getWorldMatrix()
  const nm = m // solo rotazioni/scala uniformi nel file: la normale si trasforma come la direzione
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION'), nor = prim.getAttribute('NORMAL'), idx = prim.getIndices()
    const cnt = idx ? idx.getCount() : pos.getCount()
    for (let i = 0; i < cnt; i++) {
      const j = idx ? idx.getScalar(i) : i
      const [x, y, z] = pos.getElement(j, [0, 0, 0])
      P.push([m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]])
      const [a, b, c] = nor ? nor.getElement(j, [0, 0, 0]) : [0, 0, 0]
      N.push([nm[0] * a + nm[4] * b + nm[8] * c, nm[1] * a + nm[5] * b + nm[9] * c, nm[2] * a + nm[6] * b + nm[10] * c])
    }
  }
}

// Solo lo strato esterno: il modello è fatto di pannelli con fodera, rinforzi e gommini interni che,
// semplificati, bucherebbero la superficie. Restano i triangoli visti dall'esterno da almeno una di
// ~50 direzioni (di lato e da sotto, non dall'alto: dall'apertura si vedrebbe l'interno).
{
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]
  for (const p of P) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], p[a]); mx[a] = Math.max(mx[a], p[a]) }
  const c = mn.map((v, a) => (v + mx[a]) / 2), half = Math.max(...mx.map((v, a) => v - mn[a])) * 0.55
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l) }
  const S = 800, nT = P.length / 3, seen = new Uint8Array(nT)
  const dirs = [[0, -1, 0]]
  for (let k = 0; k < 16; k++) for (const el of [-0.7, -0.35, 0, 0.25]) { const th = (k / 16) * 2 * Math.PI, r = Math.cos(Math.asin(el)); dirs.push([r * Math.sin(th), el, r * Math.cos(th)]) }
  for (const d of dirs) {
    const up = Math.abs(d[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0]
    const r = norm(cross(up, d)), u = cross(d, r)
    const zb = new Float32Array(S * S).fill(-Infinity), id = new Int32Array(S * S).fill(-1)
    for (let ti = 0; ti < nT; ti++) {
      const Q = [0, 1, 2].map((q) => { const p = P[ti * 3 + q], v = [p[0] - c[0], p[1] - c[1], p[2] - c[2]]; return [(dot(v, r) / half + 1) / 2 * S, (1 - dot(v, u) / half) / 2 * S, dot(v, d)] })
      const den = (Q[1][1] - Q[2][1]) * (Q[0][0] - Q[2][0]) + (Q[2][0] - Q[1][0]) * (Q[0][1] - Q[2][1])
      if (!den) continue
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
    }
    for (const ti of id) if (ti >= 0) seen[ti] = 1
  }
  const P2 = [], N2 = []
  for (let ti = 0; ti < nT; ti++) if (seen[ti]) for (let q = 0; q < 3; q++) { P2.push(P[ti * 3 + q]); N2.push(N[ti * 3 + q]) }
  console.error(`strato esterno: ${P2.length / 3} di ${nT} triangoli`)
  P = P2; N = N2
}

let minY = Infinity, maxY = -Infinity
for (const p of P) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]) }
const H = maxY - minY
const k = 1 + (TARGET - H) / (Y1 - Y0)

// asse della gamba: centro di ogni fetta orizzontale (estremi in x e z) tra Y0 e il bordo
const axisAt = (() => {
  const S = 24, slices = []
  for (let s = 0; s <= S; s++) {
    const y = Y0 + ((maxY - 5 - Y0) * s) / S
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
    for (const p of P) if (Math.abs(p[1] - y) < 3) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]) }
    slices.push({ y, x: (x0 + x1) / 2, z: (z0 + z1) / 2 })
  }
  return (y) => {
    if (y <= slices[0].y) return slices[0]
    for (let i = 1; i < slices.length; i++) if (y <= slices[i].y) {
      const a = slices[i - 1], b = slices[i], t = (y - a.y) / (b.y - a.y)
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }
    }
    return slices.at(-1)
  }
})()
const legAxis = axisAt(Y0)

const out = []
for (let i = 0; i < P.length; i++) {
  let [x, y, z] = P[i]
  let [nx, ny, nz] = N[i]
  if (y > Y0) {
    const yy = Math.min(y, Y1)
    const t = (yy - Y0) / (Y1 - Y0)
    // polpaccio: rigonfiamento dietro (z < asse), massimo a 2/3 del tratto allungato
    const bump = Math.exp(-(((t - 0.62) / 0.24) ** 2))
    const ax = axisAt(y)
    const dz = z - ax.z, dx = x - ax.x
    const sz = 1 + (dz < 0 ? CALF : CALF * 0.5) * bump, sx = 1 + CALF * 0.7 * bump
    // gamba dritta: l'asse in x resta quello della caviglia (l'originale pende di lato)
    x = legAxis.x + dx * sx; z = ax.z + dz * sz
    y = y <= Y1 ? Y0 + (y - Y0) * k : y + (Y1 - Y0) * (k - 1)
    if (y <= Y0 + (Y1 - Y0) * k) ny /= k
  }
  out.push([[x - legAxis.x, y - minY, z - legAxis.z], [nx, ny, nz]])
}

// coppia: sinistra a x > 0, destra specchiata (x → -x, ordine dei vertici invertito)
let halfW = 0
for (const [p] of out) if (p[1] > 250) halfW = Math.max(halfW, Math.abs(p[0]))
const D = halfW + GAP / 2
const pos = [], nor = []
for (const [p, n] of out) { pos.push(p[0] + D, p[1], p[2]); nor.push(...n) }
for (let i = 0; i < out.length; i += 3) for (const j of [i, i + 2, i + 1]) { const [p, n] = out[j]; pos.push(-p[0] - D, p[1], p[2]); nor.push(-n[0], n[1], n[2]) }
for (let i = 0; i < nor.length; i += 3) { const l = Math.hypot(nor[i], nor[i + 1], nor[i + 2]) || 1; nor[i] /= l; nor[i + 1] /= l; nor[i + 2] /= l }

const outDoc = new Document()
const buf = outDoc.createBuffer()
const n = pos.length / 3
const prim = outDoc.createPrimitive()
  .setAttribute('POSITION', outDoc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buf))
  .setAttribute('NORMAL', outDoc.createAccessor().setType('VEC3').setArray(new Float32Array(nor)).setBuffer(buf))
  .setIndices(outDoc.createAccessor().setType('SCALAR').setArray(Uint32Array.from({ length: n }, (_, i) => i)).setBuffer(buf))
outDoc.createScene().addChild(outDoc.createNode('socks').setMesh(outDoc.createMesh('socks').addPrimitive(prim)))
await new NodeIO().write(output, outDoc)
console.log(JSON.stringify({ tris: n / 3, origHeight: +H.toFixed(1), stretch: +k.toFixed(3), halfWidth: +halfW.toFixed(1), axisOffset: +D.toFixed(1) }))
