// Canotta 3D (sagoma `tank`) ricavata dal modello della maglia e ritagliata sulla dima della canotta.
//
// Il modello della maglia (jersey.glb, pezzi CLO con le UV di ogni pezzo, vedi piece_uv.mjs) viene
// portato sul davanti e sul dietro della dima con la stessa corrispondenza del configuratore
// (fitTable in garment/pieces.ts): larghezza in proporzione, altezza con ascella e orlo sulla
// cucitura allineati (seamRemap). Quello che sul cartamodello cade fuori da scollo e giromanica viene
// tolto, tagliando i triangoli lungo la linea; spalle, fianchi e orlo restano quelli del modello
// (le cuciture con l'altro pezzo). Maniche e colletto vengono tolti; lungo i nuovi bordi si aggiunge
// lo spessore del tessuto (nella primitiva dei bordi del pezzo, con le UV della superficie accanto).
// Il contorno dei pezzi ritagliati (UV del modello) va in pieceModels.ts sotto `tank`: serve alle
// fasce sulle cuciture del modello e all'allineamento di ascella e orlo.
//
// Uso: node tank_cut.mjs public/models/jersey.glb src/features/configurator/garment/pieceModels.ts <dima.json> public/models/tank.glb
//   dima.json: { "front": [[x, y], ...], "back": [[x, y], ...] } contorni della dima in mm, y verso
//   l'alto (come pattern_pieces.outline). REFINE=0,0 (predefinito): due suddivisioni dei triangoli
//   attraversati dal taglio, per una linea liscia.
// Dipendenze: @gltf-transform/core, @gltf-transform/extensions, @gltf-transform/functions, meshoptimizer.
import fs from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import { dequantize, prune, quantize } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'
import { addCutStrips, bounds, compact, cut, fabricThickness, knots, modelOutline, pieceOutline, readPrim, refine, sdf, seamRemap, seamSides, writePrim } from './cut_lib.mjs'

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


// --- corrispondenza modello → dima ---------------------------------------------------------------
function mapping(kind) {
  const outline = DIMA[kind], pb = bounds(outline)
  const from = knots(modelOutline(MODEL[kind])), to = knots(outline)
  if (!from || !to) throw new Error(`ascella/orlo non trovati (${kind})`)
  const remap = seamRemap(from, to)
  console.log(kind, 'ascella e orlo: modello', from.map((x) => x.toFixed(3)).join(' '), '→ dima', to.map((x) => x.toFixed(3)).join(' '))
  return (u, v) => [pb.minX + u * pb.width, pb.maxY - remap(v) * pb.height]
}

// --- regione da tenere: la dima, aperta oltre spalle, fianchi e orlo -------------------------------
// Si tolgono solo scollo e giromanica: dal collo (punto più alto di ogni lato) lungo lo scollo, e
// dall'estremo della spalla lungo il giromanica fino all'ascella.
function keepPolygon(kind) {
  const o = DIMA[kind], n = o.length, b = bounds(o), cx = b.minX + b.width / 2, E = 400
  const top = (side) => o.reduce((best, p, i) => ((p[0] - cx) * side > 0 && (best < 0 || p[1] > o[best][1]) ? i : best), -1)
  const hps = { [-1]: top(-1), [1]: top(1) }
  // spalla: il vertice accanto al collo più lontano dal centro
  const shoulder = (side) => {
    const i = hps[side], a = (i + 1) % n, c = (i - 1 + n) % n
    return (o[a][0] - cx) * side > (o[c][0] - cx) * side ? a : c
  }
  const sp = { [-1]: shoulder(-1), [1]: shoulder(1) }
  const sides = seamSides(o)
  const idx = (p) => (p ? o.findIndex((q) => q[0] === p[0] && q[1] === p[1]) : -1)
  const ap = { [-1]: idx(sides.find((s) => s.side < 0)?.underarm), [1]: idx(sides.find((s) => s.side > 0)?.underarm) }
  if ([hps[-1], hps[1], sp[-1], sp[1], ap[-1], ap[1]].some((i) => i < 0)) throw new Error(`punti della dima non trovati (${kind})`)
  // tratto del contorno da i a j nel verso che non passa per `avoid`
  const walk = (i, j, avoid) => {
    for (const dir of [1, -1]) {
      const out = [o[i]]
      let k = i, bad = false
      while (k !== j) { k = (k + dir + n) % n; if (avoid.includes(k)) { bad = true; break } out.push(o[k]) }
      if (!bad) return out
    }
    throw new Error('tratto non trovato')
  }
  const neck = walk(hps[1], hps[-1], [sp[1], sp[-1]])
  const armR = walk(ap[1], sp[1], [hps[1], hps[-1]])
  const armL = walk(sp[-1], ap[-1], [hps[1], hps[-1]])
  const r = (p) => p.map((x) => Math.round(x)).join(',')
  console.log(kind, 'dima: collo', r(o[hps[-1]]), r(o[hps[1]]), '| spalla', r(o[sp[-1]]), r(o[sp[1]]), '| ascella', r(o[ap[-1]]), r(o[ap[1]]))
  return [
    [b.minX - E, b.minY - E], [b.maxX + E, b.minY - E], [b.maxX + E, o[ap[1]][1]],
    ...armR, [o[sp[1]][0], b.maxY + E], [o[hps[1]][0], b.maxY + E],
    ...neck, [o[hps[-1]][0], b.maxY + E], [o[sp[-1]][0], b.maxY + E],
    ...armL, [b.minX - E, o[ap[-1]][1]],
  ]
}

// --- lavorazione ---------------------------------------------------------------------------------
const nodes = doc.getRoot().listNodes()
const DROP = new Set(['sleeve_left', 'sleeve_right', 'sleeve_left_inner', 'sleeve_right_inner', 'trim'])
for (const node of nodes) if (DROP.has(node.getName())) node.dispose()

const tank = {}
for (const kind of ['front', 'back']) {
  const toPattern = mapping(kind)
  const dist = sdf(keepPolygon(kind))
  const outerNode = nodes.find((n) => n.getName() === kind), innerNode = nodes.find((n) => n.getName() === `${kind}_inner`)
  const byTris = (node) => [...node.getMesh().listPrimitives()].sort((a, b) => b.getIndices().getCount() - a.getIndices().getCount())
  const thick = fabricThickness(outerNode, innerNode, byTris)

  for (const node of [outerNode, innerNode]) {
    const [surfacePrim, edgePrim] = byTris(node)
    const m = readPrim(surfacePrim)
    const before = m.idx.length / 3
    const d = m.uv.map(([u, v]) => dist(toPattern(u, v)))
    for (const r of REFINE) { refine(m, d, r); d.forEach((x, i) => { if (x == null) d[i] = dist(toPattern(...m.uv[i])) }) }
    const onCut = cut(m, d)
    const c = compact(m)
    writePrim(surfacePrim, c)
    let note = ''
    if (node === outerNode) {
      tank[kind] = { mm: MODEL[kind].mm, outline: pieceOutline(c, MODEL[kind].mm) }
      // bordi: quelli del modello fuori dalla dima vanno via; lungo il taglio una striscia verso
      // l'interno (lungo la normale) con le UV della superficie
      const e = readPrim(edgePrim)
      cut(e, e.uv.map(([u, v]) => dist(toPattern(u, v))))
      const ec = compact(e)
      const added = addCutStrips(c, onCut, ec, thick / node.getScale()[0])
      writePrim(edgePrim, ec)
      note = `, spessore ${added} lati`
    } else if (edgePrim) {
      edgePrim.dispose()
    }
    const { pieceRows, ...extras } = node.getMesh().getExtras() ?? {}
    node.getMesh().setExtras(extras)
    console.log(`${node.getName()}: ${before} → ${c.idx.length / 3} triangoli${note}`)
  }
  const check = knots(modelOutline(tank[kind]))
  console.log(kind, 'ascella e orlo del pezzo ritagliato', check?.map((x) => x.toFixed(3)).join(' '))
}

await doc.transform(prune({ keepAttributes: true }), quantize())
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
await io.write(output, doc)
ALL.tank = tank
fs.writeFileSync(piecesTs, src.replace(json, JSON.stringify(ALL)))
console.log('scritto', output, fs.statSync(output).size, 'byte; pezzi del modello in', piecesTs)
