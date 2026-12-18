import { useCallback, useEffect, useMemo, useState } from 'react'
import type {
  AssetRef, AreaConfig, BandConfig, Configuration, PatternSpec, PlacedElement, PrintZone, RosterEntry, SectionKey, StripesConfig, TextStyle, ZoneLayout,
} from '@/types/config'
import { emptyConfiguration } from '@/types/config'
import type { CustomizationArea, CustomizationAsset, ModelShape, PrintTechnique, PrintZoneRow, ProductDetail, QualitySettings } from '@/types/db'
import { computePrice, configQuantity } from '@/lib/pricing'
import { kitItemModes, stripForKitModes, withKitModes } from '@/lib/kitModes'
import { evaluateQuality, effectiveDpi, readImageInfo, type QualityReport } from '@/lib/imageQuality'
import { uid } from '@/lib/slug'
import { PUBLIC_BUCKET, UPLOADS_BUCKET } from '@/lib/storage'
import { centerIn, distribute, elementIssues, elementLabel, findZone, fitSize, heightOf, inArea, nextSlot, quickSpot, usableBox, zoneBox, type Box, type ElementIssue, type QuickSpot } from '@/lib/printing'
import { assetDisplayUrl, storeGraphic } from '@/features/cart/assets'
import { canvasToBlob, drawPanel, ensureFonts, guideColor, isDark, LIVE_PANEL_WIDTH, type PanelLayer } from './garment/panel'
import { areaBoxCm, drawSleeve, drawSleevePreview, silhouetteBands, silhouetteStripes, silhouetteUnitsPerMm, sleeveInfo, toSilhouette, virtualPiece, withTextImages } from './garment/elements'
import { anchorOf, areaLabel, elementDpi, elementHeightCm, SECTION_LABEL, zoneLabel, zonePiece, type ZonePiece } from '@/lib/patterns/placement'
import { referencePiece } from '@/lib/patterns/legPanel'
import { bounds, type PieceKind, type Vec } from '@/lib/patterns/geometry'
import { hasStripes, stripeShapes } from '@/lib/patterns/bands'
import { defaultPalette, drawPatternCanvas, patternInfo, patternSvg, piecePattern, REFERENCE_REGION } from '@/lib/patterns/templates'
import { buildPlan, type ProductionPiece } from '@/lib/production/plan'
import { drawModelOverlay, drawPieceCanvas, modelOverlayItems, PIECE_CANVAS_KINDS, PIECE_MODELS, pieceCanvasBox, type PieceCanvases, type PieceCanvasKind, type PieceGuides, type PieceSet } from './garment/pieces'
import { MODEL_PIECES } from './garment/pieceModels'
import { getShape, isBottomShape, isSleevelessShape } from './garment/shapes'
import { hasSidePanels } from './garment/sidePanels'
import type { SideTurn } from './garment/GarmentViewer'
import { LOGO_MAX, textBoxCm } from '@/lib/textFit'
import { bottomView, composePanels, PIECE_MARGIN_MM, pieceImage, topView, type FlatPieces, type KitPanel } from './garment/flat'

const patternCache = new Map<string, HTMLCanvasElement>()
/**
 * Modello all-over come immagine per le anteprime proiettate (sagoma, maniche): il motivo è
 * disegnato in mm reali sul riquadro del pezzo indicato, poi steso sul pannello come le grafiche.
 */
function patternImage(spec: PatternSpec, piece: Pick<ZonePiece, 'outline' | 'anchor'>, origin: Vec): HTMLCanvasElement {
  const b = bounds(piece.outline)
  const key = `${spec.id}|${spec.colors.join(',')}|${spec.scale}|${spec.seed}|${[b.minX, b.minY, b.maxX, b.maxY, origin[0], origin[1]].map(Math.round).join(',')}`
  const hit = patternCache.get(key)
  if (hit) return hit
  const k = Math.min(1.6, 1400 / Math.max(b.width, b.height, 1)) // px per mm
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(b.width * k))
  c.height = Math.max(1, Math.round(b.height * k))
  const ctx = c.getContext('2d')
  if (ctx) drawPatternCanvas(ctx, piecePattern(spec, piece.outline, origin, 0), ([x, y]) => [(x - b.minX) * k, (b.maxY - y) * k])
  if (patternCache.size > 24) patternCache.delete(patternCache.keys().next().value!)
  patternCache.set(key, c)
  return c
}

const solidCache = new Map<string, HTMLCanvasElement>()
/** Immagine 1×1 di un colore pieno (colori per sezione, fasce colorate). */
export function solidImage(color: string): HTMLCanvasElement {
  let c = solidCache.get(color)
  if (!c) {
    c = document.createElement('canvas')
    c.width = c.height = 4
    const ctx = c.getContext('2d')
    if (ctx) { ctx.fillStyle = color; ctx.fillRect(0, 0, 4, 4) }
    solidCache.set(color, c)
  }
  return c
}

const ISSUE_TEXT: Record<ElementIssue, string> = {
  no_zone: 'l’area di stampa scelta non è disponibile: rimuovila',
  outside: 'esce dall’area di stampa: spostala o riducila',
  overlap: 'si sovrappone a un’altra area',
  overlap_fixed: 'si sovrappone a un logo, sponsor, nome o numero già scelto: spostala',
  technique: 'tecnica non disponibile in quest’area',
  category: 'questo tipo di contenuto non è ammesso in quest’area',
  too_many: 'troppe grafiche o testi in quest’area',
  empty_text: 'scrivi il testo',
}

export const DEFAULT_BASE = '#F4F4F2'

const round1 = (v: number) => Math.round(v * 10) / 10
/** Chiave della disposizione di un'area di stampa (lato e area del lato) per componente. */
const layoutKey = (zone: PrintZone, kit: string | null, slot?: string | null) => `${kit ?? 'main'}:${zone}${slot ? `:${slot}` : ''}`

/** Taglia già scelta dove ce n'è una sola (es. "Taglia unica" degli zaini), per articolo o componente del kit. */
export function singleSizes(product: ProductDetail): Pick<RosterEntry, 'size' | 'sizes'> {
  if (product.product_type === 'kit') {
    const one = Object.fromEntries(product.kit_items.filter((k) => k.sizes.length === 1).map((k) => [k.id, k.sizes[0]]))
    return Object.keys(one).length ? { sizes: one } : {}
  }
  return product.sizes.length === 1 ? { size: product.sizes[0] } : {}
}

export function usesRoster(product: ProductDetail) {
  return (
    product.product_type === 'kit' ||
    product.sizes.length > 0 ||
    product.customization_areas.some((a) => a.area_type === 'text' || a.area_type === 'number')
  )
}

/** Ricalcola qualità (dipende dalla scala applicata nell'area). */
export function assetQualityFor(asset: AssetRef, area: CustomizationArea, scale: number, settings: QualitySettings) {
  if (asset.isVector) return { quality: 'vector' as const, dpi: null }
  const fit = area.area_type === 'all_over' ? 'cover' : 'contain'
  const dpi = effectiveDpi(asset.width, asset.height, area.print_width_cm, area.print_height_cm, fit === 'cover' ? 1 : scale, fit)
  const quality = dpi >= settings.min_dpi ? 'ok' : dpi >= settings.warn_dpi ? 'warn' : 'poor'
  return { quality: quality as AssetRef['quality'], dpi }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = url
  })
}

export interface ValidationIssue { section: string; message: string }

const kitKey = (kit: string | null | undefined) => kit ?? '_'
/** Chiave immagine della grafica all-over: `ao:<componente>:main` o `ao:<componente>:<pezzo>`. */
export const allOverKey = (kit: string | null | undefined, zone: SectionKey | 'main') => `ao:${kitKey(kit)}:${zone}`

/** Tutti i file all-over della configurazione con la loro chiave immagine. */
function allOverAssets(config: Configuration): [string, AssetRef][] {
  const out: [string, AssetRef][] = []
  for (const ao of config.allOver ?? []) {
    out.push([allOverKey(ao.kitItemId, 'main'), ao.asset])
    for (const [zone, a] of Object.entries(ao.overrides ?? {})) if (a) out.push([allOverKey(ao.kitItemId, zone as PrintZone), a])
  }
  return out
}

/** Dimensioni in cm (larghezza, altezza) del contorno di un pezzo in mm. */
function pieceCm(piece: ZonePiece) {
  const xs = piece.outline.map((p) => p[0]), ys = piece.outline.map((p) => p[1])
  return { w: (Math.max(...xs) - Math.min(...xs)) / 10, h: (Math.max(...ys) - Math.min(...ys)) / 10 }
}

export function useConfigurator(
  rawProduct: ProductDetail,
  opts: { initial?: Configuration | null; userId: string | null; quality: QualitySettings; initialQuantity?: number; initialVariantId?: string | null; zones?: ZonePiece[]; techniques?: PrintTechnique[] },
) {
  const roster = usesRoster(rawProduct)
  const [config, setConfig] = useState<Configuration>(() => {
    const product = rawProduct
    if (opts.initial) return { ...emptyConfiguration(), ...opts.initial }
    const c = emptyConfiguration()
    c.garmentTypeId = product.product_garment_types?.[0]?.garment_type_id ?? null
    // colore scelto nella pagina prodotto (se valido), altrimenti il primo attivo
    c.variantId = product.product_variants.find((v) => v.is_active && v.id === opts.initialVariantId)?.id
      ?? product.product_variants.find((v) => v.is_active)?.id ?? null
    for (const o of product.product_options) {
      if (o.is_required && o.product_option_values?.[0]) c.optionValueIds.push(o.product_option_values[0].id)
    }
    for (const a of product.customization_areas) {
      if (a.area_type === 'text' || a.area_type === 'number') c.areas[a.id] = { enabled: a.is_required }
    }
    if (roster) {
      const rows = Math.max(1, product.min_quantity)
      c.roster = Array.from({ length: Math.min(rows, 30) }, () => ({ id: uid(), quantity: 1, ...singleSizes(product) }))
      if (rows > 30) c.roster[0].quantity = rows - 29
    }
    return c
  })
  // Opzioni dei kit (es. Completo Mix, Solo maglia): componenti esclusi o in tinta unita
  const kitModes = useMemo(() => kitItemModes(rawProduct, config), [rawProduct, config])
  const kitModesKey = JSON.stringify(kitModes)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const product = useMemo(() => withKitModes(rawProduct, kitModes), [rawProduct, kitModesKey])
  const [quantity, setQuantity] = useState(Math.max(opts.initialQuantity ?? 1, rawProduct.min_quantity))
  const [activeKitItem, setActiveKitItem] = useState<string | null>(product.kit_items[0]?.id ?? null)
  // componente visualizzato escluso dall'opzione scelta: passa al primo presente
  useEffect(() => {
    if (product.product_type === 'kit' && !product.kit_items.some((k) => k.id === activeKitItem)) setActiveKitItem(product.kit_items[0]?.id ?? null)
  }, [product, activeKitItem])
  const [view, setViewState] = useState<'front' | 'back'>('front')
  /** Vista di un fianco (laterali dello zaino); null = fronte o retro secondo `view`. */
  const [sideView, setSideView] = useState<SideTurn | null>(null)
  const setView = useCallback((v: 'front' | 'back') => { setSideView(null); setViewState(v) }, [])
  const [previewRow, setPreviewRow] = useState(0)
  const [highlightArea, setHighlightArea] = useState<string | null>(null)
  const [uploading, setUploading] = useState<Record<string, boolean>>({})
  const [images, setImages] = useState<Record<string, HTMLImageElement>>({})
  const [version, setVersion] = useState(0)
  const [guides, setGuides] = useState(true)

  const frontCanvas = useMemo(() => document.createElement('canvas'), [])
  const backCanvas = useMemo(() => document.createElement('canvas'), [])
  const sleeveLeftCanvas = useMemo(() => document.createElement('canvas'), [])
  const sleeveRightCanvas = useMemo(() => document.createElement('canvas'), [])
  /** Pezzi del cartamodello disegnati come nel file di produzione (modelli 3D ricostruiti dai pezzi). */
  const pieceCanvases = useMemo<PieceCanvases>(() => Object.fromEntries(PIECE_CANVAS_KINDS.map((k) => [k, document.createElement('canvas')])), [])

  const kitItem = product.kit_items.find((k) => k.id === activeKitItem) ?? null
  const firstKitItem = product.kit_items[0]?.id ?? null
  const shape: ModelShape = (kitItem?.model_shape ?? product.model_shape) as ModelShape

  /** Aree del componente attualmente visualizzato. */
  const areas = useMemo(() => {
    const active = product.customization_areas.filter((a) => a.is_active)
    if (product.product_type !== 'kit') return active
    return active.filter((a) => (a.kit_item_id ?? firstKitItem) === activeKitItem)
  }, [product, activeKitItem, firstKitItem])

  const variant = product.product_variants.find((v) => v.id === config.variantId) ?? null
  const baseColor = variant?.color_hex ?? config.baseColor ?? DEFAULT_BASE
  const secondaryColor = variant?.secondary_hex ?? null

  // Caricamento immagini delle aree ------------------------------------------------
  const assetKey = Object.entries(config.areas)
    .map(([id, a]) => `${id}:${a.enabled ? a.asset?.path ?? a.asset?.localKey ?? '' : ''}`)
    .concat((config.elements ?? []).map((e) => `el:${e.id}:${e.asset?.path ?? e.asset?.localKey ?? ''}`))
    .concat(allOverAssets(config).map(([k, a]) => `${k}:${a.path ?? a.localKey ?? ''}`))
    .concat((config.bands ?? []).map((b) => `band:${b.kitItemId ?? '_'}:${b.asset?.path ?? b.asset?.localKey ?? ''}`))
    .concat(config.numberLogo ? [`numberLogo:${config.numberLogo.path ?? config.numberLogo.localKey ?? ''}`] : [])
    .join('|')
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const next: Record<string, HTMLImageElement> = {}
      for (const b of config.bands ?? []) {
        if (b.mode !== 'graphic' || !b.asset) continue
        try {
          const url = await assetDisplayUrl(b.asset)
          if (url) next[`band:${b.kitItemId ?? '_'}`] = await loadImage(url)
        } catch { /* immagine non disponibile */ }
      }
      for (const [key, asset] of allOverAssets(config)) {
        if (asset.template) continue // disegnato dal motivo, il file serve solo all'archivio
        try {
          const url = await assetDisplayUrl(asset)
          if (url) next[key] = await loadImage(url)
        } catch { /* immagine non disponibile */ }
      }
      for (const [id, a] of Object.entries(config.areas)) {
        if (!a.enabled || !a.asset) continue
        try {
          const url = await assetDisplayUrl(a.asset)
          if (url) next[id] = await loadImage(url)
        } catch { /* immagine non disponibile */ }
      }
      for (const e of config.elements ?? []) {
        if (!e.asset) continue
        try {
          const url = await assetDisplayUrl(e.asset)
          if (url) next[`el:${e.id}`] = await loadImage(url)
        } catch { /* immagine non disponibile */ }
      }
      if (config.numberLogo) {
        try {
          const url = await assetDisplayUrl(config.numberLogo)
          if (url) next.numberLogo = await loadImage(url)
        } catch { /* immagine non disponibile */ }
      }
      if (!cancelled) setImages(next)
    })()
    return () => { cancelled = true }
  }, [assetKey])

  // Aree di stampa del cliente ------------------------------------------------------
  const zones = opts.zones ?? []
  const techniques = opts.techniques ?? []
  const elementKit = product.product_type === 'kit' ? activeKitItem : null
  const shapeOf = useCallback((kit: string | null) =>
    ((kit ? product.kit_items.find((k) => k.id === kit)?.model_shape : null) ?? product.model_shape) as ModelShape, [product])
  /**
   * Pezzo della zona: quello del cartamodello (per pantaloncini e pantaloni davanti e dietro ricomposti
   * dalle gambe) o, in mancanza, un pezzo indicativo dalla sagoma.
   */
  const pieceFor = useCallback((zone: PrintZone, kit: string | null): ZonePiece =>
    referencePiece(zones, zone, kit) ?? virtualPiece(shapeOf(kit), zone, kit), [zones, shapeOf])
  /** Zone di stampa (area massima) del componente visualizzato. */
  const printZones = useMemo(() => (product.print_zones ?? []).filter((z) => (z.kit_item_id ?? null) === elementKit), [product.print_zones, elementKit])
  const printEnabled = printZones.length > 0
  /**
   * Aree fisse dell'admin (loghi, sponsor, nomi, numeri) attivate dal cliente sul lato indicato, in
   * cm dal riferimento: le aree di stampa non possono sovrapporsi.
   */
  const blockedFor = useCallback((zone: PrintZone, kit: string | null): Box[] => {
    if (zone !== 'front' && zone !== 'back') return []
    const piece = pieceFor(zone, kit)
    const shp = shapeOf(kit)
    return product.customization_areas
      .filter((a) => a.is_active && a.area_type !== 'all_over' && a.side === zone && config.areas[a.id]?.enabled
        && (product.product_type !== 'kit' || (a.kit_item_id ?? firstKitItem) === kit))
      .map((a) => areaBoxCm(a, shp, piece))
      .filter((b): b is Box => !!b)
  }, [product, config.areas, pieceFor, shapeOf, firstKitItem])
  /** Spazio utilizzabile di una zona: l'area massima meno le fasce occupate dalle aree fisse in uso. */
  const usableFor = useCallback((zone: PrintZone, kit: string | null, slot = ''): Box | null => {
    const z = findZone(product.print_zones ?? [], zone, kit, slot)
    return z ? usableBox(zoneBox(z), blockedFor(zone, kit)) : null
  }, [product.print_zones, blockedFor])
  const layoutOf = useCallback((zone: PrintZone, kit: string | null, slot = ''): ZoneLayout => config.printLayouts?.[layoutKey(zone, kit, slot)] ?? 'free', [config.printLayouts])
  /** Ridistribuisce in parti uguali le aree dell'area di stampa secondo la disposizione (nulla se libera). */
  const relayout = useCallback((els: PlacedElement[], zone: PrintZone, kit: string | null, layout: ZoneLayout, slot = ''): PlacedElement[] => {
    const box = usableFor(zone, kit, slot)
    if (layout === 'free' || !box) return els
    const mine = els.filter((e) => e.technique && inArea(e, zone, slot, kit))
    const pos = distribute(box, mine, layout)
    return els.map((e) => {
      const p = pos.get(e.id)
      if (!p) return e
      const next = { ...e, ...p }
      if (next.asset && (next.widthCm !== e.widthCm || next.heightCm !== e.heightCm)) next.asset = { ...next.asset, acknowledgedLowQuality: false }
      return next
    })
  }, [usableFor])
  const allOverAllowedFor = useCallback((kit: string | null) =>
    !!product.all_over_enabled && (!kit || product.kit_items.find((k) => k.id === kit)?.all_over_enabled !== false), [product])
  /** Tecniche ammesse in una zona (la sublimazione solo dove è consentito l'all-over). */
  const techniquesFor = useCallback((z: PrintZoneRow) => techniques.filter((t) =>
    t.is_active && z.techniques.includes(t.code) && (!t.all_over_only || allOverAllowedFor(z.kit_item_id ?? null))), [techniques, allOverAllowedFor])
  const elements = config.elements ?? []
  const elementImages = useMemo(() => {
    const out: Record<string, CanvasImageSource> = {}
    for (const e of elements) if (images[`el:${e.id}`]) out[e.id] = images[`el:${e.id}`]
    return withTextImages(elements, out)
  }, [elements, images])
  const silhouetteElements = useCallback((side: 'front' | 'back', forShape: ModelShape, kit: string | null) =>
    toSilhouette(forShape, side, elements.filter((e) => (e.kitItemId ?? null) === kit), pieceFor(side, kit), elementImages),
  [elements, pieceFor, elementImages])

  // Fasce su maniche o pantaloncino -------------------------------------------------
  const bandSource = product.product_type === 'kit' ? kitItem : product
  const bandEnabled = !!bandSource?.band_enabled
  const bandHeightCm = Number(bandSource?.band_height_cm ?? 4)
  const band = (config.bands ?? []).find((b) => (b.kitItemId ?? null) === elementKit) ?? null
  const isBottom = isBottomShape
  /** Fascia del componente indicato come immagine (colore pieno o grafica). */
  /** Righe del componente indicato (fascia in modalità righe), altrimenti null. */
  const bandStripes = useCallback((kit: string | null): StripesConfig | null => {
    const b = (config.bands ?? []).find((x) => (x.kitItemId ?? null) === kit)
    return b && b.mode === 'color' && hasStripes(b.stripes) ? b.stripes! : null
  }, [config.bands])
  const bandImage = useCallback((kit: string | null): CanvasImageSource | null => {
    const b = (config.bands ?? []).find((x) => (x.kitItemId ?? null) === kit)
    if (!b || bandStripes(kit)) return null
    if (b.mode === 'color') return b.color ? solidImage(b.color) : null
    return images[`band:${kit ?? '_'}`] ?? null
  }, [config.bands, images, bandStripes])

  /** Aree di stampa (spazio utilizzabile, cm dal riferimento) del lato indicato, per le guide. */
  const zoneBoxesFor = useCallback((zone: PrintZone): Box[] => printZones.filter((z) => z.zone === zone)
    .flatMap((z) => { const b = usableFor(zone, elementKit, z.slot); return b && b.x2 > b.x1 && b.y2 > b.y1 ? [b] : [] }), [printZones, usableFor, elementKit])
  /** Rettangoli delle aree massime di stampa del lato indicato, in unità della sagoma (guide). */
  const zoneRectsFor = useCallback((side: 'front' | 'back') => printZones.filter((z) => z.zone === side).flatMap((z) => {
    const u = usableBox(zoneBox(z), blockedFor(side, elementKit))
    const w = u.x2 - u.x1, h = u.y2 - u.y1
    if (w <= 0 || h <= 0) return []
    const pseudo: PlacedElement = { id: 'zone', kind: 'graphic', zone: side, kitItemId: elementKit, xCm: u.x1 + w / 2, yCm: u.y1 + h / 2, widthCm: w, heightCm: h, rotation: 0 }
    return toSilhouette(shape, side, [pseudo], pieceFor(side, elementKit), { zone: solidImage('#000000') }).map((r) => ({ cx: r.cx, cy: r.cy, w: r.w, h: r.h }))
  }), [printZones, elementKit, shape, pieceFor, blockedFor])

  // Grafica all-over ---------------------------------------------------------------
  // nei kit l'admin sceglie i componenti su cui è consentita (es. solo la maglia)
  const allOverEnabled = !!product.all_over_enabled && (product.product_type !== 'kit' || kitItem?.all_over_enabled !== false)
  const allOverKitCount = product.kit_items.filter((k) => k.all_over_enabled !== false).length
  const allOver = (config.allOver ?? []).find((x) => (x.kitItemId ?? null) === elementKit) ?? null
  /** Immagine all-over per un pezzo del componente indicato: la sostituzione, altrimenti la grafica del capo. */
  const allOverImage = useCallback((kit: string | null, zone: SectionKey): CanvasImageSource | null => {
    const ao = (config.allOver ?? []).find((x) => (x.kitItemId ?? null) === kit)
    if (!ao) return null
    const color = ao.colors?.[zone]
    if (color) return solidImage(color) // colore pieno al posto della grafica per questa sezione
    const asset = ao.overrides?.[zone] ?? ao.asset
    if (asset?.template) {
      // modello pronto: davanti e dietro sulla sagoma in mm (attorno al centro collo), maniche sul
      // loro pezzo, gambe sulla metà della sagoma
      if (zone === 'sleeve_left' || zone === 'sleeve_right') { const p = pieceFor(zone, kit); return patternImage(asset.template, p, anchorOf(p)) }
      const sil = virtualPiece(shapeOf(kit), zone === 'back' ? 'back' : 'front', kit)
      if (zone === 'front' || zone === 'back') return patternImage(asset.template, sil, [0, 0])
      const b = bounds(sil.outline)
      const half: Vec[] = zone === 'leg_right' ? [[b.minX, b.minY], [0, b.minY], [0, b.maxY], [b.minX, b.maxY]] : [[0, b.minY], [b.maxX, b.minY], [b.maxX, b.maxY], [0, b.maxY]]
      return patternImage(asset.template, { outline: half, anchor: { x: 0, y: 0 } }, [0, 0])
    }
    return (ao.overrides?.[zone] ? images[allOverKey(kit, zone)] : images[allOverKey(kit, 'main')]) ?? null
  }, [config.allOver, images, pieceFor, shapeOf])

  /**
   * Gambe del pantaloncino con grafica o colore diversi: metà sinistra e destra del pannello (viste
   * dall'esterno). Davanti la metà sinistra è la gamba destra di chi indossa, dietro la sinistra.
   */
  const legHalves = useCallback((kit: string | null, side: 'front' | 'back') => {
    const ao = (config.allOver ?? []).find((x) => (x.kitItemId ?? null) === kit)
    if (!ao) return null
    const pick = (leg: 'leg_left' | 'leg_right') => (ao.overrides?.[leg] || ao.colors?.[leg] ? allOverImage(kit, leg) : null)
    const left = pick(side === 'front' ? 'leg_right' : 'leg_left'), right = pick(side === 'front' ? 'leg_left' : 'leg_right')
    return left || right ? { left, right } : null
  }, [config.allOver, allOverImage])

  // Ricostruzione dai pezzi ----------------------------------------------------------
  /** Pezzi reali (taglia di riferimento) del componente visualizzato. */
  const realPieces = useMemo(() => (opts.zones ?? []).filter((z) => (z.kitItemId ?? null) === elementKit && !z.virtual), [opts.zones, elementKit])
  const pieceMode = !!PIECE_MODELS[shape]?.every((k) => realPieces.some((z) => z.zone === k))
  /** Livello delle fasce sui pezzi del modello 3D (solo per i modelli con i pezzi in pieceModels). */
  const overlayCanvases = useMemo<PieceCanvases>(() => Object.fromEntries(PIECE_CANVAS_KINDS.map((k) => [k, document.createElement('canvas')])), [])
  const pieceSet = useMemo<PieceSet>(() => ({
    canvases: pieceCanvases,
    overlays: Object.fromEntries(PIECE_CANVAS_KINDS.filter((k) => MODEL_PIECES[shape]?.[k]).map((k) => [k, overlayCanvases[k]!])),
    shapes: Object.fromEntries(realPieces.map((z) => [z.zone, { outline: z.outline, anchor: z.anchor }])),
  }), [pieceCanvases, realPieces, overlayCanvases, shape])
  /** Immagine caricata per una grafica (aree, aree di stampa, all-over, fasce), dal suo file. */
  const imageOf = useMemo(() => {
    const byFile = new Map<string, HTMLImageElement>()
    const keyOf = (a: AssetRef) => `${a.bucket}/${a.path ?? a.localKey ?? ''}`
    const put = (a: AssetRef | null | undefined, img: HTMLImageElement | undefined) => { if (a && img) byFile.set(keyOf(a), img) }
    for (const [id, a] of Object.entries(config.areas)) put(a.asset, images[id])
    for (const e of config.elements ?? []) put(e.asset, images[`el:${e.id}`])
    for (const [key, a] of allOverAssets(config)) put(a, images[key])
    for (const b of config.bands ?? []) put(b.asset, images[`band:${b.kitItemId ?? '_'}`])
    put(config.numberLogo, images.numberLogo)
    return (a: AssetRef) => byFile.get(keyOf(a)) ?? null
  }, [config, images])

  // Ridisegno pannelli --------------------------------------------------------------
  const row = config.roster[Math.min(previewRow, Math.max(0, config.roster.length - 1))]
  const buildLayers = useCallback(
    (forAreas: CustomizationArea[]): PanelLayer[] =>
      forAreas.map((area) => {
        const a = config.areas[area.id]
        const layer: PanelLayer = { area, scale: a?.scale ?? 1 }
        if (!a?.enabled) return layer
        if (area.area_type === 'text' || area.area_type === 'number') {
          layer.text = area.area_type === 'text' ? (row?.name || a.text || '').toUpperCase() : row?.number || ''
          // misure scelte dal cliente, in frazione di quelle di stampa dell'area
          const b = textBoxCm(area, a)
          layer.box = { sx: b.w / Number(area.print_width_cm), sy: b.h / Number(area.print_height_cm) }
        } else layer.image = images[area.id] ?? null
        return layer
      }),
    [config.areas, images, row],
  )

  useEffect(() => {
    let cancelled = false
    // Le modifiche ravvicinate (es. digitazione) vengono raggruppate: si disegna solo l'ultimo stato
    const timer = setTimeout(() => {
      void ensureFonts().then(() => {
        if (cancelled) return
        const layers = buildLayers(areas)
        // pannelli usati anche come texture 3D: senza ombreggiatura del contorno (la aggiunge la vista
        // piana) e con le guide solo sul lato inquadrato, così sui fianchi del modello, dove davanti e
        // dietro si fondono, non compaiono le guide dell'altro lato
        const bandImg = bandImage(elementKit)
        const st = bandStripes(elementKit)
        const bandsFor = (side: 'front' | 'back') => bandImg ? { image: bandImg, polys: silhouetteBands(shape, side, bandHeightCm * 10, isBottom(shape)) } : null
        const stripesFor = (side: 'front' | 'back') => st ? silhouetteStripes(shape, side, st, isBottom(shape)) : null
        const common = { shape, baseColor, secondaryColor, layers, textStyle: config.textStyle!, numberLogo: config.numberLogo ? imageOf(config.numberLogo) : null, highlightId: highlightArea, edges: false }
        const legs = (side: 'front' | 'back') => isBottom(shape) ? legHalves(elementKit, side) : null
        drawPanel(frontCanvas, { ...common, bands: bandsFor('front'), stripes: stripesFor('front'), side: 'front', guides: guides && view === 'front', allOver: allOverImage(elementKit, 'front'), allOverHalves: legs('front'), elements: silhouetteElements('front', shape, elementKit), zoneRects: guides ? zoneRectsFor('front') : [] }, LIVE_PANEL_WIDTH)
        drawPanel(backCanvas, { ...common, bands: bandsFor('back'), stripes: stripesFor('back'), side: 'back', guides: guides && view === 'back', allOver: allOverImage(elementKit, 'back'), allOverHalves: legs('back'), elements: silhouetteElements('back', shape, elementKit), zoneRects: guides ? zoneRectsFor('back') : [] }, LIVE_PANEL_WIDTH)
        for (const [zone, canvas] of [['sleeve_left', sleeveLeftCanvas], ['sleeve_right', sleeveRightCanvas]] as const) {
          // maniche: pezzo del cartamodello o pezzo indicativo; fascia o righe lungo la sommità e sul fondo (capi superiori)
          const sleeveBand = !isBottom(shape) ? bandImg : null
          const piece = pieceFor(zone, elementKit)
          drawSleeve(canvas, piece, elements.filter((e) => e.zone === zone && (e.kitItemId ?? null) === elementKit), elementImages,
            allOverImage(elementKit, zone), sleeveBand ? { image: sleeveBand, widthMm: bandHeightCm * 10 } : null,
            st && !isBottom(shape) ? stripeShapes(zone, piece, st, false) : null,
            guides ? { zones: zoneBoxesFor(zone), color: guideColor(baseColor) } : null)
        }
        if (pieceMode) {
          // ricostruzione dai pezzi: piano di produzione del capo in anteprima (riga del roster scelta)
          const pieces: ProductionPiece[] = realPieces.map((z) => ({
            kitItemId: z.kitItemId ?? null, size: z.size, piece: z.zone as PieceKind, name: z.name, quantity: 1,
            outline: z.outline, anchor: z.anchor, mirror: false, grain_angle: 0,
          }))
          const plan = buildPlan({
            product, config: { ...config, roster: row ? [{ ...row, quantity: 1 }] : [] }, pieces,
            referenceSize: { [elementKit ?? 'main']: pieces[0].size }, baseColor, secondaryColor,
            textStyle: config.textStyle!, bleedMm: 0, preview: true,
          })
          for (const kind of PIECE_CANVAS_KINDS) {
            const job = plan.jobs.find((j) => (j.kitItemId ?? null) === elementKit && j.piece === kind)
            const piece = realPieces.find((z) => z.zone === kind)
            // guide del lato inquadrato: sul davanti/dietro della maglia, su entrambe le gambe (misurate
            // dal centro davanti o dietro in vita)
            const leg = kind === 'leg_left' || kind === 'leg_right'
            const side = leg ? view : kind === 'front' || kind === 'back' ? kind : null
            const g: PieceGuides | null = guides && side && side === view && piece ? {
              anchor: anchorOf(piece, leg ? view : 'front'),
              zones: zoneBoxesFor(side),
              color: guideColor(baseColor),
              // come nella vista piana: un'area già compilata (nome, numero, grafica) non mostra più
              // guida né etichetta, salvo quando è selezionata (solo il contorno, senza nome)
              fixed: areas.filter((a) => a.side === side && a.area_type !== 'all_over')
                .flatMap((a) => {
                  const l = layers.find((x) => x.area.id === a.id)
                  const filled = !!l?.text || !!l?.image, hl = highlightArea === a.id
                  if (filled && !hl) return []
                  const bx = areaBoxCm(a, shape, pieceFor(side, elementKit))
                  return bx ? [{ name: filled ? '' : a.name, box: bx, highlight: hl }] : []
                }),
            } : null
            // fasce e righe sul pezzo del modello 3D, in un livello a parte con le UV del modello: restano
            // dritte e si incontrano sulla cucitura della spalla (il file di produzione usa quelle del cartamodello)
            const modelPiece = MODEL_PIECES[shape]?.[kind]
            if (modelPiece) {
              const band = job?.band
              const items = band ? modelOverlayItems(kind, modelPiece, band.shapes ? st : null, band.widthMm) : []
              drawModelOverlay(overlayCanvases[kind]!, modelPiece, !band ? null : band.shapes
                ? { shapes: items as { color: string; poly: Vec[] }[] }
                : { polys: items as Vec[][], color: band.color, image: band.asset ? imageOf(band.asset) : null })
            }
            const shown = job?.band && modelPiece ? { ...job, band: { ...job.band, polys: [], shapes: [] } } : job
            if (shown) drawPieceCanvas(pieceCanvases[kind]!, shown, imageOf, config.textStyle!, g)
          }
        }
        setVersion((v) => v + 1)
      })
    }, 16)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [areas, buildLayers, shape, baseColor, secondaryColor, config, guides, view, highlightArea, frontCanvas, backCanvas, silhouetteElements, elementKit, pieceFor, elements, elementImages, sleeveLeftCanvas, sleeveRightCanvas, allOverImage, bandImage, bandStripes, bandHeightCm, zoneRectsFor, zoneBoxesFor, legHalves, pieceMode, realPieces, product, row, pieceCanvases, overlayCanvases, imageOf])

  // Azioni --------------------------------------------------------------------------
  const patch = useCallback((p: Partial<Configuration>) => setConfig((c) => ({ ...c, ...p })), [])

  const setArea = useCallback((areaId: string, next: Partial<AreaConfig> | null) => {
    setConfig((c) => {
      const areasNext = { ...c.areas }
      if (next === null) delete areasNext[areaId]
      else areasNext[areaId] = { ...(areasNext[areaId] ?? { enabled: false }), ...next }
      return { ...c, areas: areasNext }
    })
  }, [])

  const toggleOption = useCallback((optionId: string, valueId: string, multiple: boolean) => {
    const opt = rawProduct.product_options.find((o) => o.id === optionId)
    const optValueIds = new Set((opt?.product_option_values ?? []).map((v) => v.id))
    setConfig((c) => {
      let ids = c.optionValueIds
      if (multiple) ids = ids.includes(valueId) ? ids.filter((i) => i !== valueId) : [...ids, valueId]
      else ids = [...ids.filter((i) => !optValueIds.has(i)), ...(ids.includes(valueId) && !opt?.is_required ? [] : [valueId])]
      // componenti esclusi o in tinta unita: via grafiche, aree, fasce e taglie che li riguardano
      const next = stripForKitModes(rawProduct, { ...c, optionValueIds: ids })
      // taglie dei componenti tornati nel kit con una sola taglia
      const nextModes = kitItemModes(rawProduct, next)
      const one = singleSizes({ ...rawProduct, kit_items: rawProduct.kit_items.filter((k) => nextModes[k.id] !== 'off') }).sizes
      return one ? { ...next, roster: next.roster.map((r) => ({ ...r, sizes: { ...one, ...r.sizes } })) } : next
    })
  }, [rawProduct])

  /** Upload di una grafica con controllo qualità. Restituisce il report per la UI. */
  const uploadGraphic = useCallback(async (area: CustomizationArea, file: File) => {
    setUploading((u) => ({ ...u, [area.id]: true }))
    try {
      const info = await readImageInfo(file)
      const report = evaluateQuality(info, area, opts.quality)
      if (report.blocking) return report
      const stored = await storeGraphic(file, opts.userId)
      const asset: AssetRef = {
        ...stored,
        name: file.name.slice(0, 120),
        mime: info.mime,
        width: info.width,
        height: info.height,
        sizeBytes: info.sizeBytes,
        isVector: info.isVector,
        effectiveDpi: report.effectiveDpi,
        metadataDpi: report.metadataDpi,
        quality: report.quality,
        acknowledgedLowQuality: false,
      }
      setArea(area.id, { enabled: true, asset, scale: 1 })
      setHighlightArea(null)
      setView(area.side)
      return report
    } finally {
      setUploading((u) => ({ ...u, [area.id]: false }))
    }
  }, [opts.quality, opts.userId, setArea])

  const pickLibraryAsset = useCallback((area: CustomizationArea, asset: CustomizationAsset) => {
    const w = asset.width ?? 0
    const h = asset.height ?? 0
    const isVector = asset.storage_path.toLowerCase().endsWith('.svg')
    const ref: AssetRef = {
      bucket: PUBLIC_BUCKET,
      path: asset.storage_path,
      libraryAssetId: asset.id,
      name: asset.name,
      mime: isVector ? 'image/svg+xml' : 'image/png',
      width: w,
      height: h,
      sizeBytes: 0,
      isVector: isVector || !w,
      effectiveDpi: null,
      metadataDpi: null,
      quality: isVector || !w ? 'vector' : 'ok',
    }
    if (!ref.isVector) {
      const q = assetQualityFor(ref, area, 1, opts.quality)
      ref.quality = q.quality
      ref.effectiveDpi = q.dpi
    }
    setArea(area.id, { enabled: true, asset: ref, scale: 1 })
    setView(area.side)
  }, [opts.quality, setArea])

  const [selectedElement, setSelectedElement] = useState<string | null>(null)
  const [elementUploading, setElementUploading] = useState(false)

  /** Qualità di un'area alla sua dimensione di stampa (i testi sono vettoriali). */
  const elementQuality = useCallback((e: Pick<PlacedElement, 'widthCm' | 'asset' | 'kind'>): AssetRef['quality'] => {
    if (e.kind === 'text' || !e.asset) return 'vector'
    const dpi = elementDpi(e)
    if (dpi == null) return 'vector'
    return dpi >= opts.quality.min_dpi ? 'ok' : dpi >= opts.quality.warn_dpi ? 'warn' : 'poor'
  }, [opts.quality])

  /**
   * Modifica un'area. Con le proporzioni bloccate (predefinito per le grafiche) larghezza e
   * altezza cambiano insieme; cambiando dimensione la conferma sulla qualità va ripetuta.
   */
  const updateElement = useCallback((id: string, p: Partial<PlacedElement>) => {
    setConfig((c) => {
      const cur = (c.elements ?? []).find((e) => e.id === id)
      const manual = cur && ['xCm', 'yCm', 'widthCm', 'heightCm', 'rotation'].some((k) => k in p)
      const key = cur ? layoutKey(cur.zone, cur.kitItemId ?? null, cur.slot) : ''
      const printLayouts = manual && c.printLayouts?.[key] && c.printLayouts[key] !== 'free' ? { ...c.printLayouts, [key]: 'free' as const } : c.printLayouts
      return { ...c, printLayouts, elements: (c.elements ?? []).map((e) => {
      if (e.id !== id) return e
      const next = { ...e, ...p }
      const h0 = heightOf(e)
      const lock = e.kind !== 'text' && e.lockRatio !== false
      if (p.widthCm != null) {
        next.widthCm = Math.max(0.5, Math.round(p.widthCm * 10) / 10)
        if (lock && p.heightCm == null) next.heightCm = Math.max(0.5, Math.round(((h0 * next.widthCm) / e.widthCm) * 10) / 10)
      }
      if (p.heightCm != null) {
        next.heightCm = Math.max(0.5, Math.round(p.heightCm * 10) / 10)
        if (lock && p.widthCm == null) next.widthCm = Math.max(0.5, Math.round(((e.widthCm * next.heightCm) / h0) * 10) / 10)
      }
      if ((p.widthCm != null || p.heightCm != null) && next.asset && (next.widthCm !== e.widthCm || next.heightCm !== e.heightCm)) {
        next.asset = { ...next.asset, acknowledgedLowQuality: false }
      }
      return next
    }) }
    })
  }, [])

  const removeElement = useCallback((id: string) => {
    setConfig((c) => {
      const gone = (c.elements ?? []).find((e) => e.id === id)
      const rest = (c.elements ?? []).filter((e) => e.id !== id)
      if (!gone) return c
      const kit = gone.kitItemId ?? null
      return { ...c, elements: relayout(rest, gone.zone, kit, c.printLayouts?.[layoutKey(gone.zone, kit, gone.slot)] ?? 'free', gone.slot) }
    })
    setSelectedElement((s) => (s === id ? null : s))
  }, [relayout])

  /** Cambia la disposizione di un'area di stampa del componente visualizzato e ridistribuisce le aree. */
  const setLayout = useCallback((zone: PrintZone, layout: ZoneLayout, slot = '') => {
    setConfig((c) => ({
      ...c,
      printLayouts: { ...(c.printLayouts ?? {}), [layoutKey(zone, elementKit, slot)]: layout },
      elements: relayout(c.elements ?? [], zone, elementKit, layout, slot),
    }))
  }, [elementKit, relayout])

  /** Posizione rapida sul davanti (lato cuore, centro petto, lato opposto). */
  const placeElement = useCallback((id: string, spot: QuickSpot) => {
    const e = (config.elements ?? []).find((x) => x.id === id)
    const box = e ? usableFor(e.zone, e.kitItemId ?? null, e.slot) : null
    if (e && box) updateElement(id, quickSpot(box, e, spot))
  }, [config.elements, usableFor, updateElement])

  /** Centra un'area nell'area massima della sua zona, in orizzontale o in verticale. */
  const centerElement = useCallback((id: string, axis: 'x' | 'y') => {
    const e = (config.elements ?? []).find((x) => x.id === id)
    const box = e ? usableFor(e.zone, e.kitItemId ?? null, e.slot) : null
    if (e && box) updateElement(id, centerIn(box, axis))
  }, [config.elements, usableFor, updateElement])


  /**
   * Aggiunge un'area di stampa (grafica caricata o dalla libreria, oppure testo) nell'area di stampa
   * indicata (lato e area del lato), accanto (asse orizzontale) o sotto (asse verticale) all'ultima,
   * finché c'è spazio nell'area massima. La dimensione si adatta alle proporzioni della grafica.
   */
  const addElement = useCallback(async (
    kind: 'graphic' | 'text', zone: PrintZone, axis: 'x' | 'y', source?: { file: File } | { library: CustomizationAsset }, areaSlot = '',
  ): Promise<{ error?: string; report?: QualityReport; element?: PlacedElement }> => {
    const z = findZone(product.print_zones ?? [], zone, elementKit, areaSlot)
    if (!z) return { error: 'Quest’area non prevede stampe.' }
    if (kind === 'text' && !z.allow_text) return { error: 'In quest’area non si possono inserire testi.' }
    if (kind === 'graphic' && !z.allow_graphic) return { error: 'In quest’area non si possono inserire grafiche.' }
    const existing = (config.elements ?? []).filter((e) => e.technique && inArea(e, zone, areaSlot, elementKit))
    if (existing.length >= z.max_items) return { error: `In quest’area puoi inserire al massimo ${z.max_items} ${z.max_items === 1 ? 'grafica o testo' : 'grafiche o testi'}.` }
    const tech = techniquesFor(z)[0]
    if (!tech) return { error: 'Nessuna tecnica di stampa disponibile per quest’area.' }
    const zb = zoneBox(z)

    let asset: AssetRef | undefined
    let ratio = kind === 'text' ? 0.25 : 1
    if (kind === 'graphic' && source) {
      if ('file' in source) {
        setElementUploading(true)
        try {
          const info = await readImageInfo(source.file)
          ratio = info.width && info.height ? info.height / info.width : 1
          const w0 = Math.min(10, zb.x2 - zb.x1)
          const report = evaluateQuality(info, { print_width_cm: w0, print_height_cm: w0 * ratio, area_type: 'logo' }, opts.quality)
          if (report.blocking) return { report }
          const stored = await storeGraphic(source.file, opts.userId)
          asset = {
            ...stored, name: source.file.name.slice(0, 120), mime: info.mime, width: info.width, height: info.height, sizeBytes: info.sizeBytes,
            isVector: info.isVector, effectiveDpi: report.effectiveDpi, metadataDpi: report.metadataDpi, quality: report.quality, acknowledgedLowQuality: false,
          }
        } finally {
          setElementUploading(false)
        }
      } else {
        const a = source.library
        const isVector = a.storage_path.toLowerCase().endsWith('.svg') || !a.width
        ratio = a.width && a.height ? a.height / a.width : 1
        asset = {
          bucket: PUBLIC_BUCKET, path: a.storage_path, libraryAssetId: a.id, name: a.name, mime: isVector ? 'image/svg+xml' : 'image/png',
          width: a.width ?? 0, height: a.height ?? 0, sizeBytes: 0, isVector, effectiveDpi: null, metadataDpi: null, quality: isVector ? 'vector' : 'ok',
        }
      }
    }
    // dimensione iniziale: 10 cm di larghezza (fino a 20 per i testi), ridotta per stare nell'area massima
    const w0 = kind === 'text' ? Math.min(20, zb.x2 - zb.x1) : 10
    const size = fitSize(w0, w0 * ratio, zb)
    const layout = layoutOf(zone, elementKit, areaSlot)
    const usable = usableBox(zb, blockedFor(zone, elementKit))
    const slot = layout !== 'free' ? { xCm: round1((usable.x1 + usable.x2) / 2), yCm: round1((usable.y1 + usable.y2) / 2) } : nextSlot(usable, existing, size.w, size.h, axis, blockedFor(zone, elementKit))
    if (!slot) return { error: 'Non c’è più spazio nell’area di stampa: riduci o sposta le aree presenti (loghi, sponsor, nomi e numeri scelti occupano parte dell’area).' }
    const el: PlacedElement = {
      id: uid(), kind, zone, ...(areaSlot ? { slot: areaSlot } : {}), kitItemId: elementKit, xCm: slot.xCm, yCm: slot.yCm, widthCm: size.w, heightCm: size.h, rotation: 0,
      technique: tech.code, lockRatio: kind === 'graphic',
      ...(kind === 'graphic' ? { asset } : { text: 'Testo', font: 'block' as const, color: isDark(baseColor) ? '#FFFFFF' : '#111111' }),
    }
    if (el.asset) el.asset = { ...el.asset, quality: elementQuality(el), effectiveDpi: elementDpi(el) }
    setConfig((c) => ({ ...c, elements: relayout([...(c.elements ?? []), el], zone, elementKit, layout, areaSlot) }))
    setSelectedElement(el.id)
    if (zone === 'front' || zone === 'back') setView(zone)
    else if (hasSidePanels(shapeOf(elementKit))) setSideView(zone)
    return { element: el }
  }, [product.print_zones, config.elements, elementKit, techniquesFor, opts.quality, opts.userId, baseColor, elementQuality, blockedFor, layoutOf, relayout, setView, shapeOf])

  /** Sostituisce la grafica di un'area mantenendo posizione e larghezza (altezza dalle nuove proporzioni). */
  const replaceElementAsset = useCallback(async (id: string, file: File): Promise<{ error?: string; report?: QualityReport }> => {
    const e = (config.elements ?? []).find((x) => x.id === id)
    if (!e) return { error: 'Area non trovata.' }
    setElementUploading(true)
    try {
      const info = await readImageInfo(file)
      const ratio = info.width && info.height ? info.height / info.width : 1
      const report = evaluateQuality(info, { print_width_cm: e.widthCm, print_height_cm: e.widthCm * ratio, area_type: 'logo' }, opts.quality)
      if (report.blocking) return { report }
      const stored = await storeGraphic(file, opts.userId)
      const asset: AssetRef = {
        ...stored, name: file.name.slice(0, 120), mime: info.mime, width: info.width, height: info.height, sizeBytes: info.sizeBytes,
        isVector: info.isVector, effectiveDpi: report.effectiveDpi, metadataDpi: report.metadataDpi, quality: report.quality, acknowledgedLowQuality: false,
      }
      setConfig((c) => {
        const els = (c.elements ?? []).map((x) => (x.id === id ? { ...x, asset, heightCm: Math.round(x.widthCm * ratio * 10) / 10 } : x))
        const kit = e.kitItemId ?? null
        return { ...c, elements: relayout(els, e.zone, kit, c.printLayouts?.[layoutKey(e.zone, kit, e.slot)] ?? 'free', e.slot) }
      })
      return {}
    } finally {
      setElementUploading(false)
    }
  }, [config.elements, opts.quality, opts.userId, relayout])

  // Fasce: azioni -------------------------------------------------------------------
  const setBand = useCallback((next: Omit<BandConfig, 'kitItemId'> | null) => {
    setConfig((c) => {
      const rest = (c.bands ?? []).filter((b) => (b.kitItemId ?? null) !== elementKit)
      return { ...c, bands: next ? [...rest, { ...next, kitItemId: elementKit }] : rest }
    })
  }, [elementKit])

  /** Righe del componente visualizzato (null le toglie). Il colore della fascia è quello della prima riga. */
  const setBandStripes = useCallback((st: StripesConfig | null) => {
    if (!st) { setBand(null); return }
    const first = st.long?.color ?? st.hem?.colors?.find(Boolean) ?? '#111111'
    setBand({ mode: 'color', color: first.toUpperCase(), stripes: st })
  }, [setBand])

  const uploadBand = useCallback(async (file: File) => {
    const info = await readImageInfo(file)
    const report = evaluateQuality(info, { print_width_cm: 40, print_height_cm: bandHeightCm, area_type: 'all_over' }, opts.quality)
    if (report.blocking) return report
    const stored = await storeGraphic(file, opts.userId)
    setBand({ mode: 'graphic', asset: {
      ...stored, name: file.name.slice(0, 120), mime: info.mime, width: info.width, height: info.height, sizeBytes: info.sizeBytes,
      isVector: info.isVector, effectiveDpi: report.effectiveDpi, metadataDpi: report.metadataDpi, quality: report.quality, acknowledgedLowQuality: true,
    } })
    return report
  }, [bandHeightCm, opts.quality, opts.userId, setBand])

  // Grafica all-over: azioni e qualità -------------------------------------------------
  const [allOverUploading, setAllOverUploading] = useState<SectionKey | 'main' | null>(null)
  /** Pezzi del componente visualizzato (taglia di riferimento del cartamodello), se caricati. */
  const allOverPieces = useMemo(
    () => (['front', 'back', 'sleeve_left', 'sleeve_right', 'leg_left', 'leg_right'] as SectionKey[]).map((z) => zonePiece(zones, z, elementKit)).filter((p): p is ZonePiece => !!p),
    [zones, elementKit],
  )
  /**
   * Sezioni personalizzabili: per i capi superiori davanti e dietro sempre e le maniche se esiste il
   * loro pezzo; per pantaloncini e pantaloni le due gambe.
   */
  const allOverZones = useMemo<SectionKey[]>(
    () => isBottom(shape) ? ['leg_left', 'leg_right']
      : ['front', 'back', ...(['sleeve_left', 'sleeve_right'] as SectionKey[]).filter((z) => allOverPieces.some((p) => p.zone === z))],
    [allOverPieces, shape],
  )

  /** Colore pieno al posto della grafica per una sezione (null lo toglie). */
  const setAllOverColor = useCallback((zone: SectionKey, color: string | null) => {
    setConfig((c) => {
      const list = [...(c.allOver ?? [])]
      const i = list.findIndex((x) => (x.kitItemId ?? null) === elementKit)
      if (i < 0) return c
      const colors = { ...(list[i].colors ?? {}) }
      const overrides = { ...(list[i].overrides ?? {}) }
      if (color) { colors[zone] = color; delete overrides[zone] } else delete colors[zone]
      list[i] = { ...list[i], colors, overrides }
      return { ...c, allOver: list }
    })
  }, [elementKit])

  /** DPI minimi della grafica sui pezzi che la usano; null se vettoriale o senza cartamodello. */
  const allOverDpi = useCallback((asset: AssetRef, zone: SectionKey | 'main', overrides = allOver?.overrides): number | null => {
    if (asset.isVector || !asset.width || !asset.height) return null
    const target = zone === 'main' ? allOverPieces.filter((p) => !overrides?.[p.zone]) : allOverPieces.filter((p) => p.zone === zone)
    if (!target.length) return null
    return Math.min(...target.map((p) => { const c = pieceCm(p); return effectiveDpi(asset.width, asset.height, c.w, c.h, 1, 'cover') }))
  }, [allOverPieces, allOver])

  const allOverQuality = useCallback((asset: AssetRef, zone: SectionKey | 'main'): { quality: AssetRef['quality']; dpi: number | null } => {
    if (asset.isVector) return { quality: 'vector', dpi: null }
    const dpi = allOverDpi(asset, zone)
    if (dpi == null) return { quality: 'ok', dpi: null }
    return { quality: dpi >= opts.quality.min_dpi ? 'ok' : dpi >= opts.quality.warn_dpi ? 'warn' : 'poor', dpi }
  }, [allOverDpi, opts.quality])

  /** Imposta o rimuove (asset null) la grafica del capo o la sostituzione di un pezzo, per il componente visualizzato. */
  const setAllOverAsset = useCallback((zone: SectionKey | 'main', asset: AssetRef | null) => {
    setConfig((c) => {
      const list = [...(c.allOver ?? [])]
      const i = list.findIndex((x) => (x.kitItemId ?? null) === elementKit)
      if (zone === 'main') {
        if (!asset) return { ...c, allOver: list.filter((_, j) => j !== i) }
        const entry = { ...(i >= 0 ? list[i] : {}), kitItemId: elementKit, asset }
        if (i >= 0) list[i] = entry
        else list.push(entry)
        return { ...c, allOver: list }
      }
      if (i < 0) return c
      const overrides = { ...(list[i].overrides ?? {}) }
      const colors = { ...(list[i].colors ?? {}) }
      if (asset) { overrides[zone] = asset; delete colors[zone] } else delete overrides[zone]
      list[i] = { ...list[i], overrides, colors }
      return { ...c, allOver: list }
    })
    if (zone === 'front' || zone === 'back') setView(zone)
  }, [elementKit])

  /** Carica una grafica all-over (per il capo o per un pezzo) con controllo del file. */
  const uploadAllOver = useCallback(async (zone: SectionKey | 'main', file: File) => {
    setAllOverUploading(zone)
    try {
      const info = await readImageInfo(file)
      // controllo del formato e dei limiti del file; la risoluzione si valuta sui pezzi reali
      const ref = allOverPieces.find((p) => zone === 'main' || p.zone === zone)
      const size = ref ? pieceCm(ref) : { w: 1, h: 1 }
      const report = evaluateQuality(info, { print_width_cm: size.w, print_height_cm: size.h, area_type: 'all_over' }, opts.quality)
      if (report.blocking) return report
      const stored = await storeGraphic(file, opts.userId)
      const asset: AssetRef = {
        ...stored, name: file.name.slice(0, 120), mime: info.mime, width: info.width, height: info.height, sizeBytes: info.sizeBytes,
        isVector: info.isVector, effectiveDpi: null, metadataDpi: report.metadataDpi, quality: 'ok', acknowledgedLowQuality: false,
      }
      const q = allOverQuality(asset, zone)
      setAllOverAsset(zone, { ...asset, quality: q.quality, effectiveDpi: q.dpi })
      return report
    } finally {
      setAllOverUploading(null)
    }
  }, [allOverPieces, allOverQuality, opts.quality, opts.userId, setAllOverAsset])

  /** Tavolozza iniziale dei modelli pronti, dai colori del capo. */
  const templatePalette = useMemo(() => defaultPalette(baseColor, secondaryColor), [baseColor, secondaryColor])

  /**
   * Modello pronto per il capo o per una sezione. Il file SVG per l'archivio dell'ordine si crea
   * all'aggiunta al carrello (finalizeConfig): ogni modifica di colori o misura riparte da zero.
   */
  const setAllOverTemplate = useCallback((zone: SectionKey | 'main', spec: PatternSpec | null) => {
    if (!spec) { setAllOverAsset(zone, null); return }
    setAllOverAsset(zone, {
      bucket: UPLOADS_BUCKET, name: `Modello ${patternInfo(spec.id).name}`, mime: 'image/svg+xml',
      width: 0, height: 0, sizeBytes: 0, isVector: true, effectiveDpi: null, metadataDpi: null, quality: 'vector',
      template: { ...spec, colors: spec.colors.map((c) => c.toUpperCase()) as PatternSpec['colors'] },
    })
  }, [setAllOverAsset])

  /**
   * Configurazione pronta per il carrello: i modelli pronti senza file vengono salvati come SVG
   * (copia d'archivio scaricabile dall'admin; il file di produzione li ridisegna in vettoriale).
   */
  const finalizeConfig = useCallback(async (): Promise<Configuration> => {
    const save = async (a: AssetRef): Promise<AssetRef> => {
      if (!a.template || a.path || a.localKey) return a
      const svg = patternSvg(a.template, REFERENCE_REGION, a.name)
      const blob = new Blob([svg], { type: 'image/svg+xml' })
      const stored = await storeGraphic(blob, opts.userId)
      return { ...a, ...stored, sizeBytes: blob.size }
    }
    const allOver = []
    for (const ao of config.allOver ?? []) {
      const overrides: NonNullable<typeof ao.overrides> = {}
      for (const [zone, a] of Object.entries(ao.overrides ?? {})) if (a) overrides[zone as SectionKey] = await save(a)
      allOver.push({ ...ao, asset: await save(ao.asset), ...(ao.overrides ? { overrides } : {}) })
    }
    const next: Configuration = config.allOver ? { ...config, allOver } : config
    if (next !== config) setConfig(next)
    return next
  }, [config, opts.userId])

  const pickAllOverLibrary = useCallback((zone: SectionKey | 'main', a: CustomizationAsset) => {
    const isVector = a.storage_path.toLowerCase().endsWith('.svg') || !a.width
    const asset: AssetRef = {
      bucket: PUBLIC_BUCKET, path: a.storage_path, libraryAssetId: a.id, name: a.name, mime: isVector ? 'image/svg+xml' : 'image/png',
      width: a.width ?? 0, height: a.height ?? 0, sizeBytes: 0, isVector, effectiveDpi: null, metadataDpi: null, quality: isVector ? 'vector' : 'ok',
    }
    const q = allOverQuality(asset, zone)
    setAllOverAsset(zone, { ...asset, quality: q.quality, effectiveDpi: q.dpi })
  }, [allOverQuality, setAllOverAsset])

  const setRoster = useCallback((rows: RosterEntry[]) => setConfig((c) => ({ ...c, roster: rows })), [])
  const setTextStyle = useCallback((s: Partial<TextStyle>) => setConfig((c) => ({ ...c, textStyle: { ...c.textStyle!, ...s } })), [])

  // Logo dentro i numeri ---------------------------------------------------------------
  /** Numeri attivi di tutto il capo o kit (il logo va in tutti). */
  const numberAreas = useMemo(
    () => product.customization_areas.filter((a) => a.is_active && a.area_type === 'number' && config.areas[a.id]?.enabled),
    [product.customization_areas, config.areas],
  )
  /** Lato più grande del logo nel numero più alto (cm): misura per il controllo qualità. */
  const numberLogoCm = Math.max(1, ...numberAreas.map((a) => textBoxCm(a, config.areas[a.id]).h * LOGO_MAX))
  const [numberLogoUploading, setNumberLogoUploading] = useState(false)
  const setNumberLogo = useCallback((asset: AssetRef | null) => setConfig((c) => ({ ...c, numberLogo: asset })), [])
  /** Carica il logo dei numeri con il controllo qualità alla sua misura di stampa. */
  const uploadNumberLogo = useCallback(async (file: File) => {
    setNumberLogoUploading(true)
    try {
      const info = await readImageInfo(file)
      const report = evaluateQuality(info, { print_width_cm: numberLogoCm, print_height_cm: numberLogoCm, area_type: 'logo' }, opts.quality)
      if (report.blocking) return report
      const stored = await storeGraphic(file, opts.userId)
      setNumberLogo({
        ...stored, name: file.name.slice(0, 120), mime: info.mime, width: info.width, height: info.height, sizeBytes: info.sizeBytes,
        isVector: info.isVector, effectiveDpi: report.effectiveDpi, metadataDpi: report.metadataDpi, quality: report.quality, acknowledgedLowQuality: true,
      })
      return report
    } finally {
      setNumberLogoUploading(false)
    }
  }, [numberLogoCm, opts.quality, opts.userId, setNumberLogo])
  /** Loghi già nella configurazione (aree logo e loghi posizionati), proposti per i numeri. */
  const logoChoices = useMemo(() => {
    const out: AssetRef[] = []
    const seen = new Set<string>()
    const add = (a: AssetRef | null | undefined) => {
      const k = a && (a.path ?? a.localKey)
      if (a && k && !a.template && !seen.has(k)) { seen.add(k); out.push(a) }
    }
    for (const area of product.customization_areas) {
      const a = config.areas[area.id]
      if (area.area_type === 'logo' && a?.enabled) add(a.asset)
    }
    for (const e of config.elements ?? []) if (e.kind === 'logo' || e.kind === 'graphic') add(e.asset)
    return out
  }, [product.customization_areas, config.areas, config.elements])

  // Derivati ------------------------------------------------------------------------
  const qty = roster ? configQuantity(config, 1) : quantity
  const price = useMemo(() => computePrice(product, config, qty, opts.techniques ?? []), [product, config, qty, opts.techniques])

  const qualityIssues = useMemo(() => {
    const out: { area: CustomizationArea; asset: AssetRef; quality: AssetRef['quality']; dpi: number | null }[] = []
    for (const area of product.customization_areas) {
      const a = config.areas[area.id]
      if (!a?.enabled || !a.asset) continue
      const q = assetQualityFor(a.asset, area, a.scale ?? 1, opts.quality)
      if (q.quality === 'warn' || q.quality === 'poor') out.push({ area, asset: a.asset, quality: q.quality, dpi: q.dpi })
    }
    return out
  }, [product.customization_areas, config.areas, opts.quality])

  const issues = useMemo<ValidationIssue[]>(() => {
    const out: ValidationIssue[] = []
    if (product.product_garment_types?.length && !config.garmentTypeId) out.push({ section: 'garment', message: 'Seleziona la tipologia di capo.' })
    if (product.product_variants.length && !config.variantId) out.push({ section: 'color', message: 'Seleziona il colore.' })
    for (const o of product.product_options) {
      if (o.is_required && !(o.product_option_values ?? []).some((v) => config.optionValueIds.includes(v.id))) {
        out.push({ section: 'options', message: `Seleziona: ${o.name}.` })
      }
    }
    for (const a of product.customization_areas) {
      const ac = config.areas[a.id]
      if (!a.is_active || !a.is_required) continue
      if (!ac?.enabled || ((a.area_type !== 'text' && a.area_type !== 'number') && !ac.asset)) {
        out.push({ section: 'graphics', message: `Personalizzazione obbligatoria: ${a.name}.` })
      }
    }
    for (const q of qualityIssues) {
      if (!config.areas[q.area.id]?.asset?.acknowledgedLowQuality) {
        out.push({ section: 'graphics', message: `Conferma di aver preso visione della qualità della grafica "${q.area.name}".` })
      }
    }
    for (const ao of config.allOver ?? []) {
      const comp = product.kit_items.find((k) => k.id === ao.kitItemId)?.label
      const label = `Grafica all-over${comp ? ` (${comp})` : ''}`
      for (const [zone, a] of [['main', ao.asset] as const, ...Object.entries(ao.overrides ?? {})]) {
        if (a && (a.quality === 'warn' || a.quality === 'poor') && !a.acknowledgedLowQuality) {
          out.push({ section: 'allover', message: `${label}${zone === 'main' ? '' : `, ${SECTION_LABEL[zone as SectionKey].toLowerCase()}`}: conferma di aver preso visione della qualità della grafica.` })
        }
      }
    }
    const els = config.elements ?? []
    for (const [i, e] of els.entries()) {
      const comp = product.kit_items.find((k) => k.id === e.kitItemId)?.label
      const z = findZone(product.print_zones ?? [], e.zone, e.kitItemId, e.slot)
      const where = z ? areaLabel(z, shapeOf(e.kitItemId ?? null)) : zoneLabel(e.zone, shapeOf(e.kitItemId ?? null))
      const label = `${elementLabel(e, i)} (${where.toLowerCase()}${comp ? `, ${comp}` : ''})`
      for (const issue of elementIssues(e, els, product.print_zones ?? [], opts.techniques ?? [], allOverAllowedFor(e.kitItemId ?? null), blockedFor(e.zone, e.kitItemId ?? null))) {
        out.push({ section: 'elements', message: `${label}: ${ISSUE_TEXT[issue]}.` })
      }
      const q = elementQuality(e)
      if ((q === 'warn' || q === 'poor') && e.asset && !e.asset.acknowledgedLowQuality) out.push({ section: 'elements', message: `${label}: conferma di aver preso visione della qualità della grafica.` })
    }
    for (const b of config.bands ?? []) {
      const comp = product.kit_items.find((k) => k.id === b.kitItemId)?.label
      if (b.mode === 'graphic' && !b.asset) {
        out.push({ section: 'bands', message: `Fascia${comp ? ` (${comp})` : ''}: carica la grafica o scegli un colore.` })
      }
      if (b.stripes && !hasStripes(b.stripes)) {
        out.push({ section: 'bands', message: `Righe${comp ? ` (${comp})` : ''}: attiva almeno un gruppo di righe o scegli “Nessuna”.` })
      }
    }
    if (roster) {
      if (!config.roster.length) out.push({ section: 'roster', message: 'Aggiungi almeno un capo.' })
      const needSize = product.product_type === 'simple' && product.sizes.length > 0
      config.roster.forEach((r, i) => {
        if (needSize && !r.size) out.push({ section: 'roster', message: `Riga ${i + 1}: seleziona la taglia.` })
        if (product.product_type === 'kit') {
          for (const k of product.kit_items) {
            if (k.sizes.length && !r.sizes?.[k.id]) out.push({ section: 'roster', message: `Riga ${i + 1}: taglia ${k.label}.` })
          }
        }
      })
    }
    if (qty < product.min_quantity) out.push({ section: 'roster', message: `Quantità minima: ${product.min_quantity} pezzi.` })
    return out
  }, [product, config, roster, qty, qualityIssues, opts.zones, elementQuality])

  /**
   * Anteprime da salvare con l'ordine, senza guide: davanti e dietro dell'intero capo (nei kit tutti
   * i componenti, uno sotto l'altro e in scala) e le maniche del componente principale. Con il
   * cartamodello il capo è disegnato in piano con i suoi pezzi, nella forma e nelle misure reali e con
   * le grafiche come nel file di produzione; senza, sulla sagoma.
   */
  const renderPreviews = useCallback(async () => {
    await ensureFonts()
    const isKit = product.product_type === 'kit' && product.kit_items.length > 0
    const comps: (string | null)[] = isKit ? product.kit_items.map((k) => k.id) : [null]
    // pezzi della taglia di riferimento di tutti i componenti, con la riga del roster in anteprima
    const real = (opts.zones ?? []).filter((z) => !z.virtual && comps.includes(z.kitItemId ?? null))
    const pieces: ProductionPiece[] = real.map((z) => ({
      kitItemId: z.kitItemId ?? null, size: z.size, piece: z.zone as PieceKind, name: z.name, quantity: 1,
      outline: z.outline, anchor: z.anchor, mirror: false, grain_angle: 0,
    }))
    const plan = pieces.length ? buildPlan({
      product, config: { ...config, roster: row ? [{ ...row, quantity: 1 }] : [] }, pieces,
      referenceSize: Object.fromEntries(comps.map((k) => [k ?? 'main', real.find((z) => (z.kitItemId ?? null) === k)?.size ?? null])),
      baseColor, secondaryColor, textStyle: config.textStyle!, bleedMm: 0, preview: true,
    }) : null
    const flatOf = (kit: string | null): FlatPieces => {
      const out: FlatPieces = {}
      for (const job of plan?.jobs ?? []) {
        const kind = job.piece as PieceCanvasKind
        if ((job.kitItemId ?? null) !== kit || !PIECE_CANVAS_KINDS.includes(kind) || out[kind]) continue
        const z = real.find((x) => (x.kitItemId ?? null) === kit && x.zone === kind)
        if (!z) continue
        const canvas = document.createElement('canvas')
        drawPieceCanvas(canvas, job, imageOf, config.textStyle!, null, 1200, PIECE_MARGIN_MM)
        out[kind] = { canvas, outline: job.cut, anchor: z.anchor, box: pieceCanvasBox(job.cut, PIECE_MARGIN_MM) }
      }
      return out
    }
    // componente senza cartamodello: sagoma, con la sua misura reale per stare in scala con gli altri
    const silhouette = (kit: string | null, side: 'front' | 'back'): KitPanel => {
      const shp = shapeOf(kit)
      const bottom = isBottom(shp)
      const src = isKit ? product.kit_items.find((k) => k.id === kit) : product
      const bandImg = bandImage(kit)
      const st = bandStripes(kit)
      const canvas = document.createElement('canvas')
      drawPanel(canvas, {
        shape: shp, baseColor, secondaryColor, textStyle: config.textStyle!, numberLogo: config.numberLogo ? imageOf(config.numberLogo) : null, guides: false, side,
        layers: buildLayers(product.customization_areas.filter((a) => a.is_active && (!isKit || (a.kit_item_id ?? firstKitItem) === kit))),
        bands: bandImg ? { image: bandImg, polys: silhouetteBands(shp, side, Number(src?.band_height_cm ?? 4) * 10, bottom) } : null,
        stripes: st ? silhouetteStripes(shp, side, st, bottom) : null,
        allOver: allOverImage(kit, side), allOverHalves: bottom ? legHalves(kit, side) : null,
        elements: silhouetteElements(side, shp, kit),
      }, 1024)
      const s = getShape(shp), k = silhouetteUnitsPerMm(shp)
      return { kind: 'image', canvas, widthMm: (s.bounds.maxX - s.bounds.minX) / k, heightMm: (s.bounds.maxY - s.bounds.minY) / k }
    }
    const flats = new Map(comps.map((kit) => [kit, flatOf(kit)]))
    const out: Partial<Record<'front' | 'back' | 'sleeveLeft' | 'sleeveRight', Blob>> = {}
    for (const side of ['front', 'back'] as const) {
      const panels = comps.map((kit): KitPanel => {
        const flat = flats.get(kit)!
        const v = isBottom(shapeOf(kit)) ? bottomView(flat, side) : topView(flat, side)
        return v ? { kind: 'flat', view: v } : silhouette(kit, side)
      })
      const blob = await canvasToBlob(panels.length === 1 && panels[0].kind === 'image' ? panels[0].canvas : composePanels(panels))
      if (blob) out[side] = blob
    }
    // maniche del componente principale: solo se hanno aree di stampa, grafica all-over o fascia
    const mainKit = comps[0]
    const mainShape = shapeOf(mainKit)
    const mainBottom = isBottom(mainShape)
    const mainBand = !mainBottom ? bandImage(mainKit) : null
    const mainBandMm = Number((isKit ? product.kit_items[0] : product)?.band_height_cm ?? 4) * 10
    const mainStripes = bandStripes(mainKit)
    for (const [zone, key] of [['sleeve_left', 'sleeveLeft'], ['sleeve_right', 'sleeveRight']] as const) {
      const piece = pieceFor(zone, mainKit)
      const els = elements.filter((e) => e.zone === zone && (e.kitItemId ?? null) === mainKit)
      const fill = allOverImage(mainKit, zone)
      const sleeveStripes = mainStripes && !mainBottom ? stripeShapes(zone, piece, mainStripes, false) : null
      if (!els.length && !fill && !mainBand && !sleeveStripes?.length) continue
      const drawn = flats.get(mainKit)?.[zone]
      const blob = await canvasToBlob(drawn ? pieceImage(drawn)
        : drawSleevePreview(piece, els, elementImages, baseColor, fill, mainBand ? { image: mainBand, widthMm: mainBandMm } : null, sleeveStripes))
      if (blob) out[key] = blob
    }
    return out
  }, [buildLayers, product, opts.zones, config, row, imageOf, shapeOf, firstKitItem, baseColor, secondaryColor, silhouetteElements, pieceFor, elements, elementImages, allOverImage, bandImage, bandStripes, legHalves])

  return {
    product, rawProduct, kitModes, config, setConfig, patch, setArea, toggleOption, uploadGraphic, pickLibraryAsset, setRoster, setTextStyle,
    numberAreas, numberLogoCm, setNumberLogo, uploadNumberLogo, numberLogoUploading, logoChoices,
    roster, quantity, setQuantity, qty, price, issues, qualityIssues,
    kitItem, activeKitItem, setActiveKitItem, shape, areas, view, setView, sideView, setSideView, previewRow, setPreviewRow,
    highlightArea, setHighlightArea, uploading, frontCanvas, backCanvas, version, guides, setGuides,
    baseColor, secondaryColor, renderPreviews,
    zones, elements, elementKit, selectedElement, setSelectedElement, pieceFor, blockedFor, usableFor, layoutOf, setLayout, placeElement,
    printZones, printEnabled, techniques, techniquesFor, shapeOf,
    pieceSet: pieceMode ? pieceSet : null, trimColor: secondaryColor ?? baseColor,
    sleeveCanvases: {
      left: sleeveInfo(pieceFor('sleeve_left', elementKit), sleeveLeftCanvas, !!allOverImage(elementKit, 'sleeve_left')),
      right: sleeveInfo(pieceFor('sleeve_right', elementKit), sleeveRightCanvas, !!allOverImage(elementKit, 'sleeve_right')),
    },
    addElement, updateElement, removeElement, centerElement, replaceElementAsset, elementQuality, elementUploading, elementHeightCm,
    bandEnabled, bandHeightCm, band, setBand, setBandStripes, uploadBand, isBottomShape: isBottom(shape), isSleevelessShape: isSleevelessShape(shape),
    allOverEnabled, allOverKitCount, allOver, allOverZones, allOverPieces, allOverUploading, allOverQuality,
    setAllOverAsset, setAllOverColor, uploadAllOver, pickAllOverLibrary, setAllOverTemplate, templatePalette,
    finalizeConfig,
  }
}

export type ConfiguratorApi = ReturnType<typeof useConfigurator>
