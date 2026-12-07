// Calzettone procedurale: tubo che scende lungo la gamba, curva del tallone e piede con punta arrotondata.
// Vista frontale = profilo laterale (punta verso +x), così la sagoma 2D è quella di una calza.
// Uso: node sock.mjs <out.glb>
import { Document, NodeIO } from '@gltf-transform/core'
const out = process.argv[2]
const LEG = 0.40, R = 0.065, FOOT = 0.125, TOE = 0.055
const ARC = (Math.PI / 2) * R, TOTAL = LEG + ARC + FOOT + TOE
const top = [0, 0.52]
const smooth = (a, b, t) => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x) }
const lerp = (a, b, t) => a + (b - a) * t
// curva centrale: punto e tangente nel piano xy
function spine(s) {
  if (s <= LEG) return { p: [top[0], top[1] - s], t: [0, -1] }
  if (s <= LEG + ARC) {
    const a = Math.PI + (s - LEG) / R, c = [top[0] + R, top[1] - LEG]
    return { p: [c[0] + R * Math.cos(a), c[1] + R * Math.sin(a)], t: [-Math.sin(a), Math.cos(a)] }
  }
  const e = [top[0] + R, top[1] - LEG - R]
  return { p: [e[0] + (s - LEG - ARC), e[1]], t: [1, 0] }
}
// semiassi della sezione: rN nel piano (stinco/collo del piede ↔ polpaccio/tallone/pianta), rB di lato (z); off = spostamento del centro lungo N
function section(s) {
  let rN, rB, off = 0
  if (s <= LEG) {
    const calf = Math.exp(-(((s - 0.14) / 0.08) ** 2))
    rN = lerp(lerp(0.050, 0.036, smooth(0.10, LEG, s)), 0.062, calf * 0.9)
    rB = lerp(lerp(0.047, 0.032, smooth(0.10, LEG, s)), 0.053, calf * 0.9)
    off = -0.014 * calf
    // bordo superiore appena più stretto (elastico)
    const cuff = 1 - 0.04 * (1 - smooth(0, 0.03, s)); rN *= cuff; rB *= cuff
  } else if (s <= LEG + ARC) {
    const u = (s - LEG) / ARC
    rN = lerp(0.036, 0.040, u) + 0.010 * Math.sin(Math.PI * u)
    rB = lerp(0.032, 0.038, u)
    off = -0.010 * Math.sin(Math.PI * u) // tallone
  } else {
    const f = s - LEG - ARC
    rN = lerp(0.040, 0.034, Math.min(1, f / FOOT))
    rB = lerp(0.038, 0.045, smooth(0, FOOT, f))
    if (f > FOOT) { const k = Math.min(1, (f - FOOT) / TOE); const c = Math.sqrt(Math.max(0, 1 - k * k)); rN *= c; rB *= c }
  }
  return { rN, rB, off }
}
const AROUND = 48, ALONG = 150
const pos = [], idx = []
for (let i = 0; i <= ALONG; i++) {
  const s = TOTAL * (i / ALONG) ** 1 // campioni uniformi
  const { p, t } = spine(Math.min(s, TOTAL - 1e-5))
  const n = [-t[1], t[0]]
  const { rN, rB, off } = section(s)
  for (let j = 0; j < AROUND; j++) {
    const th = (2 * Math.PI * j) / AROUND
    const a = off + rN * Math.cos(th), b = rB * Math.sin(th)
    pos.push(p[0] + a * n[0], p[1] + a * n[1], b)
  }
}
for (let i = 0; i < ALONG; i++) for (let j = 0; j < AROUND; j++) {
  const a = i * AROUND + j, b = i * AROUND + ((j + 1) % AROUND), c = a + AROUND, d = b + AROUND
  idx.push(a, c, b, b, c, d)
}
// normali (somma delle facce)
const nor = new Float32Array(pos.length)
for (let k = 0; k < idx.length; k += 3) {
  const [a, b, c] = [idx[k], idx[k + 1], idx[k + 2]].map((v) => v * 3)
  const u = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], v = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]]
  const nn = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
  for (const o of [a, b, c]) for (let r = 0; r < 3; r++) nor[o + r] += nn[r]
}
for (let k = 0; k < nor.length; k += 3) { const l = Math.hypot(nor[k], nor[k + 1], nor[k + 2]) || 1; nor[k] /= l; nor[k + 1] /= l; nor[k + 2] /= l }
// punta: le normali dell'ultimo anello (raggio 0) puntano in avanti
const last = ALONG * AROUND * 3
for (let j = 0; j < AROUND; j++) { nor[last + j * 3] = 1; nor[last + j * 3 + 1] = 0; nor[last + j * 3 + 2] = 0 }
const doc = new Document()
const buf = doc.createBuffer()
const prim = doc.createPrimitive()
  .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buf))
  .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(nor).setBuffer(buf))
  .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(buf))
const mesh = doc.createMesh('sock').addPrimitive(prim)
doc.createScene().addChild(doc.createNode('sock').setMesh(mesh))
await new NodeIO().write(out, doc)
console.log(JSON.stringify({ verts: pos.length / 3, tris: idx.length / 3, height: 0.52 - (top[1] - LEG - R - 0.04) }))
