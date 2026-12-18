// Download per la produzione di una riga d'ordine (solo admin):
// 1. anteprima del prodotto finito (foglio unico con tutte le viste salvate);
// 2. file originali del cliente in un archivio ZIP, con riepilogo di posizioni e misure;
// 3. file di produzione: PDF vettoriale con i pezzi del cartamodello 1:1 disposti sul rotolo
//    (sublimazione), il foglio dei transfer DTF e le schede di posizionamento per serigrafia e ricamo,
//    oppure un PSD a livelli per pezzo (Photoshop); in quattro versioni (completa, senza nomi e
//    numeri, senza nomi, numeri e sponsor, solo grafica all-over e dettagli), vedi lib/production/versions.ts.

import { useEffect, useState } from 'react'
import { AlertTriangle, FileArchive, FileImage, Printer } from 'lucide-react'
import type { OrderItem } from '@/types/db'
import type { AssetRef, Configuration } from '@/types/config'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { slugify } from '@/lib/slug'
import { publicUrl, signedUrl, UPLOADS_BUCKET } from '@/lib/storage'
import { SECTION_LABEL, zoneAnchorText, zoneLabel as sideLabel, zoneReference } from '@/lib/patterns/placement'
import { TECHNIQUE_LABEL } from '@/lib/printing'
import { TEXT_FONTS } from '@/lib/textFit'
import type { PrintZone, TechniqueCode } from '@/types/config'
import type { ModelShape } from '@/types/db'
import { listTechniques } from '@/features/catalog/techniques'
import { Button } from '@/components/ui/Button'
import { Field, Input, Select } from '@/components/ui/Form'
import { Modal } from '@/components/ui/Overlay'
import { useUi } from '@/components/ui/Toast'
import { previewDisplayUrl } from '@/features/cart/assets'
import { orderItemSizeGroups } from '@/features/orders/components'
import { getProductById } from '@/features/catalog/api'
import { DEFAULT_BASE } from '@/features/configurator/useConfigurator'
import type { ProductionPiece } from '@/lib/production/plan'
import type { ProductionSettings } from '@/lib/production/pdf'
import { PRODUCTION_VERSIONS, planForVersion, versionInfo, type ProductionVersion } from '@/lib/production/versions'

type OutputFormat = 'pdf' | 'psd'
const PSD_DPI_OPTIONS = [100, 150, 200]

const VIEWS = [['front', 'Fronte'], ['back', 'Retro'], ['sleeveLeft', 'Manica sinistra'], ['sleeveRight', 'Manica destra']] as const
const DEFAULT_TEXT = { color: '#FFFFFF', outline: null, font: 'block' as const }

function save(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}

async function fetchBytes(bucket: string, path: string): Promise<Uint8Array> {
  const url = bucket === UPLOADS_BUCKET || bucket === 'customer-uploads' ? await signedUrl(bucket, path) : publicUrl(path)
  if (!url) throw new Error(`File non disponibile: ${path}`)
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Download non riuscito (${res.status}): ${path}`)
  return new Uint8Array(await res.arrayBuffer())
}

const extOf = (name?: string, mime?: string) =>
  (name?.match(/\.([a-z0-9]{2,5})$/i)?.[1] ?? ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/svg+xml': 'svg', 'image/webp': 'webp' } as Record<string, string>)[mime ?? ''] ?? 'bin').toLowerCase()

export function ProductionDownloads({ item, orderRef, index }: { item: OrderItem; orderRef: string; index: number }) {
  const { toast } = useUi()
  const [busy, setBusy] = useState<'preview' | 'zip' | null>(null)
  const [pdfOpen, setPdfOpen] = useState(false)
  const base = `${orderRef}_riga-${index + 1}`
  const config = (item.configuration ?? {}) as Configuration
  const views = VIEWS.filter(([k]) => config.preview?.[k])

  const downloadPreview = async () => {
    setBusy('preview')
    try {
      const imgs = await Promise.all(views.map(async ([k, label]) => {
        const url = await previewDisplayUrl(config.preview?.[k])
        if (!url) return null
        const img = new Image()
        img.crossOrigin = 'anonymous'
        img.src = url
        await img.decode()
        return { img, label }
      }))
      const list = imgs.filter(Boolean) as { img: HTMLImageElement; label: string }[]
      if (!list.length) throw new Error('Nessuna anteprima salvata per questo articolo.')
      // celle larghe 900 px, alte quanto serve alla vista più alta (il kit, maglia sopra pantaloncino,
      // è verticale), entro 1400 px
      const cell = 900, pad = 40, head = 110
      const cellH = Math.min(1400, Math.max(cell - 40, ...list.map(({ img }) => cell * img.naturalHeight / img.naturalWidth))) + 40
      const c = document.createElement('canvas')
      c.width = pad + list.length * (cell + pad)
      c.height = head + cellH + pad * 2
      const g = c.getContext('2d')!
      g.fillStyle = '#ffffff'
      g.fillRect(0, 0, c.width, c.height)
      g.fillStyle = '#0E0E10'
      g.font = '700 34px Inter, sans-serif'
      g.fillText(`${orderRef} · ${item.product_name}`, pad, 58)
      list.forEach(({ img, label }, i) => {
        const x = pad + i * (cell + pad), y = head
        const s = Math.min(cell / img.naturalWidth, (cellH - 40) / img.naturalHeight)
        g.drawImage(img, x + (cell - img.naturalWidth * s) / 2, y + 40, img.naturalWidth * s, img.naturalHeight * s)
        g.fillStyle = '#6B6B73'
        g.font = '600 24px Inter, sans-serif'
        g.fillText(label, x, y + 20)
      })
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'))
      if (blob) save(blob, `${base}_anteprima.png`)
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(null)
    }
  }

  const downloadZip = async () => {
    setBusy('zip')
    try {
      const { default: JSZip } = await import('jszip')
      const zip = new JSZip()
      const lines: string[] = [`Ordine ${orderRef} · riga ${index + 1} · ${item.product_name}`, '']
      const rows = (item.order_item_customizations ?? []).filter((c) => c.asset_path)
      for (const [i, c] of rows.entries()) {
        const m = c.asset_meta as Record<string, unknown>
        const zone = (m.zone as keyof typeof SECTION_LABEL | undefined) ?? (c.side ?? 'front')
        const shape = (m.shape as ModelShape | undefined) ?? null
        const isPrintZone = ['front', 'back', 'sleeve_left', 'sleeve_right'].includes(zone)
        // nome dell'area scelto dall'admin (es. "Frontale inferiore"), altrimenti il nome del lato
        const zoneLabel = m.numberLogo ? 'in ogni cifra dei numeri' : (m.zoneLabel as string | undefined) || (isPrintZone ? sideLabel(zone as PrintZone, shape) : SECTION_LABEL[zone as keyof typeof SECTION_LABEL] ?? String(zone))
        const name = `${String(i + 1).padStart(2, '0')}_${slugify(c.area_name)}_${slugify(zoneLabel)}.${extOf(m.name as string, m.mime as string)}`
        zip.file(name, await fetchBytes(c.asset_bucket ?? UPLOADS_BUCKET, c.asset_path!))
        const pos = m.free
          ? `${m.technique ? ` · ${TECHNIQUE_LABEL[m.technique as TechniqueCode] ?? m.technique}` : ''} · ${m.heightCm ? `${m.widthCm} × ${m.heightCm} cm` : `larghezza ${m.widthCm} cm`} · ${Number(m.xCm) === 0 ? 'centrato' : `${Math.abs(Number(m.xCm))} cm a ${Number(m.xCm) > 0 ? 'destra' : 'sinistra'} del centro`} · ${m.yCm} cm ${zoneReference(zone as PrintZone, shape).toLowerCase()}${Number(m.rotation) ? ` · ruotato ${m.rotation}°` : ''}`
          : ''
        lines.push(`${name}: ${c.area_name} (${zoneLabel})${pos} · file originale "${m.name ?? ''}"${m.width ? ` ${m.width}×${m.height} px` : ''}${m.effectiveDpi ? ` · ≈${m.effectiveDpi} dpi` : ''}`)
      }
      if (!rows.length) throw new Error('Il cliente non ha caricato file per questo articolo.')
      // nomi e numeri: misure di stampa, carattere e logo nel numero
      const texts = (item.order_item_customizations ?? []).filter((c) => (c.area_type === 'text' || c.area_type === 'number') && !(c.asset_meta as { free?: boolean }).free)
      if (texts.length) {
        lines.push('', 'Nomi e numeri (altezza di lettere e cifre; i testi più larghi della larghezza massima sono stretti):')
        for (const c of texts) {
          const m = c.asset_meta as { widthCm?: number; heightCm?: number; font?: string; numberLogo?: boolean }
          lines.push(`- ${c.area_name}: ${m.heightCm ? `altezza ${m.heightCm} cm, larghezza massima ${m.widthCm} cm` : 'misure dell’area'}${m.font ? `, carattere ${TEXT_FONTS.find((f) => f.id === m.font)?.label ?? m.font}` : ''}${m.numberLogo ? ', con il logo in basso in ogni cifra' : ''}`)
        }
      }
      // distinta taglie (come il modulo d'ordine): pezzi e numeri per taglia, per componente
      const groups = orderItemSizeGroups(item)
      if (groups.length) {
        lines.push('', 'Riepilogo taglie:')
        for (const g of groups) {
          lines.push(`${g.label ?? 'Capi'} (${g.pieces} pz):`)
          for (const e of g.sizes) lines.push(`- ${e.size}: ${e.pieces} pz${e.numbers.length ? ` · numeri ${e.numbers.join(', ')}` : ''}`)
        }
      }
      lines.push('', `Posizioni misurate guardando il pezzo dall’esterno, dal punto di riferimento del cartamodello (${[...new Set(rows.map((c) => { const m = c.asset_meta as Record<string, unknown>; return zoneAnchorText(((m.zone as string) ?? c.side ?? 'front') as PrintZone, (m.shape as ModelShape) ?? null) }))].join(', ')}).`)
      zip.file('riepilogo.txt', lines.join('\r\n'))
      save(await zip.generateAsync({ type: 'blob' }), `${base}_file-cliente.zip`)
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="secondary" icon={<FileImage className="h-4 w-4" />} loading={busy === 'preview'} disabled={!views.length} onClick={() => void downloadPreview()}>Anteprima prodotto</Button>
      <Button size="sm" variant="secondary" icon={<FileArchive className="h-4 w-4" />} loading={busy === 'zip'} onClick={() => void downloadZip()}>File del cliente (ZIP)</Button>
      {item.product_id && <Button size="sm" icon={<Printer className="h-4 w-4" />} onClick={() => setPdfOpen(true)}>File di produzione (PDF)</Button>}
      {pdfOpen && <ProductionDialog item={item} orderRef={orderRef} base={base} onClose={() => setPdfOpen(false)} />}
    </div>
  )
}

const SETTINGS_KEY = 'production'

function ProductionDialog({ item, orderRef, base, onClose }: { item: OrderItem; orderRef: string; base: string; onClose: () => void }) {
  const { toast } = useUi()
  const [s, setS] = useState<Record<keyof ProductionSettings, string> & { remember: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [report, setReport] = useState<{ warnings: string[]; result?: string } | null>(null)
  const [version, setVersion] = useState<ProductionVersion>('full')
  const [format, setFormat] = useState<OutputFormat>('pdf')
  const [dpi, setDpi] = useState(150)
  const [progress, setProgress] = useState<string | null>(null)

  // impostazioni salvate (nessun valore inventato: i campi restano vuoti finché l'admin non li compila)
  useEffect(() => {
    void supabase.from('settings').select('value').eq('key', SETTINGS_KEY).maybeSingle().then(({ data }) => {
      const v = (data?.value ?? {}) as Partial<ProductionSettings>
      setS({
        rollWidthMm: v.rollWidthMm ? String(v.rollWidthMm / 10) : '', bleedMm: v.bleedMm != null ? String(v.bleedMm) : '',
        gapMm: v.gapMm != null ? String(v.gapMm) : '', maxPageMm: v.maxPageMm ? String(v.maxPageMm / 1000) : '',
        mirror: v.mirror ? '1' : '', remember: true,
      })
    })
  }, [])

  const generate = async () => {
    if (!s) return
    const num = (x: string) => Number(x.replace(',', '.'))
    const settings: ProductionSettings = { rollWidthMm: num(s.rollWidthMm) * 10, bleedMm: num(s.bleedMm), gapMm: num(s.gapMm), maxPageMm: num(s.maxPageMm) * 1000, mirror: s.mirror === '1' }
    // il PSD (un file per pezzo) usa solo l'abbondanza; il PDF dispone i pezzi sul rotolo
    if (format === 'psd' ? !(s.bleedMm.trim() && settings.bleedMm >= 0) : !(settings.rollWidthMm > 0 && settings.bleedMm >= 0 && settings.gapMm >= 0 && settings.maxPageMm > 0)) {
      toast(format === 'psd' ? 'Compila l’abbondanza oltre il taglio.' : 'Compila larghezza del rotolo, abbondanza, distanza e lunghezza massima.', 'error')
      return
    }
    setBusy(true)
    setReport(null)
    setProgress(null)
    try {
      if (s.remember && format === 'pdf') await supabase.from('settings').upsert({ key: SETTINGS_KEY, value: settings, is_public: false })
      const config = item.configuration as Configuration
      const product = await getProductById(item.product_id!)
      if (!product) throw new Error('Prodotto non trovato.')
      const { data: sets, error } = await supabase.from('pattern_sets').select('*, pattern_pieces(*)').eq('product_id', product.id)
      if (error) throw error
      // per ogni componente: cartamodello della tipologia scelta se esiste, altrimenti quello generico
      const comps = product.product_type === 'kit' && product.kit_items.length ? product.kit_items.map((k) => k.id as string | null) : [null]
      const pieces: ProductionPiece[] = []
      const referenceSize: Record<string, string | null> = {}
      for (const comp of comps) {
        const mine = (sets ?? []).filter((x) => (x.kit_item_id ?? null) === comp)
        const set = mine.find((x) => x.garment_type_id && x.garment_type_id === config.garmentTypeId) ?? mine.find((x) => !x.garment_type_id)
        if (!set) continue
        referenceSize[comp ?? 'main'] = set.reference_size
        for (const p of set.pattern_pieces as ProductionPiece[]) pieces.push({ ...p, kitItemId: comp })
      }
      const variant = product.product_variants.find((v) => v.id === config.variantId)
      const baseColor = variant?.color_hex ?? config.baseColor ?? DEFAULT_BASE
      const { buildPlan } = await import('@/lib/production/plan')
      const techniques = await listTechniques().catch(() => [])
      const fullPlan = buildPlan({
        product, config, pieces, referenceSize, baseColor, secondaryColor: variant?.secondary_hex ?? null,
        textStyle: config.textStyle ?? DEFAULT_TEXT, bleedMm: settings.bleedMm, techniques,
      })
      if (!fullPlan.jobs.length && !fullPlan.transfers.length && !fullPlan.specs.length) {
        throw new Error(fullPlan.warnings[0] ?? (pieces.length ? 'Nessun pezzo da stampare.' : 'Questo prodotto non ha cartamodelli né aree di stampa: carica il cartamodello nella scheda Cartamodelli del prodotto.'))
      }
      const plan = planForVersion(fullPlan, version)
      const info = versionInfo(version)
      const textStyle = config.textStyle ?? DEFAULT_TEXT
      const load = (a: AssetRef) => fetchBytes(a.bucket, a.path!)

      if (format === 'psd') {
        if (!plan.jobs.length) throw new Error(plan.warnings[0] ?? 'Nessun pezzo del cartamodello da sublimare: il PSD si crea dai pezzi del cartamodello (scheda Cartamodelli del prodotto).')
        const [{ buildProductionPsds }, { default: JSZip }] = await Promise.all([import('@/lib/production/psdPieces'), import('jszip')])
        const files = await buildProductionPsds(plan.jobs, dpi, textStyle, load, (d, t) => setProgress(`Pezzo ${d} di ${t}`))
        setProgress('Compressione dell’archivio…')
        const zip = new JSZip()
        const used = new Set<string>()
        for (const f of files) {
          let name = f.name
          for (let i = 2; used.has(name); i++) name = f.name.replace(/\.psd$/, `_${i}.psd`)
          used.add(name)
          zip.file(name, new Blob(f.parts as BlobPart[]))
        }
        zip.file('LEGGIMI.txt', [
          `File di produzione ${orderRef} – ${item.product_name}`,
          `Versione: ${info.label}`,
          `Un file Photoshop (PSD a livelli) per ogni pezzo del cartamodello, in scala reale a ${dpi} dpi, con ${settings.bleedMm} mm di abbondanza oltre la linea di taglio.`,
          'Livelli: Linea di taglio; Giocatori (un gruppo per giocatore con nome e numero, visibile solo il primo: accendi un giocatore alla volta); Sponsor; Loghi e grafiche; Fasce e righe; Grafica all-over; Fondo.',
          'Ogni grafica è un livello a sé, già ritagliato sul pezzo. Per i tracciati vettoriali (Illustrator), il foglio DTF e le schede di posizionamento usa il PDF.',
          ...(plan.warnings.length ? ['', 'Avvisi:', ...plan.warnings.map((w) => `- ${w}`)] : []),
        ].join('\r\n'))
        const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 3 } })
        save(blob, `${base}_photoshop${info.suffix}.zip`)
        setReport({
          warnings: plan.warnings,
          result: `${files.length} ${files.length === 1 ? 'file PSD' : 'file PSD'} a ${dpi} dpi (${info.label.toLowerCase()}), archivio di ${(blob.size / 1048576).toFixed(1).replace('.', ',')} MB.`,
        })
        return
      }

      const { buildProductionPdf } = await import('@/lib/production/pdf')
      const pdf = await buildProductionPdf(plan, settings, {
        orderRef, productName: item.product_name, colorName: variant?.name ?? null, baseColor, secondaryColor: variant?.secondary_hex ?? null,
        notes: config.customDescription ?? null, roster: config.roster ?? [], warnings: plan.warnings,
        version: version === 'full' ? undefined : info.label,
      }, textStyle, load)
      save(new Blob([pdf.bytes as BlobPart], { type: 'application/pdf' }), `${base}_produzione${info.suffix}.pdf`)
      setReport({
        warnings: [...plan.warnings, ...(pdf.tooWide.length ? [`${pdf.tooWide.length} pezzi sono più larghi del rotolo e non sono stati disposti.`] : [])],
        result: [
          pdf.pieces ? `${pdf.pieces} pezzi su ${pdf.pages} ${pdf.pages === 1 ? 'pagina' : 'pagine'} · circa ${(pdf.lengthMm / 1000).toFixed(2).replace('.', ',')} m di rotolo` : null,
          pdf.transfers ? `${pdf.transfers} transfer DTF · circa ${(pdf.dtfLengthMm / 1000).toFixed(2).replace('.', ',')} m` : null,
          pdf.specSheets ? `${pdf.specSheets} ${pdf.specSheets === 1 ? 'scheda' : 'schede'} di posizionamento` : null,
        ].filter(Boolean).join(' · ') + '.',
      })
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }

  const set = (k: keyof ProductionSettings) => (e: React.ChangeEvent<HTMLInputElement>) => s && setS({ ...s, [k]: e.target.value })
  return (
    <Modal open onClose={onClose} size="lg" title="File di produzione" description="In scala reale: i pezzi del cartamodello di ogni giocatore nella sua taglia, in vettoriale per Illustrator (PDF) o a livelli per Photoshop (PSD)."
      footer={<><Button variant="ghost" onClick={onClose}>Chiudi</Button><Button loading={busy} disabled={!s} icon={<Printer className="h-4 w-4" />} onClick={() => void generate()}>{format === 'psd' ? 'Genera PSD' : 'Genera PDF'}</Button></>}>
      {!s ? null : (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Versione" hint={PRODUCTION_VERSIONS.find((v) => v.id === version)?.hint}>
              <Select value={version} onChange={(e) => setVersion(e.target.value as ProductionVersion)}>
                {PRODUCTION_VERSIONS.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
              </Select>
            </Field>
            <Field label="Formato" hint={format === 'psd'
              ? 'Un PSD a livelli per pezzo (ZIP): fondo, grafica all-over, fasce e righe, ogni logo e sponsor, nome e numero di ogni giocatore.'
              : 'PDF vettoriale: in Illustrator ogni pezzo, grafica, nome e numero è un oggetto modificabile (nomi e numeri in tracciati).'}>
              <Select value={format} onChange={(e) => setFormat(e.target.value as OutputFormat)}>
                <option value="pdf">PDF vettoriale (Illustrator, RIP)</option>
                <option value="psd">PSD a livelli (Photoshop)</option>
              </Select>
            </Field>
            {format === 'psd' && (
              <Field label="Risoluzione dei PSD" hint="I PSD sono in scala reale: a risoluzioni alte i file diventano molto pesanti.">
                <Select value={String(dpi)} onChange={(e) => setDpi(Number(e.target.value))}>
                  {PSD_DPI_OPTIONS.map((d) => <option key={d} value={d}>{d} dpi</option>)}
                </Select>
              </Field>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {format === 'pdf' && <Field label="Larghezza utile del rotolo (cm)"><Input inputMode="decimal" value={s.rollWidthMm} onChange={set('rollWidthMm')} /></Field>}
            <Field label="Abbondanza oltre il taglio (mm)"><Input inputMode="decimal" value={s.bleedMm} onChange={set('bleedMm')} /></Field>
            {format === 'pdf' && <Field label="Distanza tra i pezzi (mm)"><Input inputMode="decimal" value={s.gapMm} onChange={set('gapMm')} /></Field>}
            {format === 'pdf' && <Field label="Lunghezza massima per pagina (m)" hint="Oltre questa lunghezza il rotolo prosegue su una nuova pagina."><Input inputMode="decimal" value={s.maxPageMm} onChange={set('maxPageMm')} /></Field>}
          </div>
          {format === 'pdf' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-ink-900" checked={s.mirror === '1'} onChange={(e) => setS({ ...s, mirror: e.target.checked ? '1' : '' })} /> Specchia le pagine per la stampa su carta transfer (se il RIP non lo fa)</label>}
          {format === 'pdf' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-ink-900" checked={s.remember} onChange={(e) => setS({ ...s, remember: e.target.checked })} /> Ricorda queste impostazioni</label>}
          <p className="text-xs text-ink-500">
            {format === 'pdf'
              ? 'Ogni pezzo ha la linea di taglio sul colore spot “CutContour” e un’etichetta sotto il pezzo, sul tessuto di scarto. Livelli PDF per fondo, grafica all-over, fasce e righe, loghi, sponsor, nomi, numeri, linea di taglio ed etichette. Stampa sempre al 100%.'
              : 'Un file per pezzo, valido per tutta la squadra: nel gruppo Giocatori accendi il nome e il numero di un giocatore alla volta.'}
          </p>
          {progress && <p className="rounded-xl bg-ink-50 p-3 text-sm text-ink-700" role="status">{progress}</p>}
          {report?.result && <p className="rounded-xl bg-success-50 p-3 text-sm text-success-700">{format === 'psd' ? 'Archivio scaricato' : 'PDF scaricato'}: {report.result}</p>}
          {report?.warnings.map((w) => <p key={w} className="flex gap-2 rounded-xl bg-warning-50 p-3 text-sm text-warning-700"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{w}</p>)}
        </div>
      )}
    </Modal>
  )
}
