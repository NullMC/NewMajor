// Coppia di calzettoni da calcio generata proceduralmente (nessun modello di terzi): per ogni calza un
// tubo dritto con bordo elastico risvoltato, polpaccio appena accennato, tallone e piede con pianta
// piatta e punta arrotondata. Le calze sono viste di fronte (stinco verso +z, piede verso chi guarda),
// affiancate a x = ±PAIR: la grafica del davanti finisce sullo stinco di entrambe.
// Uso: node sock.mjs <out.glb>   poi optimize.mjs (normalizza ad altezza 1) e outlines.mjs
import { Document, NodeIO } from '@gltf-transform/core'

const out = process.argv[2]
// misure in metri (taglia M): gamba dal bordo all'inizio del tallone, raggio della curva del
// tallone, piede dritto, punta
const TOP = 0.5, LEG = 0.40, R = 0.05, FOOT = 0.125, TOE = 0.06
const PAIR = 0.072 // asse di ogni calza dal centro
const ARC = (Math.PI / 2) * R, TOTAL = LEG + ARC + FOOT + TOE
const AROUND = 64
const TOE_OUT = (11 * Math.PI) / 180 // punte leggermente aperte verso l'esterno

const lerp = (a, b, t) => a + (b - a) * t
const smooth = (a, b, t) => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x) }

// curva centrale nel piano (y, z): punto e tangente; scende lungo la gamba, curva in avanti, poi il piede
function spine(s) {
  if (s <= LEG) return { p: [TOP - s, 0], t: [-1, 0] }
  if (s <= LEG + ARC) {
    const a = (s - LEG) / R // 0 → π/2
    const c = [TOP - LEG, R]
    return { p: [c[0] - R * Math.sin(a), c[1] - R * Math.cos(a)], t: [-Math.cos(a), Math.sin(a)] }
  }
  return { p: [TOP - LEG - R, R + (s - LEG - ARC)], t: [0, 1] }
}

// sezione: semiasse rN lungo la normale N (stinco / dorso del piede), rB di lato (x), off = spostamento
// del centro lungo N, flat = quanto è piatta la metà opposta a N (pianta del piede)
function section(s) {
  if (s <= LEG) {
    const k = smooth(0.12, LEG, s)
    let rB = lerp(lerp(0.049, 0.052, smooth(0, 0.12, s)), 0.033, k)
    let rN = lerp(lerp(0.047, 0.053, smooth(0, 0.13, s)), 0.035, k)
    const off = -0.006 * Math.exp(-(((s - 0.13) / 0.07) ** 2)) // polpaccio appena dietro
    // bordo elastico: fascia di 6 cm leggermente più spessa, con un gradino in basso
    const cuff = 0.003 * (1 - smooth(0.055, 0.065, s))
    rB += cuff; rN += cuff
    return { rN, rB, off, flat: 0 }
  }
  if (s <= LEG + ARC) {
    const u = (s - LEG) / ARC
    return { rN: lerp(0.035, 0.036, u) + 0.008 * Math.sin(Math.PI * u), rB: lerp(0.033, 0.039, u), off: -0.008 * Math.sin(Math.PI * u), flat: u }
  }
  const f = s - LEG - ARC
  let rN = lerp(0.036, 0.029, smooth(0, FOOT + TOE, f))
  let rB = lerp(0.039, 0.045, smooth(0, FOOT * 0.8, f))
  if (f > FOOT) { // punta: si chiude con un profilo arrotondato ma non a sfera
    const k = Math.min(1, (f - FOOT) / TOE)
    const c = Math.pow(Math.max(0, 1 - Math.pow(k, 2.6)), 1 / 2.6)
    rN *= lerp(1, c, 0.85); rB *= c
  }
  return { rN, rB, off: 0, flat: 1 }
}

// punto della sezione (angolo th: 0 = verso N, π = verso la pianta/il polpaccio)
function ring(center, n, { rN, rB, off, flat }, scale = 1) {
  const pts = []
  for (let j = 0; j < AROUND; j++) {
    const th = (2 * Math.PI * j) / AROUND
    const c = Math.cos(th), sn = Math.sin(th)
    // metà della pianta: superellisse più squadrata
    const e = c < 0 ? 2 / lerp(2, 3.6, flat) : 1
    const a = off + rN * scale * Math.sign(c) * Math.pow(Math.abs(c), e) * (c < 0 ? lerp(1, 0.85, flat) : 1)
    const b = rB * scale * Math.sign(sn) * Math.pow(Math.abs(sn), e)
    pts.push([b, center[0] + a * n[0], center[1] + a * n[1]]) // x, y, z
  }
  return pts
}

function sock(dx) {
  const rings = []
  const out = Math.sign(dx)
  const top = section(0)
  // risvolto dell'apertura: interno che scende per 4 cm, bordo arrotondato, poi l'esterno
  rings.push(ring([TOP - 0.04, 0], [0, 1], top, 0.9))
  rings.push(ring([TOP - 0.006, 0], [0, 1], top, 0.91))
  rings.push(ring([TOP + 0.003, 0], [0, 1], top, 0.955))
  rings.push(ring([TOP, 0], [0, 1], top, 1))
  const steps = 150
  for (let i = 1; i <= steps; i++) {
    const s = TOTAL * (i / steps)
    const { p, t } = spine(Math.min(s, TOTAL - 1e-5))
    const n = [t[1], -t[0]] // gamba: N = +z (stinco); piede: N = +y (dorso)
    // dalla caviglia in giù il piede ruota attorno all'asse della gamba (punta verso l'esterno)
    const phi = out * TOE_OUT * smooth(LEG - 0.04, LEG + ARC, s)
    const cs = Math.cos(phi), sn = Math.sin(phi)
    rings.push(ring(p, n, section(s)).map(([x, y, z]) => [x * cs + z * sn, y, -x * sn + z * cs]))
  }
  const pos = rings.flat().map(([x, y, z]) => [x + dx, y, z])
  const idx = []
  for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j < AROUND; j++) {
    const a = i * AROUND + j, b = i * AROUND + ((j + 1) % AROUND), c = a + AROUND, d = b + AROUND
    idx.push(a, b, c, b, d, c)
  }
  return { pos, idx }
}

const parts = [sock(-PAIR), sock(PAIR)]
const pos = [], idx = []
for (const p of parts) { const base = pos.length; pos.push(...p.pos); idx.push(...p.idx.map((i) => i + base)) }

// normali dalle facce; verso l'esterno (controllo sul bordo davanti: z > 0)
const nor = pos.map(() => [0, 0, 0])
for (let k = 0; k < idx.length; k += 3) {
  const [a, b, c] = [pos[idx[k]], pos[idx[k + 1]], pos[idx[k + 2]]]
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
  const nn = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
  for (const i of [idx[k], idx[k + 1], idx[k + 2]]) for (let r = 0; r < 3; r++) nor[i][r] += nn[r]
}
const probe = 3 * AROUND + 0 // anello esterno del bordo, angolo 0 = davanti
if (nor[probe][2] < 0) {
  for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]]
  for (const n of nor) { n[0] = -n[0]; n[1] = -n[1]; n[2] = -n[2] }
}
const flatPos = new Float32Array(pos.flat())
const flatNor = new Float32Array(nor.flatMap((n) => { const l = Math.hypot(...n) || 1; return n.map((v) => v / l) }))

const doc = new Document()
const buf = doc.createBuffer()
const prim = doc.createPrimitive()
  .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(flatPos).setBuffer(buf))
  .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(flatNor).setBuffer(buf))
  .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(buf))
doc.createScene().addChild(doc.createNode('socks').setMesh(doc.createMesh('socks').addPrimitive(prim)))
await new NodeIO().write(out, doc)
const ys = pos.map((p) => p[1])
console.log(JSON.stringify({ tris: idx.length / 3, heightM: +(Math.max(...ys) - Math.min(...ys)).toFixed(3) }))
