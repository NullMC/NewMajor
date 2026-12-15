// Maglia con manichine 3D (sagoma `cap_sleeve`, volley femminile) ricavata dal modello della maglia e
// ritagliata sulla dima: scollo a V davanti e rotondo dietro, maniche corte fino alla manichina.
//
// Come la canotta (tank_cut.mjs) il modello della maglia (jersey.glb) viene portato sui pezzi della dima
// con la stessa corrispondenza del configuratore. Davanti e dietro: si toglie quello che cade oltre lo
// scollo della dima; spalle, giromanica, fianchi e orlo restano quelli del modello, così le maniche
// restano cucite al loro posto. Maniche: la manichina della dima (testa della manica, orlo che va da
// un'ascella all'altra, senza cucitura sotto il braccio) corrisponde alla testa della manica del modello,
// dalla cima all'altezza dell'ascella; la manica viene tagliata lungo l'orlo della dima e le sue UV
// vengono riportate su tutto il pezzo (0..1), così nel configuratore la manichina della dima copre la
// manica ritagliata. Colletto tolto; lungo i nuovi bordi lo spessore del tessuto.
// Il modello viene anche stretto in larghezza e profondità (SLIM) quanto la dima è più stretta della
// maglia (rapporto larghezza/altezza dei pezzi davanti e dietro).
// I pezzi ritagliati (UV del modello) vanno in pieceModels.ts sotto `cap_sleeve`.
//
// Uso: node cap_sleeve_cut.mjs public/models/jersey.glb src/features/configurator/garment/pieceModels.ts <dima.json> public/models/cap_sleeve.glb
//   dima.json: { "front": [[x, y], ...], "back": [...], "sleeve": [...] } contorni della dima in mm, y verso
//   l'alto (come pattern_pieces.outline). REFINE=0,0 (predefinito) come tank_cut.mjs; SLIM per forzare la
//   scala orizzontale (predefinita: calcolata dalla dima).
// Dipendenze: @gltf-transform/core, @gltf-transform/extensions, @gltf-transform/functions, meshoptimizer.
import fs from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import { dequantize, prune, quantize } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
import { addCutStrips, bounds, compact, cut, fabricThickness, knots, modelOutline, norm, pieceOutline, readPrim, refine, sdf, seamRemap, writePrim } from './cut_lib.mjs'

const [input, piecesTs, dimaJson, output] = process.argv.slice(2)
const REFINE = (process.env.REFINE ?? '0,0').split(',').filter(Boolean).map(Number)
await MeshoptDecoder.ready
await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })
const doc = await io.read(input)
await doc.transform(dequantize())

const src = fs.readFileSync(piecesTs, 'utf8')
const json = src.match(/= (\{[\s\S]*\})\n/)[1]
const ALL = JSON.parse(json)
const MODEL = ALL.tshirt
const DIMA = JSON.parse(fs.readFileSync(dimaJson, 'utf8'))
const r = (p) => p.map((x) => Math.round(x)).join(',')

// --- davanti e dietro: corrispondenza come nel configuratore, si toglie solo lo scollo ----------------
function bodyMapping(kind) {
  const outline = DIMA[kind], pb = bounds(outline)
  const from = knots(modelOutline(MODEL[kind])), to = knots(outline)
  if (!from || !to) throw new Error(`ascella/orlo non trovati (${kind})`)
  const remap = seamRemap(from, to)
  console.log(kind, 'ascella e orlo: modello', from.map((x) => x.toFixed(3)).join(' '), '→ dima', to.map((x) => x.toFixed(3)).join(' '))
  return (u, v) => [pb.minX + u * pb.width, pb.maxY - remap(v) * pb.height]
}

/** Regione da tenere: tutto, meno lo scollo della dima (dal collo di un lato a quello dell'altro, aperto verso l'alto). */
function neckKeep(kind) {
  const o = DIMA[kind], n = o.length, b = bounds(o), cx = b.minX + b.width / 2, E = 400
  const top = (side) => o.reduce((best, p, i) => ((p[0] - cx) * side > 0 && (best < 0 || p[1] > o[best][1] || (p[1] === o[best][1] && Math.abs(p[0] - cx) < Math.abs(o[best][0] - cx))) ? i : best), -1)
  const hr = top(1), hl = top(-1)
  // scollo: il tratto tra i due colli che passa per il punto più basso vicino al centro
  const walk = (dir) => { const out = [o[hr]]; for (let k = hr; k !== hl;) { k = (k + dir + n) % n; out.push(o[k]) } return out }
  const paths = [walk(1), walk(-1)]
  const neck = paths.reduce((a, p) => (p.length < a.length ? p : a))
  console.log(kind, 'dima: collo', r(o[hl]), r(o[hr]), '| fondo scollo', r(neck.reduce((a, p) => (p[1] < a[1] ? p : a))))
  return [
    [b.minX - E, b.minY - E], [b.maxX + E, b.minY - E], [b.maxX + E, b.maxY + E], [o[hr][0], b.maxY + E],
    ...neck, [o[hl][0], b.maxY + E], [b.minX - E, b.maxY + E],
  ]
}

// --- maniche: la manichina della dima sulla testa della manica del modello ----------------------------
const SLEEVE = DIMA.sleeve
const sb = bounds(SLEEVE)
/** Orlo della manichina: il tratto del contorno tra i due angoli (punti più esterni) che passa in basso. */
function sleeveHem() {
  const o = SLEEVE, n = o.length
  const li = o.reduce((a, p, i) => (p[0] < o[a][0] ? i : a), 0), ri = o.reduce((a, p, i) => (p[0] > o[a][0] ? i : a), 0)
  const walk = (dir) => { const out = [o[li]]; for (let k = li; k !== ri;) { k = (k + dir + n) % n; out.push(o[k]) } return out }
  const mean = (p) => p.reduce((s, q) => s + q[1], 0) / p.length
  const [a, c] = [walk(1), walk(-1)]
  return mean(a) < mean(c) ? a : c
}
const hem = sleeveHem()
function sleeveKeep() {
  const E = 400, L = hem[0], R = hem[hem.length - 1]
  return [...hem, [R[0] + E, R[1]], [sb.maxX + E, sb.maxY + E], [sb.minX - E, sb.maxY + E], [L[0] - E, L[1]]]
}
function sleeveMapping(kind) {
  const k = knots(modelOutline(MODEL[kind]))
  if (!k) throw new Error(`ascella non trovata (${kind})`)
  const vU = k[0]
  console.log(kind, 'ascella del modello a v', vU.toFixed(3), '| manichina', Math.round(sb.width), 'x', Math.round(sb.height), 'mm, orlo da', r(hem[0]), 'a', r(hem[hem.length - 1]))
  return (u, v) => [sb.minX + u * sb.width, sb.maxY - (v / vU) * sb.height]
}

// --- lavorazione ---------------------------------------------------------------------------------
const nodes = doc.getRoot().listNodes()
for (const node of nodes) if (node.getName() === 'trim') node.dispose()
const byTris = (node) => [...node.getMesh().listPrimitives()].sort((a, b) => b.getIndices().getCount() - a.getIndices().getCount())
const find = (name) => nodes.find((n) => n.getName() === name)

const pieces = {}
const sleeveUv = {}
for (const kind of ['front', 'back', 'sleeve_left', 'sleeve_right']) {
  const sleeve = kind.startsWith('sleeve')
  const toPattern = sleeve ? sleeveMapping(kind) : bodyMapping(kind)
  const dist = sdf(sleeve ? sleeveKeep() : neckKeep(kind))
  const outerNode = find(kind), innerNode = find(`${kind}_inner`)
  const thick = fabricThickness(outerNode, innerNode, byTris)
  for (const node of [outerNode, innerNode]) {
    const [surfacePrim, edgePrim] = byTris(node)
    const m = readPrim(surfacePrim)
    const before = m.idx.length / 3
    const d = m.uv.map(([u, v]) => dist(toPattern(u, v)))
    for (const rr of REFINE) { refine(m, d, rr); d.forEach((x, i) => { if (x == null) d[i] = dist(toPattern(...m.uv[i])) }) }
    const onCut = cut(m, d)
    const c = compact(m)
    writePrim(surfacePrim, c)
    let note = ''
    if (node === outerNode) {
      const e = readPrim(edgePrim)
      cut(e, e.uv.map(([u, v]) => dist(toPattern(u, v))))
      const ec = compact(e)
      const added = addCutStrips(c, onCut, ec, thick / node.getScale()[0])
      writePrim(edgePrim, ec)
      note = `, spessore ${added} lati`
      const outline = pieceOutline(c, MODEL[kind].mm)
      if (sleeve) {
        // UV della manica ritagliata riportate su 0..1: il pezzo del modello è ora solo la testa
        const us = c.uv.map((p) => p[0]), vs = c.uv.map((p) => p[1])
        sleeveUv[kind] = { u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) }
      }
      pieces[kind] = { mm: MODEL[kind].mm, outline, ...(MODEL[kind].cap ? { cap: MODEL[kind].cap } : {}) }
    } else if (edgePrim) {
      edgePrim.dispose()
    }
    const { pieceRows, ...extras } = node.getMesh().getExtras() ?? {}
    node.getMesh().setExtras(extras)
    console.log(`${node.getName()}: ${before} → ${c.idx.length / 3} triangoli${note}`)
  }
}

// UV delle maniche (superficie, bordi e strato interno) riportate su 0..1; pezzo del modello in proporzione
for (const kind of ['sleeve_left', 'sleeve_right']) {
  const { u0, u1, v0, v1 } = sleeveUv[kind]
  // (lo strato interno e i bordi possono sbordare di poco: restano entro 0..1)
  const clamp = (x) => Math.min(1, Math.max(0, x))
  const fu = (u) => clamp((u - u0) / (u1 - u0)), fv = (v) => clamp((v - v0) / (v1 - v0))
  for (const node of [find(kind), find(`${kind}_inner`)]) for (const prim of node.getMesh().listPrimitives()) {
    const uv = prim.getAttribute('TEXCOORD_0')
    const arr = uv.getArray()
    for (let i = 0; i < arr.length; i += 2) { arr[i] = fu(arr[i]); arr[i + 1] = fv(arr[i + 1]) }
    uv.setArray(arr)
  }
  const p = pieces[kind], [W, H] = p.mm
  const round = (x) => Math.round(x * 1e4) / 1e4
  p.mm = [Math.round(W * (u1 - u0) * 10) / 10, Math.round(H * (v1 - v0) * 10) / 10]
  p.outline = p.outline.map(([u, v]) => [round(fu(u)), round(fv(v))])
  if (p.cap) p.cap = [round(fu(p.cap[0])), round(fv(p.cap[1]))]
  console.log(kind, 'manica ritagliata', p.mm.join(' x '), 'mm (UV', [u0, u1, v0, v1].map((x) => x.toFixed(3)).join(' '), ')',
    '| ascella/orlo modello', JSON.stringify(knots(modelOutline(p))), 'dima', JSON.stringify(knots(SLEEVE)))
}
for (const kind of ['front', 'back']) console.log(kind, 'ascella e orlo del pezzo ritagliato', knots(modelOutline(pieces[kind]))?.map((x) => x.toFixed(3)).join(' '))

// più stretta in larghezza e profondità quanto la dima rispetto alla maglia
const ratio = (kind) => { const b = bounds(DIMA[kind]); return (b.width / b.height) / (MODEL[kind].mm[0] / MODEL[kind].mm[1]) }
const SLIM = Number(process.env.SLIM ?? ((ratio('front') + ratio('back')) / 2).toFixed(3))
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh()
  if (!mesh) continue
  const s = node.getScale(), t = node.getTranslation()
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION'), nor = prim.getAttribute('NORMAL')
    const pa = pos.getArray()
    for (let i = 0; i < pa.length; i += 3) for (const k of [0, 2]) pa[i + k] = ((pa[i + k] * s[k] + t[k]) * SLIM - t[k]) / s[k]
    pos.setArray(pa)
    if (nor) {
      const na = nor.getArray()
      for (let i = 0; i < na.length; i += 3) { const v = norm([na[i] / SLIM, na[i + 1], na[i + 2] / SLIM]); na[i] = v[0]; na[i + 1] = v[1]; na[i + 2] = v[2] }
      nor.setArray(na)
    }
  }
}
console.log('larghezza e profondità ×', SLIM)

await doc.transform(prune({ keepAttributes: true }), quantize())
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
await io.write(output, doc)
ALL.cap_sleeve = pieces
fs.writeFileSync(piecesTs, src.replace(json, JSON.stringify(ALL)))
console.log('scritto', output, fs.statSync(output).size, 'byte; pezzi del modello in', piecesTs)
