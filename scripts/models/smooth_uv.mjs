// UV dei pezzi lisce sulla superficie 3D: righe e grafiche dritte, senza seghettature.
//
// Le UV dei pezzi (piece_uv.mjs: il pezzo in piano esportato da CLO; leg_uv.mjs: giro e altezza
// della gamba) dopo la semplificazione della mesh non corrispondono più punto per punto alla
// superficie: tra un triangolo e l'altro la stoffa risulta stirata o compressa in modo diverso e
// una riga dritta del cartamodello diventa seghettata (orlo, spalle, maniche) o ondulata (gambe).
// Qui, per ogni pezzo, il bordo resta dov'è (il contorno del pezzo, cioè le cuciture) e l'interno
// viene ricalcolato come mappa armonica sulla superficie 3D (pesi "mean value" di Floater, sempre
// positivi): la mappa più liscia possibile con quel bordo. Lo script stampa per pezzo quanti
// triangoli cambiano verso rispetto alle UV di partenza (pochi e piccoli, vicino alle cuciture).
//
// Gambe (leg_left, leg_right): l'altezza s di leg_uv.mjs resta (righe orizzontali dritte), si
// ricalcola solo il giro t. Sul bordo i lati davanti e dietro del pezzo (t = 0 e t = 1: cuciture
// centrali e interno gamba) restano fissi; vita e orlo prendono t in proporzione alla lunghezza
// percorsa sul bordo 3D, così il giro attorno alla gamba non si addensa vicino al cavallo.
//
// Va eseguito sul modello ottimizzato; poi edge_uv.mjs (facce dello spessore) sul risultato.
// Uso: node smooth_uv.mjs <in.glb> <out.glb>
// Dipendenze: @gltf-transform/core, @gltf-transform/extensions, @gltf-transform/functions, meshoptimizer.
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import { dequantize, quantize } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'

const PIECES = ['front', 'back', 'sleeve_left', 'sleeve_right', 'leg_left', 'leg_right']
const [input, output] = process.argv.slice(2)
await MeshoptDecoder.ready
await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })
const doc = await io.read(input)
await doc.transform(dequantize())

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const len = (a) => Math.hypot(a[0], a[1], a[2])
const angle = (a, b) => { const c = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (len(a) * len(b) || 1); return Math.acos(Math.max(-1, Math.min(1, c))) }

for (const mesh of doc.getRoot().listMeshes()) {
  const piece = mesh.getName()
  if (!PIECES.includes(piece)) continue
  const prims = mesh.listPrimitives().filter((p) => p.getAttribute('TEXCOORD_0') && p.getIndices())
  if (!prims.length) continue
  const tris = (p) => p.getIndices().getCount() / 3
  const main = [...prims].sort((a, b) => tris(b) - tris(a))[0]
  const posA = main.getAttribute('POSITION'), uvA = main.getAttribute('TEXCOORD_0'), idx = main.getIndices()
  const n = posA.getCount(), T = tris(main)
  const P = Array.from({ length: n }, (_, i) => posA.getElement(i, []))
  const U = Array.from({ length: n }, (_, i) => uvA.getElement(i, []))
  const sideOf = (W) => F.map(([a, b, c]) => Math.sign((W[b][0] - W[a][0]) * (W[c][1] - W[a][1]) - (W[c][0] - W[a][0]) * (W[b][1] - W[a][1])))
  const F = Array.from({ length: T }, (_, t) => [0, 1, 2].map((k) => idx.getScalar(t * 3 + k)))
  const before = sideOf(U)

  // bordo: spigoli con un solo triangolo
  const edgeCount = new Map()
  const ek = (a, b) => (a < b ? `${a},${b}` : `${b},${a}`)
  for (const f of F) for (let k = 0; k < 3; k++) { const e = ek(f[k], f[(k + 1) % 3]); edgeCount.set(e, (edgeCount.get(e) ?? 0) + 1) }
  const onBoundary = new Uint8Array(n)
  const bAdj = new Map()
  for (const [e, c] of edgeCount) if (c === 1) {
    const [a, b] = e.split(',').map(Number)
    onBoundary[a] = onBoundary[b] = 1
    if (!bAdj.has(a)) bAdj.set(a, []); if (!bAdj.has(b)) bAdj.set(b, [])
    bAdj.get(a).push(b); bAdj.get(b).push(a)
  }

  const leg = piece.startsWith('leg_')
  if (leg) relayLegBoundary(P, U, bAdj)

  // pesi mean value: w_ij = (tan(α/2) + tan(β/2)) / |p_i − p_j|, con α e β gli angoli in i dei triangoli sullo spigolo
  const W = Array.from({ length: n }, () => new Map())
  for (const f of F) for (let k = 0; k < 3; k++) {
    const i = f[k], j = f[(k + 1) % 3], o = f[(k + 2) % 3]
    // triangolo (i, j, o): angolo in i tra gli spigoli verso j e verso o vale per lo spigolo ij e per io
    // triangoli degeneri (area nulla, angoli di 180°) darebbero pesi infiniti: angoli limitati
    const lim = (a) => Math.min(Math.PI - 0.05, Math.max(0.01, a))
    const ai = lim(angle(sub(P[j], P[i]), sub(P[o], P[i]))), aj = lim(angle(sub(P[i], P[j]), sub(P[o], P[j])))
    const lij = Math.max(1e-6, len(sub(P[j], P[i])))
    W[i].set(j, (W[i].get(j) ?? 0) + Math.tan(ai / 2) / lij)
    W[j].set(i, (W[j].get(i) ?? 0) + Math.tan(aj / 2) / lij)
  }
  // soluzione iterativa (Gauss–Seidel) partendo dalle UV attuali; il sistema non è simmetrico e il
  // sovrarilassamento può divergere
  const free = [...Array(n).keys()].filter((i) => !onBoundary[i])
  const wl = free.map((i) => [...W[i]]), ws = wl.map((l) => l.reduce((s, [, w]) => s + w, 0))
  let it = 0, delta = 1
  for (; it < 50000 && delta > 1e-9; it++) {
    delta = 0
    for (let q = 0; q < free.length; q++) {
      const i = free[q]
      let su = 0, sv = 0
      for (const [j, w] of wl[q]) { su += w * U[j][0]; sv += w * U[j][1] }
      const nu = su / ws[q], nv = leg ? U[i][1] : sv / ws[q]
      delta = Math.max(delta, Math.abs(nu - U[i][0]), Math.abs(nv - U[i][1]))
      U[i][0] = nu; U[i][1] = nv
    }
  }
  if (U.some((u) => !Number.isFinite(u[0]) || !Number.isFinite(u[1]))) throw new Error(`${piece}: soluzione non valida`)
  // controllo: triangoli che cambiano verso rispetto alle UV di partenza (gli strati interni del
  // tessuto, già rivolti al contrario in partenza, non contano)
  const after = sideOf(U)
  const flipped = after.filter((x, t) => x && before[t] && x !== before[t]).length
  const out = new Float32Array(n * 2)
  U.forEach((u, i) => { out[i * 2] = u[0]; out[i * 2 + 1] = u[1] })
  main.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(out).setBuffer(doc.getRoot().listBuffers()[0]))
  console.log(piece, 'vertici', n, 'liberi', free.length, 'iterazioni', it, 'triangoli capovolti', flipped)
}

/**
 * Bordo della gamba: i vertici a t ≈ 0 o t ≈ 1 (lati davanti e dietro del pezzo) restano dove sono;
 * sui tratti di vita e orlo tra un lato e l'altro t va in proporzione alla lunghezza 3D percorsa.
 */
function relayLegBoundary(P, U, bAdj) {
  const side = (i) => (U[i][0] < 0.02 ? 0 : U[i][0] > 0.98 ? 1 : -1)
  const seen = new Set()
  for (const start of bAdj.keys()) {
    if (seen.has(start)) continue
    // percorre il giro del bordo
    const loop = [start]
    seen.add(start)
    let prev = -1, cur = start
    for (;;) {
      const next = bAdj.get(cur).find((x) => x !== prev && (!seen.has(x) || (x === start && loop.length > 2)))
      if (next == null || next === start) break
      loop.push(next); seen.add(next); prev = cur; cur = next
    }
    // tratti consecutivi lontani dai lati: vita o orlo
    const m = loop.length
    const s0 = loop.findIndex((i) => side(i) >= 0)
    if (s0 < 0) continue
    for (let k = 0; k < m;) {
      const a = loop[(s0 + k) % m]
      if (side(a) < 0) { k++; continue }
      // da un vertice sul lato, avanza finché non si torna su un lato
      let e = k + 1
      while (e < m && side(loop[(s0 + e) % m]) < 0) e++
      if (e - k > 1) {
        const run = []
        for (let q = k; q <= e; q++) run.push(loop[(s0 + q) % m])
        const ta = U[run[0]][0], tb = U[run[run.length - 1]][0]
        if (Math.abs(ta - tb) > 0.5) {
          const acc = [0]
          for (let q = 1; q < run.length; q++) acc.push(acc[q - 1] + len(sub(P[run[q]], P[run[q - 1]])))
          const L = acc[acc.length - 1] || 1
          for (let q = 1; q < run.length - 1; q++) U[run[q]][0] = Math.round(ta) + (Math.round(tb) - Math.round(ta)) * (acc[q] / L)
        } else for (const i of run) U[i][0] = Math.round(ta) // breve tratto staccato da un lato: resta sul lato
      }
      k = e
    }
    // i vertici dei lati esattamente su t = 0 o t = 1: niente seghettature lungo l'interno gamba
    for (const i of loop) if (side(i) >= 0) U[i][0] = side(i)
  }
}

await doc.transform(quantize())
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
await io.write(output, doc)
console.log('scritto', output)
