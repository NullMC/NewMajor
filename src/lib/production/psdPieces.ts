// Pacchetto Photoshop del file di produzione: un PSD a livelli per ogni pezzo del cartamodello (per
// componente del kit, taglia della dima e lato specchiato), in scala reale alla risoluzione scelta.
//
// Livelli, dall'alto verso il basso:
// - Linea di taglio (contorno del pezzo, magenta);
// - gruppo "Giocatori": un gruppo per giocatore con il suo nome e il suo numero (visibile solo il
//   primo: si accende un giocatore alla volta), così un file vale per tutta la squadra;
// - gruppo "Sponsor" e gruppo "Loghi e grafiche": un livello per elemento;
// - Fasce e righe, Grafica all-over, Fondo (colore del pezzo o della sezione, con abbondanza).
// Ogni livello è ritagliato sul contorno con abbondanza, come nel PDF. I testi sono raster (alla
// risoluzione del file); per i tracciati vettoriali c'è il PDF. Funziona nel browser dell'admin.

import type { AssetRef, TextStyle } from '@/types/config'
import { bounds, PIECE_LABEL, type Vec } from '@/lib/patterns/geometry'
import { piecePattern } from '@/lib/patterns/templates'
import { drawFittedText, ensureFonts } from '@/features/configurator/garment/panel'
import { alphaBox, compressComposite, compressLayer, cropRgba, writePsd, type PsdGroup, type PsdLayer, type PsdNode } from './psd'
import type { PieceJob, Placement } from './plan'

export interface PsdFile { name: string; parts: Uint8Array[]; width: number; height: number }

/** Risoluzioni proposte (dpi): file in scala reale, più leggeri delle stampe a 300 dpi. */
export const PSD_DPI = [100, 150, 200] as const

const CUT_COLOR = '#EC008C'

type Img = CanvasImageSource & { width: number; height: number }

const fileSafe = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase()

/** Pezzi uguali (stesso componente, pezzo, dima e lato) raggruppati: un PSD ciascuno. */
export function psdGroups(jobs: PieceJob[]): PieceJob[][] {
  const groups = new Map<string, PieceJob[]>()
  for (const j of jobs) {
    const key = `${j.kitItemId ?? 'main'}|${j.piece}|${j.pieceName}|${j.patternSize}|${j.mirrored ? 1 : 0}`
    groups.set(key, [...(groups.get(key) ?? []), j])
  }
  return [...groups.values()]
}

export async function buildProductionPsds(
  jobs: PieceJob[],
  dpi: number,
  textStyle: TextStyle,
  loadAsset: (a: AssetRef) => Promise<Uint8Array>,
  onProgress?: (done: number, total: number) => void,
): Promise<PsdFile[]> {
  await ensureFonts()
  const k = dpi / 25.4 // px per mm
  const groups = psdGroups(jobs)

  // immagini decodificate una volta (gli SVG rasterizzati alla misura più grande richiesta)
  const images = new Map<string, Promise<Img>>()
  const image = (a: AssetRef, longestPx: number) => {
    const svg = a.mime === 'image/svg+xml'
    const key = `${a.bucket}/${a.path}${svg ? `@${Math.ceil(longestPx / 500) * 500}` : ''}`
    let p = images.get(key)
    if (!p) {
      p = (async () => {
        const bytes = await loadAsset(a)
        const blob = new Blob([bytes as BlobPart], { type: a.mime || 'image/png' })
        if (!svg) return createImageBitmap(blob)
        const url = URL.createObjectURL(blob)
        try {
          const el = new Image()
          el.src = url
          await el.decode()
          const w0 = el.naturalWidth || 1000, h0 = el.naturalHeight || 1000
          const s = Math.min(8000, Math.max(500, Math.ceil(longestPx / 500) * 500)) / Math.max(w0, h0)
          const c = document.createElement('canvas')
          c.width = Math.max(1, Math.round(w0 * s))
          c.height = Math.max(1, Math.round(h0 * s))
          c.getContext('2d')!.drawImage(el, 0, 0, c.width, c.height)
          return c
        } finally {
          URL.revokeObjectURL(url)
        }
      })()
      images.set(key, p)
    }
    return p
  }

  const files: PsdFile[] = []
  let done = 0
  for (const group of groups) {
    const job = group[0]
    const b = bounds(job.bleed)
    const W = Math.max(1, Math.ceil(b.width * k)), H = Math.max(1, Math.ceil(b.height * k))
    if (W > 30000 || H > 30000) throw new Error(`${job.pieceName}: pezzo troppo grande per un PSD a ${dpi} dpi.`)
    const px = ([x, y]: Vec): Vec => [(x - b.minX) * k, (b.maxY - y) * k]
    /** Coordinate del pezzo (mm, y verso l'alto) sul canvas di un livello che inizia in (lx, ly). */
    const pieceSpace = (ctx: CanvasRenderingContext2D, lx: number, ly: number) => ctx.setTransform(k, 0, 0, -k, -b.minX * k - lx, b.maxY * k - ly)
    const poly = (ctx: CanvasRenderingContext2D, pts: Vec[]) => { ctx.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1]); ctx.closePath() }
    const clipBleed = (ctx: CanvasRenderingContext2D, lx: number, ly: number) => { pieceSpace(ctx, lx, ly); ctx.beginPath(); poly(ctx, job.bleed); ctx.clip() }
    /** Immagine che copre il riquadro (mm) di un poligono, in px del livello. */
    const cover = (ctx: CanvasRenderingContext2D, img: Img, box: { minX: number; minY: number; width: number; height: number }, lx: number, ly: number) => {
      const s = Math.max(box.width / img.width, box.height / img.height)
      const dw = img.width * s, dh = img.height * s
      const x = box.minX + (box.width - dw) / 2, top = box.minY + (box.height - dh) / 2 + dh
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.drawImage(img, (x - b.minX) * k - lx, (b.maxY - top) * k - ly, dw * k, dh * k)
    }

    const composite = document.createElement('canvas')
    composite.width = W
    composite.height = H
    const cctx = composite.getContext('2d')!

    /** Livello disegnato su un canvas (riquadro in px del documento), compresso subito. */
    const layer = async (name: string, box: { left: number; top: number; width: number; height: number } | null, draw: (ctx: CanvasRenderingContext2D, lx: number, ly: number) => unknown, opts: { hidden?: boolean; trim?: boolean } = {}): Promise<PsdLayer | null> => {
      const full = box ?? { left: 0, top: 0, width: W, height: H }
      const left = Math.max(0, Math.floor(full.left)), top = Math.max(0, Math.floor(full.top))
      const right = Math.min(W, Math.ceil(full.left + full.width)), bottom = Math.min(H, Math.ceil(full.top + full.height))
      if (right <= left || bottom <= top) return null
      const c = document.createElement('canvas')
      c.width = right - left
      c.height = bottom - top
      const ctx = c.getContext('2d', { willReadFrequently: true })!
      ctx.save()
      clipBleed(ctx, left, top)
      await draw(ctx, left, top)
      ctx.restore()
      if (!opts.hidden) cctx.drawImage(c, left, top)
      let rgba: Uint8ClampedArray = ctx.getImageData(0, 0, c.width, c.height).data
      let l = { left, top, width: c.width, height: c.height }
      if (opts.trim) {
        // livelli grandi quasi vuoti (fasce, linea di taglio): solo il riquadro disegnato
        const a = alphaBox(rgba, c.width, c.height)
        if (!a) return null
        if (a.width < c.width || a.height < c.height) { rgba = cropRgba(rgba, c.width, a); l = { left: left + a.left, top: top + a.top, width: a.width, height: a.height } }
      }
      c.width = c.height = 0
      return compressLayer({ type: 'layer', name, ...l, rgba, hidden: opts.hidden })
    }

    /** Riquadro in px (documento) di un elemento ruotato. */
    const placementBox = (p: Placement) => {
      const a = (p.rotation * Math.PI) / 180
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => {
        const dx = (sx * p.w) / 2, dy = (sy * p.h) / 2
        return px([p.center[0] + dx * Math.cos(a) + dy * Math.sin(a), p.center[1] - dx * Math.sin(a) + dy * Math.cos(a)])
      })
      const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1])
      return { left: Math.min(...xs) - 2, top: Math.min(...ys) - 2, width: Math.max(...xs) - Math.min(...xs) + 4, height: Math.max(...ys) - Math.min(...ys) + 4 }
    }
    const drawPlacement = async (ctx: CanvasRenderingContext2D, p: Placement, lx: number, ly: number) => {
      const [cx, cy] = px(p.center)
      const wpx = p.w * k, hpx = p.h * k
      const logo = p.logo ? await image(p.logo, hpx * 0.3) : null
      const img = p.kind === 'image' && p.asset ? await image(p.asset, Math.max(wpx, hpx)) : null
      ctx.setTransform(1, 0, 0, 1, cx - lx, cy - ly)
      ctx.rotate((p.rotation * Math.PI) / 180)
      if (p.kind === 'text') drawFittedText(ctx, p.text ?? '', -wpx / 2, -hpx / 2, wpx, hpx, p.textStyle ?? textStyle, p.textKind ?? 'text', logo)
      else if (img) {
        const s = Math.min(wpx / img.width, hpx / img.height)
        ctx.drawImage(img, (-img.width * s) / 2, (-img.height * s) / 2, img.width * s, img.height * s)
      }
    }

    // dal basso verso l'alto (ordine della composita), poi i nodi si elencano dall'alto
    const base: PsdNode[] = []
    const fondo = await layer('Fondo', null, (ctx) => { ctx.fillStyle = job.fill; ctx.beginPath(); poly(ctx, job.bleed); ctx.fill() })
    if (fondo) base.unshift(fondo)
    if (job.allOver) {
      const ao = job.allOver
      const l = await layer('Grafica all-over', null, async (ctx, lx, ly) => {
        if (ao.template) {
          for (const pl of piecePattern(ao.template, job.bleed, job.origin)) {
            ctx.fillStyle = pl.color
            ctx.beginPath()
            for (const p of pl.polys) poly(ctx, p)
            ctx.fill()
          }
        } else cover(ctx, await image(ao, Math.max(W, H)), b, lx, ly)
      })
      if (l) base.unshift(l)
    }
    if (job.band && (job.band.shapes?.length || job.band.polys.length)) {
      const band = job.band
      const l = await layer('Fasce e righe', null, async (ctx, lx, ly) => {
        for (const s of band.shapes ?? []) { ctx.fillStyle = s.color; ctx.beginPath(); poly(ctx, s.poly); ctx.fill() }
        for (const p of band.polys) {
          if (band.color) { ctx.fillStyle = band.color; ctx.beginPath(); poly(ctx, p); ctx.fill() }
          else if (band.asset) {
            const img = await image(band.asset, Math.max(W, H))
            ctx.save()
            ctx.beginPath(); poly(ctx, p); ctx.clip()
            cover(ctx, img, bounds(p), lx, ly)
            ctx.restore()
            pieceSpace(ctx, lx, ly)
          }
        }
      }, { trim: true })
      if (l) base.unshift(l)
    }
    const elementGroup = async (name: string, list: Placement[]): Promise<PsdGroup | null> => {
      const children: PsdNode[] = []
      const counts = new Map<string, number>()
      for (const p of list) {
        const n = (counts.get(p.label) ?? 0) + 1
        counts.set(p.label, n)
        const label = list.filter((x) => x.label === p.label).length > 1 ? `${p.label} ${n}` : p.label
        const l = await layer(p.kind === 'text' ? `${label} “${p.text}”` : label, placementBox(p), (ctx, lx, ly) => drawPlacement(ctx, p, lx, ly))
        if (l) children.unshift(l)
      }
      return children.length ? { type: 'group', name, children, open: true } : null
    }
    const logos = await elementGroup('Loghi e grafiche', job.placements.filter((p) => p.layer === 'logo'))
    const sponsors = await elementGroup('Sponsor', job.placements.filter((p) => p.layer === 'sponsor'))

    // giocatori: nome e numero di ogni riga del roster che usa questo pezzo
    const players: PsdGroup[] = []
    const seen = new Set<number>()
    for (const j of group) {
      if (seen.has(j.rosterIndex)) continue
      seen.add(j.rosterIndex)
      const list = j.placements.filter((p) => p.layer === 'name' || p.layer === 'number')
      if (!list.length) continue
      const hidden = players.length > 0
      const children: PsdNode[] = []
      for (const p of list) {
        const l = await layer(`${p.layer === 'number' ? 'Numero' : 'Nome'} ${p.text}`, placementBox(p), (ctx, lx, ly) => drawPlacement(ctx, p, lx, ly), { hidden })
        if (l) children.unshift(l)
      }
      if (children.length) {
        const title = [j.playerNumber, j.playerName].filter(Boolean).join(' ') || `Capo ${j.rosterIndex + 1}`
        players.push({ type: 'group', name: `${title} · taglia ${j.size}`, children, hidden, open: !hidden })
      }
    }
    const cut = await layer('Linea di taglio', null, (ctx) => {
      ctx.strokeStyle = CUT_COLOR
      ctx.lineWidth = Math.max(1 / k, 0.3)
      ctx.lineJoin = 'round'
      ctx.beginPath(); poly(ctx, job.cut); ctx.stroke()
    }, { trim: true })

    const nodes: PsdNode[] = [
      ...(cut ? [cut] : []),
      ...(players.length ? [{ type: 'group', name: 'Giocatori (nomi e numeri)', children: players, open: true } as PsdGroup] : []),
      ...(sponsors ? [sponsors] : []),
      ...(logos ? [logos] : []),
      ...base,
    ]
    const comp = compressComposite(cctx.getImageData(0, 0, W, H).data, W, H)
    composite.width = composite.height = 0
    const parts = writePsd({ width: W, height: H, dpi, nodes, composite: comp })
    // nome del pezzo del cartamodello, con il tipo di pezzo solo se il nome non lo dice già
    const pieceTitle = fileSafe(job.pieceName).includes(fileSafe(PIECE_LABEL[job.piece])) ? job.pieceName : `${PIECE_LABEL[job.piece]} ${job.pieceName}`
    const name = [job.componentLabel, pieceTitle, `taglia ${job.patternSize}`, job.mirrored ? 'specchiato' : null]
      .filter(Boolean).map((x) => fileSafe(x!)).join('_')
    files.push({ name: `${name}.psd`, parts, width: W, height: H })
    onProgress?.(++done, groups.length)
  }
  return files
}
