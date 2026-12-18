// Test di cartamodelli, posizionamento e produzione con dati DEMO (misure note, non per produzione).
import { parseDxf } from '../src/lib/patterns/dxf'
import { autoAnchor, bounds, legAnchors } from '../src/lib/patterns/geometry'
import { elementCenterMm, elementCornersMm, placementIssue } from '../src/lib/patterns/placement'
import { offsetOutline } from '../src/lib/production/offset'
import { layoutPieces } from '../src/lib/production/layout'
import { buildPlan, type ProductionPiece } from '../src/lib/production/plan'
import { boxesOverlap, distribute, elementBox, elementIssues, findZone, insideBox, nextSlot, quickSpot, usableBox, type Box } from '../src/lib/printing'
import { areaLabel, largestTorsoBox, zoneAnchorText, zoneLabel, zoneReference } from '../src/lib/patterns/placement'
import { sidePanelMm } from '../src/features/configurator/garment/sidePanels'
import { virtualPiece } from '../src/features/configurator/garment/elements'
import { bandPolygons, legSideLine, longIntervals, longWidthMm } from '../src/lib/patterns/bands'
import { FIT_ROWS, fitTable, fitUv, legCrotchV } from '../src/features/configurator/garment/pieces'
import { PATTERNS, patternLayers, patternSvg, piecePattern } from '../src/lib/patterns/templates'
import { pointInPolygon, signedArea, type Vec } from '../src/lib/patterns/geometry'
import type { PlacedElement } from '../src/types/config'
import { hemCornerY, seamOrigin, seamRemap, underarmY } from '../src/lib/patterns/seams'
import { isChunkLoadError, retryImport } from '../src/lib/chunks'
import { errorMessage } from '../src/lib/errors'
import { bottomView, type FlatPieces } from '../src/features/configurator/garment/flat'
import { bottomMapping, legPanelOutline, referencePiece } from '../src/lib/patterns/legPanel'
import { areaBoxCm, silhouetteMap } from '../src/features/configurator/garment/elements'
import { fitScale, MIN_SQUEEZE, placeLogos, textBoxCm } from '../src/lib/textFit'
import { computePrice, vatBreakdown } from '../src/lib/pricing'
import { kitItemModes, stripForKitModes, withKitModes } from '../src/lib/kitModes'
import { sizeSummary } from '../src/lib/sizeSummary'
import { whatsappLink } from '../src/lib/whatsapp'
import { planForVersion, VERSION_LAYERS } from '../src/lib/production/versions'
import type { PieceJob, Placement, SpecSheet, TransferItem } from '../src/lib/production/plan'
import { alphaBox, packBits, unpackBits, writePsd } from '../src/lib/production/psd'
import { parseTextFonts, pathBox, vectorText } from '../src/lib/production/vectorText'
import { readFileSync } from 'node:fs'

let failures = 0
const ok = (m: string) => console.log('  ✓', m)
const fail = (m: string) => { failures++; console.log('  ✗', m) }
const near = (a: number, b: number, t = 0.05) => Math.abs(a - b) <= t

// DXF minimale in stile AAMA: due blocchi (davanti con scollo ad arco, manica), unità mm
const lw = (layer: string, pts: [number, number, number?][], closed = true) => [
  '0', 'LWPOLYLINE', '8', layer, '90', String(pts.length), '70', closed ? '1' : '0',
  ...pts.flatMap(([x, y, b]) => ['10', String(x), '20', String(y), ...(b ? ['42', String(b)] : [])]),
]
const text = (t: string) => ['0', 'TEXT', '8', '1', '10', '0', '20', '0', '40', '5', '1', t]
const block = (name: string, body: string[]) => ['0', 'BLOCK', '8', '0', '2', name, '70', '0', '10', '0', '20', '0', '3', name, ...body, '0', 'ENDBLK']
// davanti 500 x 700 mm, scollo: arco da (175,700) a (325,700) che scende di 75 mm al centro (bulge negativo = orario)
const front = lw('1', [[0, 0], [500, 0], [500, 700], [325, 700, -1], [175, 700]])
const sleeve = lw('1', [[0, 0], [380, 0], [330, 250], [190, 330], [50, 250]])
const dxf = [
  '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'BLOCKS',
  ...block('P1', [...front, ...text('Piece Name: DEMO Davanti'), ...text('Size: M'), ...text('Quantity: 1')]),
  ...block('P2', [...sleeve, ...text('Piece Name: DEMO Manica'), ...text('Size: M'), ...text('Quantity: 2')]),
  '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'INSERT', '8', '0', '2', 'P1', '10', '0', '20', '0',
  '0', 'INSERT', '8', '0', '2', 'P2', '10', '600', '20', '0',
  '0', 'ENDSEC', '0', 'EOF',
].join('\n')

const res = parseDxf(dxf, null)
res.detectedUnit === 'mm' ? ok('unità letta da $INSUNITS (mm)') : fail(`unità ${res.detectedUnit}`)
res.pieces.length === 2 ? ok('2 pezzi importati dai blocchi') : fail(`pezzi: ${res.pieces.length} ${JSON.stringify(res.warnings)}`)
const f = res.pieces.find((p) => p.name === 'DEMO Davanti')!
const s = res.pieces.find((p) => p.name === 'DEMO Manica')!
f && f.kind === 'front' && f.size === 'M' ? ok('nome, tipo (davanti) e taglia dal testo del blocco') : fail(JSON.stringify(f && { k: f.kind, s: f.size }))
const fb = bounds(f.outline)
near(fb.width, 500) && near(fb.height, 700) ? ok(`davanti 500 x 700 mm esatti`) : fail(`davanti ${fb.width} x ${fb.height}`)
const a = autoAnchor(f.outline, 'front')
near(a[0], 250) && near(a[1], 625, 0.5) ? ok(`centro collo sull'asse, 75 mm sotto il bordo (${a[1]})`) : fail(`ancora ${a}`)
s && s.kind === 'sleeve_left' && s.quantity === 2 ? ok('manica riconosciuta, quantità 2') : fail(JSON.stringify(s && { k: s.kind, q: s.quantity }))
const sa = autoAnchor(s.outline, 'sleeve_left')
near(sa[0], 190) && near(sa[1], 330) ? ok('punto più alto della testa manica') : fail(`ancora manica ${sa}`)

// stesso file in pollici: le misure devono moltiplicarsi per 25,4
const inch = parseDxf(dxf.replace('$INSUNITS\n70\n4', '$INSUNITS\n70\n1'), null)
near(bounds(inch.pieces[0].outline).width, 500 * 25.4, 0.5) ? ok('conversione da pollici') : fail(String(bounds(inch.pieces[0].outline).width))

// Posizionamento in cm: stessa misura e stessa distanza dal collo su taglie diverse
{
  const anchorFn = autoAnchor
  const mk = (w: number, h: number, neck: number) => {
    const arc: [number, number][] = []
    for (let i = 0; i <= 16; i++) { const t = Math.PI * i / 16; arc.push([w / 2 + 75 * Math.cos(t), h - neck * Math.sin(t)]) }
    const outline = [[0, 0], [w, 0], [w, h], ...arc, [0, h]] as [number, number][]
    const [x, y] = anchorFn(outline, 'front')
    return { kitItemId: null, zone: 'front' as const, size: '', name: 'DEMO', outline, anchor: { x, y } }
  }
  const M = mk(500, 700, 75), XL = mk(560, 760, 80)
  const el = { id: 'e', kind: 'logo' as const, zone: 'front' as const, asset: { bucket: 'customer-uploads' as const, name: 'l', mime: 'image/png', width: 1000, height: 500, sizeBytes: 1, isVector: false, effectiveDpi: null, metadataDpi: null, quality: 'ok' as const }, xCm: 0, yCm: 10, widthCm: 10, rotation: 0 }
  const width = (c: [number, number][]) => Math.max(...c.map((p) => p[0])) - Math.min(...c.map((p) => p[0]))
  const cM = elementCornersMm(el, M), cXL = elementCornersMm(el, XL)
  near(width(cM), 100) && near(width(cXL), 100) ? ok('logo da 10 cm largo 100 mm su M e su XL') : fail(`${width(cM)} / ${width(cXL)}`)
  const dM = M.anchor.y! - elementCenterMm(el, M)[1], dXL = XL.anchor.y! - elementCenterMm(el, XL)[1]
  near(dM, 100) && near(dXL, 100) ? ok('centro a 10 cm sotto il collo su entrambe le taglie') : fail(`${dM} / ${dXL}`)
  near(elementCenterMm(el, M)[0], 250) && near(elementCenterMm(el, XL)[0], 280) ? ok('centrato sull\'asse di ogni taglia') : fail('asse')
  const rot = elementCornersMm({ ...el, rotation: 90 }, M)
  near(width(rot), 50) ? ok('rotazione di 90°: ingombro orizzontale = altezza (50 mm)') : fail(String(width(rot)))
  placementIssue(el, M) === null ? ok('logo ben dentro il pezzo: nessun avviso') : fail(String(placementIssue(el, M)))
  placementIssue({ ...el, xCm: 23 }, M) === 'outside' ? ok('logo oltre il fianco: segnalato come fuori dal pezzo') : fail(String(placementIssue({ ...el, xCm: 23 }, M)))
  placementIssue({ ...el, xCm: 19 }, M) === 'near_edge' ? ok('logo a meno di 1,5 cm dal bordo: avviso cucitura') : fail(String(placementIssue({ ...el, xCm: 19 }, M)))
}


// Produzione: abbondanza, disposizione sul rotolo, piano dei pezzi
{
  const sq: [number, number][] = [[0, 0], [100, 0], [100, 100], [0, 100]]
  const b5 = bounds(offsetOutline(sq, 5))
  near(b5.width, 110, 0.1) && near(b5.minX, -5, 0.1) ? ok('abbondanza di 5 mm: il contorno cresce di 5 mm per lato') : fail(JSON.stringify(b5))

  const items = Array.from({ length: 9 }, (_, i) => ({ id: `p${i}`, w: 300 + (i % 3) * 120, h: 400 + (i % 4) * 90 }))
  const lay = layoutPieces(items, 1600, 10, 5000)
  const overlap = lay.placed.some((a, i) => lay.placed.some((b, j) => j > i && a.page === b.page && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h))
  const outside = lay.placed.some((p) => p.x < 10 - 1e-6 || p.x + p.w > 1600 - 10 + 1e-6)
  lay.placed.length === 9 && !overlap && !outside ? ok(`9 pezzi sul rotolo da 160 cm: nessuna sovrapposizione, nessuno oltre i bordi (${Math.round(lay.pages[0].length)} mm)`) : fail(JSON.stringify({ overlap, outside, n: lay.placed.length }))
  const wide = layoutPieces([{ id: 'big', w: 1700, h: 100 }], 1600, 10, 5000)
  wide.tooWide.includes('big') ? ok('pezzo più largo del rotolo segnalato') : fail('pezzo largo non segnalato')
  const paged = layoutPieces(Array.from({ length: 12 }, (_, i) => ({ id: `q${i}`, w: 700, h: 800 })), 1600, 10, 2000)
  paged.pages.length > 1 && paged.placed.every((p) => p.y + p.h <= 2000) ? ok(`pagine di massimo 2 m: ${paged.pages.length} pagine`) : fail(JSON.stringify(paged.pages))

  // due taglie dello stesso davanti (DEMO) e una manica
  const body = (w: number, h: number, neck: number): [number, number][] => {
    const arc: [number, number][] = []
    for (let i = 0; i <= 16; i++) { const t = Math.PI * i / 16; arc.push([w / 2 + 80 * Math.cos(t), h - neck * Math.sin(t)]) }
    return [[0, 0], [w, 0], [w, h], ...arc, [0, h]]
  }
  const mkPiece = (size: string, piece: ProductionPiece['piece'], outline: [number, number][], name: string): ProductionPiece => {
    const [x, y] = autoAnchor(outline, piece)
    return { kitItemId: null, size, piece, name, quantity: 1, outline, anchor: { x, y }, mirror: false, grain_angle: 0 }
  }
  const sleeve: [number, number][] = [[40, 0], [340, 0], [380, 140], [190, 240], [0, 140]]
  const pieces = [
    mkPiece('M', 'front', body(500, 700, 80), 'Davanti'), mkPiece('XL', 'front', body(560, 760, 85), 'Davanti'),
    mkPiece('M', 'back', body(500, 720, 25), 'Dietro'), mkPiece('XL', 'back', body(560, 780, 25), 'Dietro'),
    mkPiece('M', 'sleeve_left', sleeve, 'Manica sx'), mkPiece('XL', 'sleeve_left', sleeve, 'Manica sx'),
  ]
  const asset = { bucket: 'customer-uploads' as const, path: 'u/l.png', name: 'l.png', mime: 'image/png', width: 1200, height: 600, sizeBytes: 1, isVector: false, effectiveDpi: null, metadataDpi: null, quality: 'ok' as const }
  const area = (id: string, area_type: string, side: string) => ({ id, product_id: 'p', kit_item_id: null, name: id, side, area_type, x: 30, y: 40, width: 40, height: 30, print_width_cm: 25, print_height_cm: 25, price_delta: 0, is_required: false, allow_library: true, allow_upload: true, sort_order: 0, is_active: true })
  const product = {
    id: 'p', name: 'DEMO', product_type: 'simple', model_shape: 'tshirt', sizes: ['M', 'XL'], kit_items: [],
    customization_areas: [area('Numero', 'number', 'back'), area('Nome', 'text', 'back')],
  } as never
  const config = {
    version: 1, optionValueIds: [], areas: { Numero: { enabled: true }, Nome: { enabled: true } },
    roster: [{ id: 'a', name: 'Rossi', number: '10', size: 'M', quantity: 1 }, { id: 'b', name: 'Bianchi', number: '7', size: 'XL', quantity: 1 }],
    elements: [
      { id: 'e1', kind: 'logo', zone: 'front', asset, xCm: 9, yCm: 12, widthCm: 8, rotation: 0 },
      { id: 'e2', kind: 'sponsor', zone: 'sleeve_left', asset, xCm: 0, yCm: 6, widthCm: 7, rotation: 0 },
    ],
  } as never
  const plan = buildPlan({ product, config, pieces, referenceSize: { main: 'M' }, baseColor: '#1E2A4A', secondaryColor: '#C2A063', textStyle: { color: '#fff', outline: null, font: 'block' }, bleedMm: 8 })
  plan.jobs.length === 6 ? ok('2 giocatori × 3 pezzi = 6 pezzi da stampare') : fail(`${plan.jobs.length} ${JSON.stringify(plan.warnings)}`)
  const fM = plan.jobs.find((j) => j.size === 'M' && j.piece === 'front')!, fXL = plan.jobs.find((j) => j.size === 'XL' && j.piece === 'front')!
  const lM = fM.placements.find((p) => p.label === 'Logo')!, lXL = fXL.placements.find((p) => p.label === 'Logo')!
  const dist = (j: typeof fM, pl: typeof lM) => { const a = pieces.find((p) => p.size === j.size && p.piece === 'front')!.anchor; return [pl.center[0] - a.x!, a.y! - pl.center[1]] }
  const [dxM, dyM] = dist(fM, lM), [dxXL, dyXL] = dist(fXL, lXL)
  near(lM.w, 80) && near(lXL.w, 80) && near(dxM, 90) && near(dxXL, 90) && near(dyM, 120) && near(dyXL, 120)
    ? ok('logo: 8 cm di larghezza, 9 cm a destra e 12 cm sotto il collo su M e XL') : fail(JSON.stringify({ lM: lM.w, dxM, dyM, dxXL, dyXL }))
  const bM = plan.jobs.find((j) => j.size === 'M' && j.piece === 'back')!, bXL = plan.jobs.find((j) => j.size === 'XL' && j.piece === 'back')!
  const nM = bM.placements.find((p) => p.textKind === 'number')!, nXL = bXL.placements.find((p) => p.textKind === 'number')!
  nM && nXL && nM.text === '10' && nXL.text === '7' && near(nM.w, 250) && bM.placements.some((p) => p.text === 'ROSSI') ? ok('nome e numero di ogni giocatore sul suo dietro, 25 cm come da area') : fail(JSON.stringify({ nM, nXL, w: plan.warnings }))
  const dyNum = (j: typeof bM, pl: typeof nM) => pieces.find((p) => p.size === j.size && p.piece === 'back')!.anchor.y! - pl.center[1]
  nM && nXL && near(dyNum(bM, nM), dyNum(bXL, nXL)) ? ok(`numero alla stessa distanza dal collo su M e XL (${Math.round(dyNum(bM, nM))} mm)`) : fail('numero')
  nM && !nM.logo && bM.placements.find((p) => p.text === 'ROSSI')?.textKind === 'name' ? ok('numero pulito senza logo; il nome è un nome del giocatore') : fail(JSON.stringify(nM))

  // misure scelte dal cliente (entro l'area) e logo nei numeri
  const sized = buildPlan({
    product, config: { ...(config as object), areas: { Numero: { enabled: true, widthCm: 20, heightCm: 18 }, Nome: { enabled: true, heightCm: 40 } }, numberLogo: asset } as never,
    pieces, referenceSize: { main: 'M' }, baseColor: '#1E2A4A', secondaryColor: null, textStyle: { color: '#fff', outline: null, font: 'block' }, bleedMm: 8,
  })
  const sB = sized.jobs.find((j) => j.size === 'M' && j.piece === 'back')!
  const sN = sB.placements.find((p) => p.textKind === 'number')!, sName = sB.placements.find((p) => p.textKind === 'name')!
  near(sN.w, 200) && near(sN.h, 180) && near(sName.h, 250) && near(sN.center[1], nM.center[1]) && sN.logo?.path === 'u/l.png'
    ? ok('numero 20 × 18 cm come scelto, nome entro l’area (25 cm), stesso centro; logo nel numero') : fail(JSON.stringify({ sN, sName: sName.h }))
  const tb = textBoxCm({ print_width_cm: 22, print_height_cm: 25 }, { widthCm: 0.2, heightCm: 30 })
  tb.w === 1 && tb.h === 25 && textBoxCm({ print_width_cm: '28', print_height_cm: '6' }).w === 28 ? ok('misure tra 1 cm e quelle dell’area; senza scelta quelle dell’area') : fail(JSON.stringify(tb))
  const sl = plan.jobs.find((j) => j.piece === 'sleeve_left')!
  sl.placements.length === 1 && sl.placements[0].label === 'Sponsor' ? ok('sponsor sulla manica sinistra') : fail(JSON.stringify(sl.placements))
  near(bounds(fM.bleed).width - bounds(fM.cut).width, 16, 0.2) ? ok('abbondanza di 8 mm intorno a ogni pezzo') : fail(String(bounds(fM.bleed).width - bounds(fM.cut).width))

  // grafica all-over del cliente: riempie ogni pezzo, la sostituzione vale solo sul suo pezzo
  const all = { ...asset, path: 'u/all.png' }, backArt = { ...asset, path: 'u/back.png' }
  const aoPlan = buildPlan({
    product, config: { ...(config as object), allOver: [{ asset: all, overrides: { back: backArt } }] } as never,
    pieces, referenceSize: { main: 'M' }, baseColor: '#1E2A4A', secondaryColor: null, textStyle: { color: '#fff', outline: null, font: 'block' }, bleedMm: 8,
  })
  const byPiece = (k: string) => aoPlan.jobs.filter((j) => j.piece === k).map((j) => j.allOver?.path)
  byPiece('front').every((p) => p === 'u/all.png') && byPiece('sleeve_left').every((p) => p === 'u/all.png') && byPiece('back').every((p) => p === 'u/back.png')
    ? ok('all-over: grafica del capo su davanti e maniche, sostituzione solo sul dietro') : fail(JSON.stringify({ f: byPiece('front'), b: byPiece('back'), s: byPiece('sleeve_left') }))
  aoPlan.jobs.find((j) => j.piece === 'front')!.placements.length === fM.placements.length
    ? ok('all-over: loghi, nomi e numeri restano sopra la grafica') : fail('placements cambiati')
}

// Aree per tecnica, transfer DTF, schede, dima di riferimento, fasce, colori per sezione, gambe
{
  const asset = { bucket: 'customer-uploads' as const, path: 'u/g.png', name: 'g.png', mime: 'image/png', width: 1000, height: 1000, sizeBytes: 1, isVector: false, effectiveDpi: null, metadataDpi: null, quality: 'ok' as const }
  const rect = (w: number, h: number): [number, number][] => [[0, 0], [w, 0], [w, h], [0, h]]
  const pc = (size: string, piece: ProductionPiece['piece'], outline: [number, number][], anchor: ProductionPiece['anchor']): ProductionPiece =>
    ({ kitItemId: null, size, piece, name: piece, quantity: 1, outline, anchor, mirror: false, grain_angle: 0 })
  const style = { color: '#fff', outline: null, font: 'block' as const }
  const techniques = [
    { code: 'dtf', name: 'Stampa DTF', min_price: 1.5, max_price: 5, all_over_only: false, is_active: true, sort_order: 20 },
    { code: 'screen', name: 'Serigrafia', min_price: 1.5, max_price: 5, all_over_only: false, is_active: true, sort_order: 10 },
  ] as never
  const zoneRow = { id: 'z', product_id: 'p', kit_item_id: null, zone: 'front', x_cm: -15, y_cm: 5, width_cm: 30, height_cm: 30, max_items: 3, allow_graphic: true, allow_text: true, techniques: ['dtf', 'screen', 'sublimation'], sort_order: 0 }
  const tee = {
    id: 'p', name: 'T', product_type: 'simple', model_shape: 'tshirt', sizes: ['M', 'L'], kit_items: [], customization_areas: [],
    print_zones: [zoneRow], band_enabled: true, band_height_cm: 3,
  } as never
  const teePieces = [pc('M', 'front', rect(500, 700), { x: 250, y: 620 }), pc('M', 'sleeve_left', rect(380, 240), { x: 190, y: 240 })]
  const cfg = {
    version: 1, optionValueIds: [], areas: {},
    roster: [{ id: 'a', size: 'M', quantity: 1 }, { id: 'b', size: 'L', quantity: 2 }],
    elements: [
      { id: 'd', kind: 'graphic', zone: 'front', asset, xCm: 0, yCm: 12, widthCm: 15, heightCm: 15, rotation: 0, technique: 'dtf' },
      { id: 's', kind: 'text', zone: 'front', text: 'Team', font: 'block', color: '#FF0000', xCm: 0, yCm: 28, widthCm: 20, heightCm: 5, rotation: 0, technique: 'sublimation' },
    ],
    bands: [{ kitItemId: null, mode: 'color', color: '#00FF00' }],
    allOver: [{ asset, colors: { sleeve_left: '#123456' } }],
  } as never
  const r = buildPlan({ product: tee, config: cfg, pieces: teePieces, referenceSize: { main: 'M' }, baseColor: '#FFFFFF', secondaryColor: null, textStyle: style, bleedMm: 5, techniques })
  const front = r.jobs.filter((j) => j.piece === 'front')
  front.length === 3 && front.every((j) => j.placements.length === 1 && j.placements[0].kind === 'text' && j.placements[0].text === 'TEAM' && j.placements[0].textStyle?.color === '#FF0000')
    ? ok('sublimazione sul pezzo (testo con il suo colore), DTF non stampato sul pezzo') : fail(JSON.stringify(front.map((j) => j.placements)))
  r.transfers.length === 1 && r.transfers[0].copies === 3 && near(r.transfers[0].w, 150) && near(r.transfers[0].h, 150)
    ? ok('transfer DTF 15 × 15 cm, una copia per capo (3)') : fail(JSON.stringify(r.transfers))
  const spec = r.specs.find((s) => s.zone === 'front')
  // 15×15 = 225 cm² su 900 cm² → 1,50 + 0,25 × 3,50 = 2,375 → 2,38
  spec && spec.items.length === 2 && spec.items[0].price === 2.38 && spec.items[0].technique === 'dtf' && spec.garments === 3 && !spec.virtual
    ? ok('scheda del davanti: 2 aree, prezzo DTF in proporzione all’area (2,38 €)') : fail(JSON.stringify(spec && { items: spec.items.map((i) => [i.technique, i.price]), g: spec.garments }))
  const lJobs = r.jobs.filter((j) => j.size === 'L')
  lJobs.length === 4 && lJobs.every((j) => j.patternSize === 'M') && r.warnings.some((w) => w.includes('taglia L senza dima, usata la dima M'))
    ? ok('taglia senza pezzi: usata la dima M, segnalato una volta') : fail(JSON.stringify({ n: lJobs.length, w: r.warnings }))
  const sl = r.jobs.find((j) => j.piece === 'sleeve_left')!, fr = r.jobs.find((j) => j.piece === 'front')!
  const stripe = sl.band?.polys[0] ?? []
  sl.band?.color === '#00FF00' && near(Math.min(...stripe.map((p) => p[0])), 175) && near(Math.max(...stripe.map((p) => p[0])), 205) && Math.max(...stripe.map((p) => p[1])) >= 240 && Math.min(...stripe.map((p) => p[1])) <= 0
    ? ok('fascia di 3 cm al centro della manica, dalla testa al polsino') : fail(JSON.stringify(sl.band))
  // davanti con scollo e spalle: due mezze fasce lungo le cuciture delle spalle, dal colletto al giromanica
  const shirtFront: [number, number][] = [[0, 0], [500, 0], [500, 450], [440, 520], [430, 680], [320, 700], [250, 610], [180, 700], [70, 680], [60, 520], [0, 450]]
  const sh = bandPolygons('front', { outline: shirtFront, anchor: { x: 250, y: 610 } }, 40, false)
  const leftInner = sh.find((q) => q.every(([x]) => x < 250))
  // il lato interno della mezza fascia è 2 cm sotto la cucitura (180,700)→(70,680)
  const lineY = (x: number) => 700 + ((x - 180) * (680 - 700)) / (70 - 180)
  sh.length === 2 && !!leftInner && leftInner.some(([x, y]) => near(y, lineY(x) - 20 * Math.cos(Math.atan(20 / 110)), 1))
    ? ok('spalle: due mezze fasce di 2 cm lungo la cucitura, dal colletto alla manica') : fail(JSON.stringify(sh))
  fr.band === null ? ok('pezzo senza spalle riconoscibili (rettangolo): nessuna fascia') : fail(JSON.stringify(fr.band))
  sl.fill === '#123456' && sl.allOver === null && fr.allOver?.path === 'u/g.png' ? ok('colore della sezione sulla manica, grafica all-over sul davanti') : fail(JSON.stringify({ fill: sl.fill, a: sl.allOver, f: fr.allOver }))

  // senza cartamodello: schede e transfer DTF comunque, avviso solo se servono pezzi da sublimare
  const noPat = buildPlan({ product: tee, config: { ...(cfg as object), allOver: [], elements: [(cfg as { elements: unknown[] }).elements[0]] } as never, pieces: [], referenceSize: {}, baseColor: '#FFFFFF', secondaryColor: null, textStyle: style, bleedMm: 5, techniques })
  noPat.jobs.length === 0 && noPat.transfers.length === 1 && noPat.specs.length === 1 && noPat.specs[0].virtual && noPat.warnings.length === 0
    ? ok('senza cartamodello: transfer DTF e scheda sulla sagoma, nessun avviso') : fail(JSON.stringify({ j: noPat.jobs.length, t: noPat.transfers.length, s: noPat.specs.map((s) => s.virtual), w: noPat.warnings }))

  // pantaloncino: gambe con davanti e dietro uniti, centro davanti (basso) e centro dietro (alto) in vita
  const leg: [number, number][] = [[0, 0], [600, 0], [600, 560], [300, 520], [0, 500]] // davanti a sinistra (vita più bassa)
  const anchors = legAnchors(leg)
  near(anchors.front[0], 0) && near(anchors.front[1], 500) && near(anchors.back[0], 600) && near(anchors.back[1], 560)
    ? ok('gamba: centro davanti nell’angolo in vita più basso, centro dietro in quello più alto') : fail(JSON.stringify(anchors))
  const legL = pc('M', 'leg_left', leg, { x: 0, y: 500, bx: 600, by: 560 })
  const legR = pc('M', 'leg_right', leg.map(([x, y]) => [600 - x, y] as [number, number]), { x: 600, y: 500, bx: 0, by: 560 })
  const shorts = { id: 'p', name: 'S', product_type: 'simple', model_shape: 'shorts', sizes: ['M'], kit_items: [], customization_areas: [], print_zones: [] } as never
  const sc = {
    version: 1, optionValueIds: [], areas: {}, roster: [{ id: 'a', size: 'M', quantity: 1 }],
    elements: [
      { id: 'f', kind: 'graphic', zone: 'front', asset, xCm: 8, yCm: 6, widthCm: 6, rotation: 0, technique: 'sublimation' },
      { id: 'b', kind: 'graphic', zone: 'back', asset, xCm: -5, yCm: 4, widthCm: 6, rotation: 0, technique: 'sublimation' },
    ],
  } as never
  const sp = buildPlan({ product: shorts, config: sc, pieces: [legL, legR], referenceSize: { main: 'M' }, baseColor: '#FFFFFF', secondaryColor: null, textStyle: style, bleedMm: 5 })
  const jl = sp.jobs.find((j) => j.piece === 'leg_left')!, jr = sp.jobs.find((j) => j.piece === 'leg_right')!
  const fL = jl.placements[0].center, bL = jl.placements[1].center, fR = jr.placements[0].center
  jl.placements.length === 2 && jr.placements.length === 2 && near(fL[0], 80) && near(fL[1], 440) && near(bL[0], 550) && near(bL[1], 520) && near(fR[0], 680) && near(fR[1], 440)
    ? ok('gambe: davanti misurato dal centro davanti, dietro dal centro dietro, su entrambe le gambe') : fail(JSON.stringify({ l: jl.placements.map((p) => p.center), r: jr.placements.map((p) => p.center) }))
  // numero del pantaloncino (area dell'admin sul davanti, a destra di chi guarda): sulla gamba sinistra di chi lo indossa
  const numArea = { id: 'n', name: 'Numero pantaloncino', side: 'front', area_type: 'number', x: 60, y: 45, width: 15, height: 15, print_width_cm: 10, print_height_cm: 10, is_active: true, kit_item_id: null }
  const np = buildPlan({
    product: { ...(shorts as object), customization_areas: [numArea] } as never,
    config: { version: 1, optionValueIds: [], areas: { n: { enabled: true } }, roster: [{ id: 'a', size: 'M', number: '9', quantity: 1 }] } as never,
    pieces: [legL, legR], referenceSize: { main: 'M' }, baseColor: '#FFFFFF', secondaryColor: null, textStyle: style, bleedMm: 5,
  })
  const numOn = (k: string) => np.jobs.find((j) => j.piece === k)!.placements.find((p) => p.textKind === 'number')
  const nL = numOn('leg_left'), nR = numOn('leg_right')
  nL?.text === '9' && pointInPolygon(nL.center, legL.outline) && !nR && !np.warnings.length
    ? ok('pantaloncino: il numero dell’admin va solo sulla gamba giusta, misurato dal centro davanti in vita') : fail(JSON.stringify({ nL, nR, w: np.warnings }))
  // fascia laterale: sulla retta del fianco (metà della vita → metà dell'orlo), dalla vita all'orlo
  const side = bandPolygons('leg_left', legL, 40, true)[0] ?? []
  const centerAt = (poly: [number, number][], y: number) => {
    const xs: number[] = []
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [x1, y1] = poly[j], [x2, y2] = poly[i]
      if ((y1 > y) !== (y2 > y)) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1))
    }
    return xs.length >= 2 ? (Math.min(...xs) + Math.max(...xs)) / 2 : NaN
  }
  const mid100 = centerAt(side, 100)
  side.length > 0 && near(mid100, 300, 3) && Math.max(...side.map((p) => p[1])) > 560 && Math.min(...side.map((p) => p[1])) < 0
    ? ok(`pantaloncino: fascia di 4 cm sul lato esterno della gamba, centrata a metà pezzo (${mid100.toFixed(0)} mm)`) : fail(JSON.stringify({ mid100, n: side.length }))
  // gamba con il cavallo: la riga del pezzo si allarga di colpo sotto il cavallo, la fascia resta dritta
  const crotch: [number, number][] = [[20, 0], [660, 0], [680, 160], [600, 240], [570, 520], [570, 560], [300, 520], [50, 517], [45, 240], [0, 165]]
  const legC = pc('M', 'leg_left', crotch, { x: 50, y: 517, bx: 570, by: 560 })
  const cSide = bandPolygons('leg_left', legC, 30, true)[0] ?? []
  const line = legSideLine(legC)
  const ysC = [400, 250, 200, 165, 150, 100]
  const cs = ysC.map((y) => centerAt(cSide, y))
  // ogni centro sulla retta del fianco: nessuna tacca dove il cavallo allarga il pezzo
  cSide.length === 4 && near(line(1), 340, 1) && near(line(512), (45 + 570) / 2, 3) && cs.every((x, i) => near(x, line(ysC[i]), 0.5))
    ? ok(`gamba con cavallo: fascia dritta dalla metà della vita (${line(512).toFixed(0)}) alla metà dell’orlo (${line(1).toFixed(0)})`) : fail(JSON.stringify({ cs, top: line(512), bot: line(1), n: cSide.length }))
  // anteprima 3D: il lato esterno della gamba (u = 0,5) cade sulla retta del fianco; sopra l'angolo più basso
  // della vita le righe tengono la larghezza della vita; busto e maniche restano proporzionali
  const ft = fitTable(legC, 'leg_left')
  const bC = bounds(crotch)
  const rowV = (v: number) => { const j = Math.round(v * (FIT_ROWS - 1)); return [0, 1, 2, 3].map((c) => ft[j * 4 + c]) }
  const xOn = (n: number) => bC.minX + n * bC.width
  const r1 = rowV(0.5), r0 = rowV(0), rW = rowV((bC.maxY - 517) / bC.height + 0.015)
  const [u1] = fitUv([0.5, 0.5], ft)
  near(xOn(r1[3]), line(bC.maxY - 0.5 * bC.height), 2) && near(xOn(u1), xOn(r1[3]), 1) && near(r0[0], rW[0], 0.02) && near(r0[1], rW[1], 0.02) && near(r0[2], 0, 1e-6)
    && [...fitTable(legC, 'front').filter((_, i) => i % 4 === 3)].every((d) => d === 0.5)
    ? ok('anteprima gamba: lato esterno sulla retta del fianco, vita senza restringimenti, busto invariato') : fail(JSON.stringify({ r0, rW, r1, side: line(bC.maxY - 0.5 * bC.height) }))
  // cavallo del modello 3D (s = 0,55) sul cavallo del cartamodello; vita e orlo restano dove sono
  const dimaCrotch = legCrotchV(crotch)!
  const fc = fitTable(legC, 'leg_left', null, 0.55)
  const dvAt = (v: number) => { const f = v * (FIT_ROWS - 1), j = Math.floor(f), k = f - j; return fc[j * 4 + 2] + ((fc[Math.min(FIT_ROWS - 1, j + 1) * 4 + 2] ?? 0) - fc[j * 4 + 2]) * k }
  near(dimaCrotch, (560 - 162.5) / 560, 0.001) && near(dvAt(0.55), dimaCrotch, 0.004) && near(fc[2], 0, 1e-6) && near(fc[(FIT_ROWS - 1) * 4 + 2], 1, 1e-6)
    && near(dvAt(0.775), (dimaCrotch + 1) / 2, 0.004)
    ? ok(`anteprima gamba: cavallo del modello (0,55) sul cavallo della dima (${dimaCrotch.toFixed(3)}), orlo sull'orlo`) : fail(JSON.stringify({ dimaCrotch, at: dvAt(0.55) }))
  bandPolygons('sleeve_left', legL, 40, true).length === 0 ? ok('capi inferiori: nessuna fascia sulle maniche') : fail('fascia sbagliata')

  // Righe: tre righe longitudinali di 1 cm distanti 1 cm, centrate sulla sommità della manica
  const three = longIntervals({ count: 3, lineMm: 10, gapMm: 10 })
  three.length === 3 && near(three[0][0], -25) && near(three[2][1], 25) && near(longWidthMm({ count: 3, lineMm: 10, gapMm: 10 }), 50)
    ? ok('righe longitudinali: 3 × 1 cm con 1 cm di distanza, 5 cm in tutto, centrate') : fail(JSON.stringify(three))
  const stripesCfg = { long: { color: '#C9A24E', count: 3, lineMm: 10, gapMm: 10 }, hem: { colors: ['#009246', '#FFFFFF', '#CE2B37'], lineMm: 10, gapMm: 0, offsetMm: 15 } }
  const stCfg = { ...(cfg as object), allOver: [], elements: [], bands: [{ kitItemId: null, mode: 'color', color: '#C9A24E', stripes: stripesCfg }] } as never
  const st = buildPlan({ product: tee, config: stCfg, pieces: [teePieces[1], pc('M', 'front', shirtFront, { x: 250, y: 610 })], referenceSize: { main: 'M' }, baseColor: '#FFFFFF', secondaryColor: null, textStyle: style, bleedMm: 5 })
  const sJob = st.jobs.find((j) => j.piece === 'sleeve_left')!
  const sShapes = sJob.band?.shapes ?? []
  const longOnes = sShapes.filter((s) => s.color === '#C9A24E')
  const hemOnes = sShapes.filter((s) => s.color !== '#C9A24E')
  const xsOf = (p: [number, number][]) => [Math.min(...p.map((v) => v[0])), Math.max(...p.map((v) => v[0]))]
  longOnes.length === 3 && near(xsOf(longOnes[0].poly)[0], 165) && near(xsOf(longOnes[2].poly)[1], 215)
    ? ok('manica: tre righe oro dalla testa al polsino, centrate sulla sommità') : fail(JSON.stringify(longOnes.map((s) => xsOf(s.poly))))
  const ysOf = (p: [number, number][]) => [Math.min(...p.map((v) => v[1])), Math.max(...p.map((v) => v[1]))]
  hemOnes.length === 3 && hemOnes.map((s) => s.color).join() === '#009246,#FFFFFF,#CE2B37' && near(ysOf(hemOnes[0].poly)[0], 15) && near(ysOf(hemOnes[2].poly)[1], 45)
    ? ok('manica: tricolore sul fondo da 1,5 a 4,5 cm dall’orlo, verde verso l’orlo') : fail(JSON.stringify(hemOnes.map((s) => [s.color, ysOf(s.poly)])))
  const fJob = st.jobs.find((j) => j.piece === 'front')!
  const fShapes = fJob.band?.shapes ?? []
  // sul davanti: la riga centrale (a cavallo della cucitura) e quella interna, per ogni spalla; niente righe sul fondo
  fShapes.length === 4 && fShapes.every((s) => s.color === '#C9A24E') && near(fJob.origin[0], 250) && near(fJob.origin[1], 610)
    ? ok('davanti: righe lungo le due spalle (metà gruppo per lato), nessuna riga sul fondo') : fail(JSON.stringify({ n: fShapes.length, o: fJob.origin }))
  // pantaloncino: righe sul fianco e sul fondo della gamba
  const shortsSt = { ...(shorts as object), band_enabled: true } as never
  const legSt = buildPlan({ product: shortsSt, config: { ...(sc as object), elements: [], bands: [{ kitItemId: null, mode: 'color', color: '#000000', stripes: { long: { color: '#000000', count: 2, lineMm: 8, gapMm: 6 }, hem: { colors: ['#FF0000'], lineMm: 20, gapMm: 0, offsetMm: 0 } } }] } as never, pieces: [legL], referenceSize: { main: 'M' }, baseColor: '#FFFFFF', secondaryColor: null, textStyle: style, bleedMm: 5 })
  const legShapes = legSt.jobs[0]?.band?.shapes ?? []
  const legHem = legShapes.find((s) => s.color === '#FF0000')
  legShapes.filter((s) => s.color === '#000000').length === 2 && !!legHem && near(ysOf(legHem.poly)[0], 0) && near(ysOf(legHem.poly)[1], 20)
    ? ok('gamba: due righe sul fianco e una fascia di 2 cm sul fondo') : fail(JSON.stringify(legShapes.map((s) => [s.color, ysOf(s.poly)])))

  // Modelli pronti: deterministici, poligoni nello stesso verso, stessa misura su ogni pezzo
  const pSpec = { id: 'pinstripe' as const, colors: ['#111111', '#555555', '#C9A24E'] as [string, string, string], scale: 1, seed: 1 }
  const a1 = piecePattern(pSpec, shirtFront, [250, 610]), a2 = piecePattern({ ...pSpec }, shirtFront, [250, 610])
  const sleeveLayers = piecePattern(pSpec, rect(380, 240), [190, 240])
  const stripeAt = (layers: typeof a1, color: string, x: number) => layers.find((l) => l.color === color)?.polys.some((p) => xsOf(p)[0] <= x && xsOf(p)[1] >= x)
  JSON.stringify(a1) === JSON.stringify(a2) && a1[0].color === '#111111' && stripeAt(a1, '#555555', 250) && stripeAt(sleeveLayers, '#555555', 190) && !stripeAt(a1, '#555555', 250 + 20)
    ? ok('gessato: deterministico, riga principale sull’asse del davanti e della manica (14 mm)') : fail('gessato')
  const all = PATTERNS.map((p) => patternLayers({ ...pSpec, id: p.id, seed: 7 }, { x0: -300, y0: -760, x1: 300, y1: 40 }))
  all.every((ls) => ls.length >= 2 && ls.every((l) => /^#[0-9A-F]{6}$/.test(l.color) && l.polys.every((p) => p.length >= 3 && signedArea(p) >= 0)))
    ? ok(`${PATTERNS.length} modelli: livelli con colori pieni e poligoni antiorari`) : fail(JSON.stringify(all.map((ls) => ls.length)))
  const pv = buildPlan({ product: tee, config: { ...(cfg as object), elements: [], bands: [], allOver: [{ asset: { ...asset, template: pSpec } }] } as never, pieces: teePieces, referenceSize: { main: 'M' }, baseColor: '#FFFFFF', secondaryColor: null, textStyle: style, bleedMm: 5 })
  pv.jobs.every((j) => j.allOver?.template?.id === 'pinstripe')
    ? ok('modello pronto nel piano di produzione: su ogni pezzo, con l’origine nel riferimento') : fail(JSON.stringify(pv.jobs.map((j) => j.allOver)))
  const svg = patternSvg(pSpec, { x0: -100, y0: -200, x1: 100, y1: 0 })
  svg.includes('width="200mm"') && svg.includes('height="200mm"') && svg.includes('fill="#111111"')
    ? ok('SVG d’archivio in millimetri reali') : fail(svg.slice(0, 200))
}

// Aree fisse dell'admin come ostacoli per le aree di stampa del cliente
{
  const zone = { id: 'z', product_id: 'p', kit_item_id: null, zone: 'front', x_cm: -15, y_cm: 5, width_cm: 30, height_cm: 30, max_items: 3, allow_graphic: true, allow_text: true, techniques: ['dtf'], sort_order: 0 } as never
  const tech = [{ code: 'dtf', name: 'DTF', min_price: 1.5, max_price: 5, all_over_only: false, is_active: true, sort_order: 0 }] as never
  const sponsor = { x1: -20, x2: 20, y1: 25, y2: 37 }
  const el = { id: 'a', kind: 'text', zone: 'front', text: 'X', xCm: 0, yCm: 28, widthCm: 20, heightCm: 5, rotation: 0, technique: 'dtf' } as never
  const issues = elementIssues(el, [el], [zone], tech, false, [sponsor])
  issues.includes('overlap_fixed') ? ok('area sopra lo sponsor fisso: segnalata') : fail(JSON.stringify(issues))
  elementIssues({ ...(el as object), yCm: 10 } as never, [el], [zone], tech, false, [sponsor]).length === 0 ? ok('area lontana dalle aree fisse: nessun problema') : fail('falso positivo')
  const slot = nextSlot({ x1: -15, y1: 5, x2: 15, y2: 35 }, [], 20, 5, 'y', [{ x1: -20, x2: 20, y1: 4, y2: 15 }])
  slot && slot.yCm - 2.5 >= 15 ? ok(`posizionamento automatico sotto l’area fissa (centro a ${slot.yCm} cm)`) : fail(JSON.stringify(slot))
}

// Grafiche all-over sulle cuciture: riferimento allineato all'ascella, corrispondenza verticale lineare lungo il fianco
{
  // davanti con scollo a V profondo (collo a 600), dietro con collo alto (680): stessa ascella a 450 e orlo dritto
  const front: [number, number][] = [[0, 0], [500, 0], [500, 450], [440, 520], [430, 700], [320, 720], [250, 600], [180, 720], [70, 700], [60, 520], [0, 450]]
  // dietro con la punta della spalla larga quanto l'ascella: non va scambiata per l'ascella
  const back: [number, number][] = [[0, 0], [500, 0], [500, 450], [470, 520], [500, 700], [320, 720], [250, 680], [180, 720], [0, 700], [30, 520], [0, 450]]
  const sleeve: [number, number][] = [[20, 0], [360, 0], [380, 150], [190, 250], [0, 150]]
  const pieces = [
    { piece: 'front', outline: front, anchor: { x: 250, y: 600 } },
    { piece: 'back', outline: back, anchor: { x: 250, y: 680 } },
    { piece: 'sleeve_left', outline: sleeve, anchor: { x: 190, y: 250 } },
  ]
  underarmY(front, 'front') === 450 && underarmY(back, 'back') === 450 && underarmY(sleeve, 'sleeve_left') === 150
    ? ok('ascella trovata su davanti, dietro (spalla larga) e manica') : fail(JSON.stringify([underarmY(front, 'front'), underarmY(back, 'back'), underarmY(sleeve, 'sleeve_left')]))
  hemCornerY(front, 'front') === 0 && hemCornerY(sleeve, 'sleeve_left') === 0 ? ok('orlo sulla cucitura') : fail('orlo')
  const [of, ob, os] = pieces.map((p) => seamOrigin(p, pieces))
  of[1] === 680 && ob[1] === 680 && of[0] === 250 && os[1] === 380
    ? ok('riferimento del motivo: davanti alla quota del dietro rispetto all’ascella (righe allineate sul fianco), manica idem') : fail(JSON.stringify([of, ob, os]))
  const r = seamRemap([0.36, 1], [0.35, 1])
  const lin = [0.4, 0.6, 0.8].every((v) => near(r(v), 0.35 + ((v - 0.36) / 0.64) * 0.65, 1e-9))
  const mono = Array.from({ length: 100 }, (_, i) => r(i / 99)).every((v, i, a) => !i || v >= a[i - 1])
  near(r(0), 0, 1e-9) && near(r(0.36), 0.35, 1e-9) && near(r(1), 1, 1e-9) && lin && mono
    ? ok('corrispondenza verticale: ascella e orlo sui loro omologhi, lineare lungo il fianco, monotona') : fail('seamRemap')
}

// Intero busto, divisione in parti uguali, spazio utilizzabile e posizioni rapide
{
  const torso: Box = { x1: -18, y1: 2, x2: 18, y2: 62 }
  const sp = (id: string, w: number, h: number) => ({ id, kind: 'graphic', zone: 'front', xCm: 0, yCm: 10, widthCm: w, heightCm: h, rotation: 15, technique: 'dtf' }) as never as PlacedElement
  const four = [sp('a', 10, 5), sp('b', 10, 5), sp('c', 10, 10), sp('d', 4, 8)]
  const g = distribute(torso, four, 'grid')
  const cells = [...g.values()]
  const inside = cells.every((c, i) => insideBox(elementBox({ ...four[i], ...c }), torso))
  const noOverlap = cells.every((c, i) => cells.every((d, j) => j <= i || !boxesOverlap(elementBox({ ...four[i], ...c }), elementBox({ ...four[j], ...d }))))
  const quarters = new Set(cells.map((c) => `${c.xCm > 0}|${c.yCm > 32}`)).size === 4
  inside && noOverlap && quarters && cells.every((c) => c.rotation === 0)
    ? ok('4 grafiche a griglia: una per quarto, dentro l’area, senza sovrapposizioni') : fail(JSON.stringify(cells))
  const a = g.get('a')!, d = g.get('d')!
  near(a.heightCm! / a.widthCm, 0.5, 0.02) && near(d.heightCm! / d.widthCm, 2, 0.05) && near(a.widthCm, 17.5, 0.2)
    ? ok(`ogni grafica mantiene le proporzioni e riempie la sua parte (${a.widthCm}×${a.heightCm} cm)`) : fail(JSON.stringify({ a, d }))
  const rows = [...distribute(torso, [sp('a', 30, 10), sp('b', 30, 10)], 'rows').values()]
  rows[0].yCm < rows[1].yCm && near(rows[0].xCm, 0) && near(rows[0].widthCm, 36, 0.3) ? ok('due sponsor in colonna: uno sotto l’altro, a tutta larghezza') : fail(JSON.stringify(rows))
  const u = usableBox(torso, [{ x1: -16, x2: 16, y1: 10, y2: 35 }])
  near(u.y1, 35.5) && near(u.y2, 62) ? ok('spazio utilizzabile: la parte più grande libera dal numero sul dietro') : fail(JSON.stringify(u))
  const heart = quickSpot(torso, sp('h', 8, 8), 'heart'), opp = quickSpot(torso, sp('h', 8, 8), 'opposite')
  heart.xCm > 5 && opp.xCm < -5 && near(heart.xCm, -opp.xCm) && near(heart.yCm, opp.yCm) ? ok(`logo lato cuore a ${heart.xCm} cm, lato opposto a ${opp.xCm} cm, alla stessa altezza`) : fail(JSON.stringify({ heart, opp }))
  // davanti con scollo e giromanica: il rettangolo resta sotto lo scollo e dentro il busto
  const front: [number, number][] = [[0, 0], [500, 0], [500, 450], [440, 520], [430, 680], [320, 700], [250, 610], [180, 700], [70, 680], [60, 520], [0, 450]]
  const t = largestTorsoBox({ outline: front, anchor: { x: 250, y: 610 } })
  t && t.y1 >= 2 && t.x2 <= 17 && t.y2 <= 59 && near(t.x1, -t.x2) ? ok(`tutto il pezzo: ${t.x2 - t.x1}×${t.y2 - t.y1} cm sotto lo scollo e tra i giromanica`) : fail(JSON.stringify(t))
}

console.log('\nAnteprima d’ordine in piano')
// pantaloncino con le gambe reali della taglia M: la cucitura centrale rientra sotto la vita, ma tra
// le gambe non deve restare una fessura; sotto il cavallo le gambe si aprono a V
{
  const legR: [number, number][] = [[680, 165], [662, 176], [649, 190], [642, 204], [637, 223], [636, 244], [628, 474], [634, 518], [375, 519], [110, 559], [110, 516], [76, 257], [68, 221], [60, 197], [48, 182], [31, 170], [14, 163], [0, 160], [17, 30], [13, 0], [666, 0], [662, 30]]
  const legL: [number, number][] = [[18, 30], [14, 0], [667, 0], [663, 30], [680, 159], [660, 165], [644, 172], [629, 185], [618, 201], [610, 226], [604, 257], [570, 514], [570, 558], [305, 518], [46, 517], [52, 473], [44, 243], [43, 222], [38, 203], [29, 186], [18, 175], [0, 164]]
  const fp: FlatPieces = {
    leg_right: { canvas: null as never, outline: legR, anchor: { x: 633.86, y: 518.24, bx: 109.69, by: 559.25 } },
    leg_left: { canvas: null as never, outline: legL, anchor: { x: 46.14, y: 516.83, bx: 570.31, by: 557.72 } },
  }
  // x del bordo verso il centro del capo alla quota y (dir 1: gamba a sinistra nella vista)
  const edgeAt = (poly: [number, number][], y: number, dir: 1 | -1) => {
    let best = -Infinity * dir
    for (let i = 0; i < poly.length; i++) {
      const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length]
      if ((y1 - y) * (y2 - y) > 0 || y1 === y2) continue
      const x = x1 + (x2 - x1) * (y - y1) / (y2 - y1)
      best = dir > 0 ? Math.max(best, x) : Math.min(best, x)
    }
    return best
  }
  for (const side of ['front', 'back'] as const) {
    const [l, r] = bottomView(fp, side)?.parts.map((p) => p.outline as [number, number][]) ?? []
    if (!l || !r) { fail(`pantaloncino in piano (${side}): vista mancante`); continue }
    const minY = Math.min(...l.map((p) => p[1]))
    const overlaps = [-10, -44, -150].map((y) => edgeAt(l, y, 1) - edgeAt(r, y, -1))
    const hemGap = edgeAt(r, minY + 15, -1) - edgeAt(l, minY + 15, 1)
    overlaps.every((o) => o >= 0 && o <= 20) && hemGap > 40
      ? ok(`pantaloncino in piano (${side}): gambe unite sopra il cavallo, aperte di ${hemGap.toFixed(0)} mm in fondo`)
      : fail(JSON.stringify({ side, overlaps, hemGap }))
  }

  // davanti e dietro ricomposti dalle gambe: il pezzo su cui si misura in cm (riferimento al centro in vita)
  const L = { outline: legL as Vec[], anchor: fp.leg_left!.anchor }, R = { outline: legR as Vec[], anchor: fp.leg_right!.anchor }
  const pf = legPanelOutline(L, R, 'front')!, pk = legPanelOutline(L, R, 'back')!
  const bf = bounds(pf), bk = bounds(pk)
  // davanti: dal centro in vita all'orlo (51,8 cm), fino al fianco a metà dell'orlo (29,5 cm dal centro);
  // sopra il cavallo le gambe sono unite, sotto si aprono
  near(bf.minY, -518.2, 1) && near(bf.maxX, 294.5, 3) && near(bk.minY, -559.2, 1) && near(bk.maxY, 0, 1)
    && pointInPolygon([0, -10], pf) && pointInPolygon([0, -300], pf) && !pointInPolygon([0, -450], pf) && pointInPolygon([150, -450], pf)
    ? ok(`gambe ricomposte: davanti ${(bf.width / 10).toFixed(1)}×${(bf.height / 10).toFixed(1)} cm, dietro ${(bk.width / 10).toFixed(1)}×${(bk.height / 10).toFixed(1)} cm`)
    : fail(JSON.stringify({ bf, bk }))
  const zp = (zone: 'leg_left' | 'leg_right', leg: typeof L) => ({ kitItemId: 'k', zone, size: 'M', name: zone, ...leg })
  const ref = referencePiece([zp('leg_left', L), zp('leg_right', R)], 'front', 'k')
  ref?.fromLegs && ref.size === 'M' && ref.anchor.x === 0 && ref.anchor.y === 0 && referencePiece([zp('leg_left', L)], 'front', 'k') === null
    ? ok('pantaloncino: il davanti di riferimento sono le gambe ricomposte (servono entrambe)') : fail(JSON.stringify(ref?.anchor))
  // corrispondenza con la sagoma del modello 3D: vita, cavallo e orlo coincidono, andata e ritorno
  const sil = virtualPiece('shorts', 'front', null).outline
  const toPanel = bottomMapping(sil, pf), toSil = bottomMapping(pf, sil)
  const silCrotch = (() => { const ys = sil.filter((q) => Math.abs(q[0]) < 1).map((q) => q[1]).sort((a, b) => b - a); return ys })()
  const pts: Vec[] = [[0, -5], [90, -120], [-90, -120], [120, -330], [-110, -330], [60, -200]]
  const back = pts.map((q) => toSil(toPanel(q)))
  const same = bottomMapping(pf, pf)([120, -400])
  back.every((q, i) => Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]) < 0.5) && near(toPanel([0, 0])[1], 0, 0.5) && near(same[0], 120, 0.5) && near(same[1], -400, 0.5)
    && pts.slice(1).every((q) => pointInPolygon(toPanel(q), pf))
    ? ok('sagoma ↔ gambe: i punti del capo cadono sul capo e tornano al punto di partenza') : fail(JSON.stringify({ back, same, silCrotch: silCrotch.slice(0, 3) }))
  // area dell'admin in basso sulla gamba della sagoma: in basso sulla gamba del cartamodello, non verso il cavallo
  const panelPiece = { outline: pf, anchor: { x: 0, y: 0 }, fromLegs: true }
  const nb = areaBoxCm({ side: 'front', x: 67.32, y: 61.77, width: 20.36, height: 20.12 }, 'shorts', panelPiece)
  const m = silhouetteMap('shorts', 'front', panelPiece)
  nb && nb.x1 > 8 && nb.x2 < 26 && nb.y1 > 33 && nb.y2 < 50 && m && near(m.toPiece(m.toSil([100, -250]))[0], 100, 0.5)
    ? ok(`numero del pantaloncino sulle gambe: ${nb.x1}…${nb.x2} cm dal centro, ${nb.y1}…${nb.y2} cm sotto la vita`) : fail(JSON.stringify(nb))
  // schede di posizionamento: sul davanti ricomposto della taglia di riferimento, non sulla sagoma
  const pcs = (['leg_left', 'leg_right'] as const).map((k) => ({ kitItemId: null, size: 'M', piece: k, name: k, quantity: 1, outline: (k === 'leg_left' ? legL : legR) as Vec[], anchor: fp[k]!.anchor, mirror: false, grain_angle: 0 }))
  const sh = { id: 'p', name: 'S', product_type: 'simple', model_shape: 'shorts', sizes: ['M'], kit_items: [], customization_areas: [], print_zones: [] } as never
  const spec = buildPlan({
    product: sh, pieces: pcs, referenceSize: { main: 'M' }, baseColor: '#FFFFFF', secondaryColor: null, textStyle: { color: '#000000', outline: null, font: 'block' }, bleedMm: 0,
    config: { version: 1, optionValueIds: [], areas: {}, roster: [{ id: 'a', size: 'M', quantity: 1 }], elements: [{ id: 'g', kind: 'graphic', zone: 'front', asset: { bucket: 'b', path: 'x.png', width: 100, height: 100 }, xCm: 10, yCm: 40, widthCm: 8, rotation: 0, technique: 'sublimation' }] } as never,
  }).specs[0]
  spec && !spec.virtual && spec.size === 'M' && near(bounds(spec.outline).minY, -518.2, 1)
    ? ok('scheda del pantaloncino sulle gambe ricomposte della taglia di riferimento') : fail(JSON.stringify(spec && { v: spec.virtual, s: spec.size }))
}

console.log('\nPiù aree per lato (zaini, capi con zip)')
{
  const base = { product_id: 'p', kit_item_id: null, allow_graphic: true, allow_text: true, techniques: ['dtf'], sort_order: 0 }
  const zones = [
    { ...base, id: 't', zone: 'front', slot: 'top', label: 'Frontale superiore', x_cm: -14, y_cm: 4, width_cm: 28, height_cm: 25, max_items: 1 },
    { ...base, id: 'b', zone: 'front', slot: 'bottom', label: 'Frontale inferiore', x_cm: -14, y_cm: 33, width_cm: 28, height_cm: 11, max_items: 2 },
    { ...base, id: 's', zone: 'sleeve_left', slot: '', label: null, x_cm: -8, y_cm: 6, width_cm: 16, height_cm: 23, max_items: 1 },
  ] as never[]
  const tech = [{ code: 'dtf', name: 'DTF', min_price: 1.5, max_price: 5, all_over_only: false, is_active: true, sort_order: 0 }] as never
  findZone(zones, 'front', null, 'bottom')?.id === 'b' && findZone(zones, 'front', null)?.id === undefined && findZone(zones, 'sleeve_left', null, undefined)?.id === 's'
    ? ok('l’area si trova per lato e chiave (assente = area unica del lato)') : fail('findZone')
  const el = (id: string, slot: string | undefined, yCm: number) => ({ id, kind: 'text', zone: 'front', slot, text: 'X', xCm: 0, yCm, widthCm: 10, heightCm: 4, rotation: 0, technique: 'dtf' }) as never
  const top1 = el('1', 'top', 10), bottom1 = el('2', 'bottom', 38), bottom2 = el('3', 'bottom', 38)
  const all = [top1, el('2', 'bottom', 36), el('3', 'bottom', 41)]
  elementIssues(top1, all, zones, tech, false).length === 0 && elementIssues(all[1], all, zones, tech, false).length === 0
    ? ok('una grafica sopra e due sotto la zip: ognuna nel limite della sua area') : fail(JSON.stringify(elementIssues(all[1], all, zones, tech, false)))
  elementIssues(top1, [top1, el('4', 'top', 20)], zones, tech, false).includes('too_many') ? ok('troppe grafiche nella stessa area: segnalato') : fail('too_many per area')
  elementIssues(el('5', 'top', 38), [], zones, tech, false).includes('outside') ? ok('grafica dell’area superiore spostata sotto la zip: fuori area') : fail('outside')
  elementIssues(el('6', undefined, 10), [], zones, tech, false).includes('no_zone') ? ok('grafica senza area su un lato con sole aree con nome: area non disponibile') : fail('no_zone')
  elementIssues(bottom1, [bottom1, bottom2], zones, tech, false).includes('overlap') ? ok('sovrapposizioni controllate su tutto il lato') : fail('overlap')
  zoneLabel('sleeve_left', 'backpack') === 'Laterale destro' && zoneLabel('sleeve_right', 'backpack') === 'Laterale sinistro' && zoneLabel('front', 'tshirt') === 'Davanti'
    && areaLabel({ zone: 'front', label: 'Frontale inferiore' }, 'backpack') === 'Frontale inferiore' && areaLabel({ zone: 'back', label: null }, 'tshirt') === 'Dietro'
    ? ok('nomi dei lati per sagoma (zaino: frontale e laterali) e nomi delle aree') : fail(`${zoneLabel('sleeve_left', 'backpack')} ${zoneLabel('front', 'tshirt')} ${areaLabel({ zone: 'back', label: null }, 'tshirt')}`)
  zoneReference('front', 'backpack') === 'Dal bordo superiore' && zoneReference('front', 'shorts') === 'Dalla vita' && zoneReference('sleeve_left', 'tshirt') === 'Dalla spalla'
    && zoneReference('front', 'hoodie') === 'Sotto il collo' && zoneAnchorText('sleeve_right', 'backpack') === 'centro del bordo superiore'
    ? ok('riferimento delle misure per sagoma: bordo superiore, vita, spalla, collo') : fail('zoneReference')
  const side = sidePanelMm('backpack')
  const sp = virtualPiece('backpack', 'sleeve_left', null)
  const sb = bounds(sp.outline)
  side && near(side.width, 159, 3) && near(side.height, 461, 3) && near(sb.width, side.width, 1) && sp.anchor.y === 0 && sidePanelMm('tshirt') === null
    ? ok(`fianco dello zaino: ${side.width}×${side.height} mm, riferimento al centro del bordo superiore`) : fail(JSON.stringify({ side, sb }))
  errorMessage('customization_not_allowed:CANARY').includes('consulenza') && errorMessage('too_many_in_zone:front:3').includes('3') && errorMessage('element_outside_zone:front').includes('esce')
    ? ok('errori del server sulle aree di stampa in italiano') : fail(errorMessage('too_many_in_zone:front:3'))
}

console.log('\nNomi e numeri: misure e logo nel numero')
{
  // cifre alte 100 (metriche come quelle del canvas, in unità del carattere di riferimento)
  const m = { left: 2, right: 98, ascent: 100, descent: 0, refAscent: 100, refDescent: 0 }
  const a = fitScale(m, 1000, 250, false)
  near(a.k, 2.5) && a.sx === 1 ? ok('cifre alte quanto il riquadro, larghezza naturale se c’è spazio') : fail(JSON.stringify(a))
  const b = fitScale(m, 180, 250, false)
  near(b.k, 2.5) && near(b.sx, 0.72, 0.01) ? ok('numero più largo del massimo: stretto, altezza invariata') : fail(JSON.stringify(b))
  const c = fitScale(m, 100, 250, false)
  c.sx === MIN_SQUEEZE && near(c.k * 100 * MIN_SQUEEZE, 100) ? ok(`oltre la stretta massima (${MIN_SQUEEZE}) il testo si rimpicciolisce`) : fail(JSON.stringify(c))

  // maschera sintetica: uno "0" ad anello (tratto inferiore spesso 24 px) e un "1" con la base
  const W = 260, H = 220, base = 210, dh = 200
  const mask = new Uint8Array(W * H)
  const set = (x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) mask[y * W + x] = 1 }
  set(10, 10, 110, 210); for (let y = 34; y < 186; y++) for (let x = 34; x < 86; x++) mask[y * W + x] = 0 // 0: anello
  set(170, 10, 200, 210); set(140, 186, 230, 210) // 1: gambo e base
  const spots = placeLogos(mask, W, H, [[0, 120], [130, 250]], 1, dh, base)
  const inside = (sp: { x: number; y: number; w: number; h: number }) => { for (let y = sp.y; y < sp.y + sp.h; y++) for (let x = sp.x; x < sp.x + sp.w; x++) if (!mask[y * W + x]) return false; return true }
  spots.length === 2 && spots.every(inside) && spots[0].h === spots[1].h ? ok(`un logo per cifra, tutto dentro il numero, stessa misura (${spots[0]?.h} px)`) : fail(JSON.stringify(spots))
  spots.length === 2 && near(spots[0].x + spots[0].w / 2, 60, 2) && near(spots[1].x + spots[1].w / 2, 185, 2) ? ok('centrato sul tratto in fondo: pancia dello 0 e base dell’1') : fail(JSON.stringify(spots))
  spots.length === 2 && spots.every((sp) => sp.y + sp.h >= base - 6) ? ok('in basso, alla base delle cifre') : fail(JSON.stringify(spots))
  spots.length === 2 && spots[0].h <= 24 && spots[0].h >= 10 ? ok('alto quanto entra nel tratto inferiore (con margine)') : fail(JSON.stringify(spots[0]))
  placeLogos(new Uint8Array(W * H), W, H, [[0, 120]], 1, dh, base).length === 0 ? ok('nessun posto dentro la cifra: nessun logo') : fail('logo fuori')
}

console.log('\nPagine che non si scaricano')
{
  // browser simulato: archivio di sessione e ricarica della pagina
  const store = new Map<string, string>()
  let reloads = 0
  Object.assign(globalThis, {
    sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
    window: { location: { reload: () => { reloads++ } } },
  })
  const chunkErr = new TypeError('error loading dynamically imported module: http://localhost:5173/src/features/cart/CartPage.tsx')
  isChunkLoadError(chunkErr) && isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: /assets/CartPage-abc.js')) && isChunkLoadError(new TypeError('Importing a module script failed.'))
    && !isChunkLoadError(new Error('Failed to fetch')) && !isChunkLoadError(null)
    ? ok('riconosce i moduli non scaricati (Firefox, Chrome, Safari) e non gli altri errori') : fail('isChunkLoadError')
  let settled = false
  void retryImport(() => Promise.reject(chunkErr))().then(() => { settled = true }, () => { settled = true })
  await new Promise((r) => setTimeout(r, 10))
  reloads === 1 && !settled ? ok('primo errore: ricarica la pagina una volta e resta in attesa') : fail(JSON.stringify({ reloads, settled }))
  const second = await retryImport(() => Promise.reject(chunkErr))().then(() => 'ok', (e: unknown) => e)
  reloads === 1 && second === chunkErr ? ok('di nuovo entro 30 s: niente ciclo di ricariche, l’errore passa alla pagina d’errore') : fail(JSON.stringify({ reloads }))
  const other = new Error('boom')
  const third = await retryImport(() => Promise.reject(other))().then(() => 'ok', (e: unknown) => e)
  third === other && reloads === 1 ? ok('un errore nel codice della pagina non provoca ricariche') : fail('other error')
  const good = await retryImport(() => Promise.resolve({ default: 1 }))()
  good.default === 1 ? ok('pagina scaricata: passa invariata') : fail('good import')
  errorMessage(chunkErr).includes('ricarica la pagina') ? ok('messaggio leggibile anche per i download dei file di stampa') : fail(errorMessage(chunkErr))
}

console.log('\nListino kit gara (prezzi come public.line_pricing, IVA, composizioni)')
{
  const kitItem = (id: string, label: string, model_shape: string, sizes: string[]) => ({ id, kit_id: 'k', component_product_id: null, label, model_shape, quantity: 1, sizes, sort_order: 0, all_over_enabled: true })
  const value = (id: string, label: string, price_delta: number, kit_modes: Record<string, string>) => ({ id, option_id: 'o', label, price_delta, color_hex: null, sort_order: 0, is_active: true, kit_modes })
  const kit = {
    id: 'k', name: 'Divisa', product_type: 'kit', base_price: 10, model_shape: 'tshirt', sizes: [], min_quantity: 1,
    size_surcharges: { '3XL': 3, '4XL': 3, '5XL': 3 }, small_order_qty: 5, small_order_surcharge: 5, promo_free_every: 30,
    product_garment_types: [], product_variants: [], price_tiers: [], print_zones: [
      { id: 'zt', product_id: 'k', kit_item_id: 'top', zone: 'front', x_cm: -15, y_cm: 5, width_cm: 30, height_cm: 40, max_items: 20, allow_graphic: true, allow_text: true, techniques: ['sublimation'], sort_order: 0 },
      { id: 'zs', product_id: 'k', kit_item_id: 'short', zone: 'front', x_cm: -12, y_cm: 3, width_cm: 11, height_cm: 11, max_items: 20, allow_graphic: true, allow_text: true, techniques: ['sublimation'], sort_order: 0 },
    ],
    kit_items: [kitItem('top', 'Maglia', 'tshirt', ['S', 'M', '3XL', '5XL']), kitItem('short', 'Pantaloncino', 'shorts', ['S', 'M', '3XL'])],
    customization_areas: [
      { id: 'nt', product_id: 'k', kit_item_id: 'top', name: 'Numero retro', area_type: 'number', side: 'back', is_active: true, price_delta: 0 },
      { id: 'ns', product_id: 'k', kit_item_id: 'short', name: 'Numero pantaloncino', area_type: 'number', side: 'front', is_active: true, price_delta: 0 },
    ],
    product_options: [{ id: 'o', product_id: 'k', name: 'Composizione', help_text: null, is_required: true, is_multiple: false, sort_order: 0, product_option_values: [
      value('full', 'Completo Full', 13, {}), value('mix', 'Completo Mix', 8, { short: 'plain' }),
      value('top', 'Solo maglia', 5, { short: 'off' }), value('short', 'Solo pantaloncino', 0, { top: 'off' }),
    ] }],
  } as never
  const rows = (n: number, sizes: (i: number) => Record<string, string>) => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, number: String(i + 1), sizes: sizes(i), quantity: 1 }))
  const both = () => ({ top: 'M', short: 'M' })
  const cfg = (val: string, roster: ReturnType<typeof rows>, extra = {}) => ({ version: 1, optionValueIds: [val], areas: {}, roster, ...extra }) as never
  const price = (c: never) => computePrice(kit, c, 1, [])

  const t10 = price(cfg('full', rows(10, both)))
  t10.unit === 23 && t10.total === 230 && !t10.extras.length ? ok('Completo Full: 10 × 23 = 230 €, nessun supplemento') : fail(JSON.stringify(t10))
  const units = ['mix', 'top', 'short'].map((v) => price(cfg(v, rows(6, () => (v === 'top' ? { top: 'M' } : v === 'short' ? { short: 'M' } : both())))).unit)
  units.join() === '18,15,10' ? ok('Completo Mix 18 €, solo maglia 15 €, solo pantaloncino 10 €') : fail(units.join())
  const big = price(cfg('full', rows(6, (i) => (i === 0 ? { top: '3XL', short: '3XL' } : i === 1 ? { top: '5XL', short: 'M' } : both()))))
  big.total === 144 && big.extras.find((e) => e.kind === 'size')?.amount === 6 ? ok('taglie 3XL–5XL: +3 € una volta per completo (144 €, come il database)') : fail(JSON.stringify(big.extras))
  const small = price(cfg('full', rows(4, both)))
  small.total === 112 && small.extras.find((e) => e.kind === 'small')?.amount === 20 ? ok('sotto 5 pezzi: +5 € a pezzo (112 €)') : fail(JSON.stringify(small))
  price(cfg('full', rows(5, both))).total === 115 ? ok('da 5 pezzi: prezzo di listino') : fail('5 pezzi')
  const p30 = price(cfg('full', rows(30, both)))
  const p61 = price(cfg('mix', rows(61, both)))
  const s30 = price(cfg('top', rows(30, () => ({ top: 'M' }))))
  p30.total === 667 && p30.promo?.free === 1 && p61.total === 18 * 59 && p61.promo?.free === 2 && p61.promo.toNext === 29 && s30.total === 450 && s30.promo === null
    ? ok('promo squadra: 30 completi → 1 omaggio, 61 Mix → 2 (29 al prossimo), solo maglie esclusi') : fail(JSON.stringify([p30.promo, p61.promo, s30.promo, p30.total, p61.total, s30.total]))
  const v = vatBreakdown(95, 22)
  v.vat === 20.9 && v.gross === 115.9 ? ok('IVA 22% su 95 € = 20,90 → 115,90 (come il trigger orders_totals)') : fail(JSON.stringify(v))

  const modes = kitItemModes(kit, { optionValueIds: ['mix'] } as never)
  const eff = withKitModes(kit, kitItemModes(kit, { optionValueIds: ['top'] } as never)) as unknown as { kit_items: { id: string }[]; customization_areas: { id: string }[]; print_zones: { id: string }[] }
  modes.short === 'plain' && eff.kit_items.map((k) => k.id).join() === 'top' && eff.customization_areas.map((a) => a.id).join() === 'nt' && eff.print_zones.map((z) => z.id).join() === 'zt'
    ? ok('Solo maglia: pantaloncino fuori da capi, aree e zone di stampa del configuratore') : fail(JSON.stringify({ modes, eff }))
  const dirty = cfg('mix', rows(2, both), {
    areas: { nt: { enabled: true }, ns: { enabled: true } },
    elements: [{ id: 'e', kind: 'logo', zone: 'front', kitItemId: 'short', xCm: 0, yCm: 3, widthCm: 5, rotation: 0 }],
    allOver: [{ kitItemId: 'short', asset: { bucket: 'customer-uploads', path: 'u/a.png', name: 'a.png' } }],
    bands: [{ kitItemId: 'short', mode: 'color', color: '#000000' }],
  })
  const clean = stripForKitModes(kit, dirty) as unknown as { areas: Record<string, unknown>; elements: unknown[]; allOver: unknown[]; bands: unknown[]; roster: { sizes: Record<string, string> }[] }
  !clean.areas.ns && !!clean.areas.nt && !clean.elements.length && !clean.allOver.length && !clean.bands.length && clean.roster[0].sizes.short === 'M'
    ? ok('Completo Mix: via stampe, numero e fasce del pantaloncino; la sua taglia resta') : fail(JSON.stringify(clean))
  const soloTop = stripForKitModes(kit, cfg('top', rows(1, both))) as unknown as { roster: { sizes: Record<string, string> }[] }
  soloTop.roster[0].sizes.short === undefined && soloTop.roster[0].sizes.top === 'M' ? ok('Solo maglia: taglia del pantaloncino tolta dal roster') : fail(JSON.stringify(soloTop.roster))

  const sum = sizeSummary([
    { sizes: { top: 'M', short: 'L' }, quantity: 2, number: '10' }, { sizes: { top: '3XL', short: 'L' }, quantity: 1, number: '7' }, { sizes: { top: 'S', short: 'S' }, quantity: 1, number: '1' },
  ], [{ id: 'top', label: 'Maglia' }, { id: 'short', label: 'Pantaloncino' }])
  sum.length === 2 && sum[0].sizes.map((e) => `${e.size}:${e.pieces}:${e.numbers.join('/')}`).join() === 'S:1:1,M:2:10,3XL:1:7' && sum[1].sizes.map((e) => `${e.size}:${e.pieces}`).join() === 'S:1,L:3' && sum[1].pieces === 4
    ? ok('riepilogo taglie per componente, in ordine di taglia, con i numeri di maglia') : fail(JSON.stringify(sum))

  const plan = buildPlan({
    product: kit, config: cfg('mix', rows(1, both), { areas: { nt: { enabled: true } } }), pieces: [], referenceSize: {},
    baseColor: '#FFFFFF', secondaryColor: null, textStyle: { color: '#fff', outline: null, font: 'block' }, bleedMm: 5,
  })
  plan.warnings.some((w) => w.startsWith('Pantaloncino: in tinta unita')) && !plan.specs.some((x) => JSON.stringify(x).includes('Pantaloncino'))
    ? ok('produzione: il pantaloncino in tinta unita non si stampa (segnalato)') : fail(JSON.stringify(plan.warnings))

  whatsappLink('375 6474412') === 'https://wa.me/393756474412' && whatsappLink('+39 375 647 4412') === 'https://wa.me/393756474412' && whatsappLink('') === null
    ? ok('link WhatsApp dal numero del listino') : fail(String(whatsappLink('375 6474412')))
}

console.log('\nFile di produzione: versioni, Photoshop e testi vettoriali')
{
  // piano sintetico: un pezzo con un elemento per livello, un transfer per livello, una scheda
  const pl = (layer: Placement['layer'], label: string): Placement => ({ kind: layer === 'name' || layer === 'number' ? 'text' : 'image', layer, text: label, center: [0, 0], w: 10, h: 10, rotation: 0, label })
  const job = {
    id: 'j', kitItemId: null, componentLabel: 'Maglia', size: 'M', patternSize: 'M', piece: 'front', pieceName: 'Davanti', copy: 1, copies: 1, mirrored: false,
    playerName: 'ROSSI', playerNumber: '10', rosterIndex: 0, cut: [], bleed: [], fill: '#FFFFFF', allOver: null, band: null, origin: [0, 0],
    placements: [pl('logo', 'Logo'), pl('sponsor', 'Sponsor'), pl('name', 'ROSSI'), pl('number', '10')],
  } as unknown as PieceJob
  const tr = (layer: TransferItem['layer']) => ({ id: layer, componentLabel: 'Maglia', zone: 'front', label: layer, kind: 'image', layer, w: 1, h: 1, copies: 1 }) as TransferItem
  const sheet = { id: 's', items: [{ kind: 'logo' }, { kind: 'sponsor' }, { kind: 'text' }] } as unknown as SpecSheet
  const plan = { jobs: [job], transfers: [tr('logo'), tr('sponsor')], specs: [sheet], warnings: [] }
  const names = (v: Parameters<typeof planForVersion>[1]) => planForVersion(plan, v).jobs[0].placements.map((p) => p.layer).join()
  names('full') === 'logo,sponsor,name,number' && planForVersion(plan, 'full') === plan ? ok('versione completa: tutti gli elementi') : fail(names('full'))
  names('no_names') === 'logo,sponsor' && planForVersion(plan, 'no_names').jobs[0].playerName === null ? ok('loghi e sponsor, senza nomi e numeri (etichetta «capo N»)') : fail(names('no_names'))
  const ns = planForVersion(plan, 'no_sponsors')
  names('no_sponsors') === 'logo' && ns.transfers.map((t) => t.layer).join() === 'logo' && ns.specs[0].items.map((i) => i.kind).join() === 'logo,text'
    ? ok('senza nomi, numeri e sponsor: restano loghi, grafiche e testi (anche DTF e schede)') : fail(JSON.stringify(ns.specs))
  const bs = planForVersion(plan, 'base')
  names('base') === '' && !bs.transfers.length && !bs.specs.length && VERSION_LAYERS.base.length === 0
    ? ok('solo grafica all-over e dettagli: nessun elemento, transfer o scheda') : fail(JSON.stringify(bs))
  plan.jobs[0].placements.length === 4 ? ok('il piano completo non viene modificato') : fail('piano modificato')

  // PackBits
  const rnd = new Uint8Array(1000).map((_, i) => (i % 7 === 0 ? 5 : (i * 37) % 251))
  const flat = new Uint8Array(700).fill(9)
  const mixed = new Uint8Array([1, 1, 2, 3, 3, 3, 3, 4, 5, 5])
  ;[rnd, flat, mixed, new Uint8Array([7]), new Uint8Array([7, 7])].every((x) => unpackBits(packBits(x), x.length).every((v, i) => v === x[i]))
    ? ok('RLE PackBits: compressione reversibile') : fail('packbits')
  packBits(flat).length <= 12 ? ok(`riga di colore pieno compressa (${packBits(flat).length} byte su ${flat.length})`) : fail(String(packBits(flat).length))

  // PSD: documento 6×4 a 150 dpi, un gruppo con due livelli (uno nascosto) e un fondo
  const px = (w: number, h: number, rgba: number[]) => { const a = new Uint8Array(w * h * 4); for (let i = 0; i < w * h; i++) a.set(rgba, i * 4); return a }
  const bytes = (() => {
    const parts = writePsd({
      width: 6, height: 4, dpi: 150,
      nodes: [
        { type: 'group', name: 'Giocatori', open: true, children: [
          { type: 'layer', name: 'Numero 10', left: 1, top: 1, width: 2, height: 2, rgba: px(2, 2, [255, 0, 0, 255]) },
          { type: 'layer', name: 'Numero 7 · più', left: 3, top: 1, width: 2, height: 2, rgba: px(2, 2, [0, 0, 255, 255]), hidden: true },
        ] },
        { type: 'layer', name: 'Fondo', left: 0, top: 0, width: 6, height: 4, rgba: px(6, 4, [0, 128, 0, 128]) },
      ],
      composite: px(6, 4, [0, 0, 0, 0]),
    })
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
    let o = 0
    for (const p of parts) { out.set(p, o); o += p.length }
    return out
  })()
  // lettore minimo
  const dv = new DataView(bytes.buffer)
  let o = 0
  const u8 = () => bytes[o++], u16 = () => { const v = dv.getUint16(o); o += 2; return v }, i16 = () => { const v = dv.getInt16(o); o += 2; return v }
  const u32 = () => { const v = dv.getUint32(o); o += 4; return v }, str = (n: number) => { const t = String.fromCharCode(...bytes.subarray(o, o + n)); o += n; return t }
  const sig = str(4), ver = u16(); o += 6
  const channels = u16(), H = u32(), W = u32(), depth = u16(), mode = u16()
  sig === '8BPS' && ver === 1 && channels === 3 && W === 6 && H === 4 && depth === 8 && mode === 3 ? ok('PSD: intestazione RGB 8 bit con le misure del documento') : fail(`${sig} ${W}x${H}`)
  u32() // dati del modo colore (lunghezza 0)
  const resLen = u32(), resEnd = o + resLen
  const resSig = str(4), resId = u16(); o += 2
  o += 4
  const dpiRead = u32() / 65536
  o = resEnd
  resSig === '8BIM' && resId === 1005 && dpiRead === 150 ? ok('PSD: risoluzione 150 dpi (scala reale in Photoshop)') : fail(`${resSig} ${resId} ${dpiRead}`)
  const lmEnd = o + 4 + u32()
  o += 4
  const count = i16()
  const recs: { name: string; top: number; left: number; flags: number; lens: number[]; uni: string; lsct: number | null; rect: number[] }[] = []
  for (let r = 0; r < count; r++) {
    const rect = [u32(), u32(), u32(), u32()]
    const nch = u16()
    const lens: number[] = []
    for (let c = 0; c < nch; c++) { i16(); lens.push(u32()) }
    o += 8 // firma e metodo di fusione
    o += 2
    const flags = u8(); o += 1
    const exEnd = o + 4 + u32()
    const maskLen = u32(); o += maskLen // maschera
    const blendLen = u32(); o += blendLen // intervalli di fusione
    const nl = u8(); const name = str(nl); o += (4 - ((nl + 1) % 4)) % 4
    let uni = '', lsct: number | null = null
    while (o < exEnd) {
      str(4); const key = str(4); const len = u32(); const end = o + len
      if (key === 'luni') { const n = u32(); for (let i = 0; i < n; i++) uni += String.fromCharCode(u16()) }
      if (key === 'lsct') lsct = u32()
      o = end
    }
    o = exEnd
    recs.push({ name, top: rect[0], left: rect[1], flags, lens, uni, lsct, rect })
  }
  // dati dei canali: verifica del rosso di "Numero 10"
  const chData: Uint8Array[][] = []
  for (const r of recs) {
    const list: Uint8Array[] = []
    const h = r.rect[2] - r.rect[0], w = r.rect[3] - r.rect[1]
    for (const len of r.lens) {
      const start = o, comp = u16()
      if (comp === 1 && h > 0) {
        const counts = Array.from({ length: h }, () => u16())
        const rows = counts.map((n) => { const row = unpackBits(bytes.subarray(o, o + n), w); o += n; return row })
        const ch = new Uint8Array(w * h)
        rows.forEach((row, y) => ch.set(row, y * w))
        list.push(ch)
      }
      o = start + len
    }
    chData.push(list)
  }
  const order = recs.map((r) => r.uni).join(' | ')
  order === 'Fondo | </Layer group> | Numero 7 · più | Numero 10 | Giocatori'
    ? ok('PSD: livelli dal basso, gruppo con marcatori di inizio e fine, nomi Unicode') : fail(order)
  recs[1].lsct === 3 && recs[4].lsct === 1 && (recs[2].flags & 2) === 2 && (recs[3].flags & 2) === 0
    ? ok('PSD: cartella aperta e livello nascosto') : fail(JSON.stringify(recs.map((r) => [r.lsct, r.flags])))
  const n10 = recs.findIndex((r) => r.uni === 'Numero 10')
  recs[n10].left === 1 && recs[n10].top === 1 && chData[n10][1]?.every((v) => v === 255) && chData[n10][0]?.every((v) => v === 255) && chData[n10][3]?.every((v) => v === 0)
    ? ok('PSD: posizione e pixel del livello (alfa, rosso, blu) riletti uguali') : fail(JSON.stringify(chData[n10]))
  o = lmEnd
  const compComp = u16()
  const counts = Array.from({ length: 3 * 4 }, () => u16())
  const red = unpackBits(bytes.subarray(o, o + counts[0]), 6)
  compComp === 1 && red.every((v) => v === 255) ? ok('PSD: composita appiattita su bianco') : fail(String(red))

  alphaBox(px(4, 3, [0, 0, 0, 0]).map((v, i) => (i === (1 * 4 + 2) * 4 + 3 ? 255 : v)), 4, 3)?.left === 2 && alphaBox(px(2, 2, [0, 0, 0, 0]), 2, 2) === null
    ? ok('ritaglio dei livelli sui pixel disegnati') : fail('alphaBox')

  // testo vettoriale con i caratteri dell'anteprima (Archivo e Inter variabili)
  const file = (p: string) => new Uint8Array(readFileSync(`node_modules/@fontsource-variable/${p}`))
  const fonts = parseTextFonts({
    archivo: [file('archivo/files/archivo-latin-wdth-normal.woff2'), file('archivo/files/archivo-latin-ext-wdth-normal.woff2')],
    inter: [file('inter/files/inter-latin-wght-normal.woff2'), file('inter/files/inter-latin-ext-wght-normal.woff2')],
  })
  const style = { color: '#FFFFFF', outline: null, font: 'block' as const }
  const n = vectorText('10', 'number', 300, 250, style, fonts)!
  const nb = pathBox(n.path)
  n.path.length > 10 && n.path.some((c) => c[0] === 'C' || c[0] === 'L') && nb.minY >= -0.5 && nb.maxY <= 250.5 && near(nb.maxY - nb.minY, 250, 8) && near((nb.minX + nb.maxX) / 2, 150, 3)
    ? ok(`numero in tracciati: alto quanto il riquadro e centrato (${(nb.maxY - nb.minY).toFixed(1)} mm)`) : fail(JSON.stringify(nb))
  const long = pathBox(vectorText('MARCHETTI', 'name', 360, 70, style, fonts)!.path)
  near(long.maxX - long.minX, 360, 0.5) && near(long.maxY - long.minY, 70, 4) ? ok('nome lungo stretto in larghezza dentro il riquadro, altezza invariata') : fail(JSON.stringify(long))
  const wide = pathBox(vectorText('ROSSI', 'name', 400, 70, { ...style, font: 'wide' }, fonts)!.path), cond = pathBox(vectorText('ROSSI', 'name', 400, 70, { ...style, font: 'condensed' }, fonts)!.path)
  wide.maxX - wide.minX > (cond.maxX - cond.minX) * 1.3 ? ok('caratteri Largo e Stretto: larghezze diverse dello stesso carattere variabile') : fail(`${wide.maxX - wide.minX} ${cond.maxX - cond.minX}`)
  const ol = vectorText('8', 'number', 200, 200, { ...style, outline: '#000000' }, fonts)!
  const ob = pathBox(ol.path)
  ol.outline && ob.minY - ol.outline.width / 2 >= -0.5 && ob.maxY + ol.outline.width / 2 <= 200.5 ? ok('contorno dentro le misure del riquadro') : fail(JSON.stringify([ob, ol.outline]))
  const accent = vectorText('ŁUKASZ NOVÁK', 'name', 300, 60, style, fonts)
  accent && accent.path.length > 20 ? ok('lettere accentate e dell’Europa dell’Est (latino esteso)') : fail('accenti')
  const free = pathBox(vectorText('A.S.D. ROMA', 'text', 200, 40, { ...style, font: 'classic' }, fonts)!.path)
  free.minX >= 0 && free.maxX <= 200 && free.minY >= 0 && free.maxY <= 40 ? ok('testo delle aree di stampa centrato nel riquadro') : fail(JSON.stringify(free))
  vectorText('   ', 'name', 100, 50, style, fonts) === null ? ok('testo vuoto: nessun tracciato') : fail('vuoto')
}

console.log(failures ? `\n${failures} TEST FALLITI` : '\nTutti i test superati')
process.exit(failures ? 1 : 0)
