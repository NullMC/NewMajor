import { useEffect, useState } from 'react'
import { Download, ImageOff, Landmark, Copy } from 'lucide-react'
import type { AddressSnapshot, ModelShape, Order, OrderItem, OrderStatus, ProductDetail, BankTransferSettings } from '@/types/db'
import type { Configuration, PrintZone, TechniqueCode } from '@/types/config'
import { TECHNIQUE_LABEL } from '@/lib/printing'
import { TEXT_FONTS } from '@/lib/textFit'
import { zoneLabel, zoneReference } from '@/lib/patterns/placement'
import { cn } from '@/lib/cn'
import { formatPrice, PAYMENT_STATUS_LABEL } from '@/lib/format'
import { downloadUrl, signedUrl, UPLOADS_BUCKET } from '@/lib/storage'
import { Badge, ProgressBar } from '@/components/ui/Display'
import { useUi } from '@/components/ui/Toast'
import { previewDisplayUrl } from '@/features/cart/assets'
import { sizeSummary, type SizeGroup } from '@/lib/sizeSummary'
import { vatBreakdown } from '@/lib/pricing'

// Stato e avanzamento ----------------------------------------------------------------

export function StatusBadge({ status }: { status?: Pick<OrderStatus, 'label' | 'is_cancelled' | 'is_final'> | null }) {
  if (!status) return null
  const tone = status.is_cancelled ? 'danger' : status.is_final ? 'success' : 'gold'
  return <Badge tone={tone}>{status.label}</Badge>
}

export function PaymentBadge({ status }: { status: Order['payment_status'] }) {
  const tone = status === 'paid' ? 'success' : status === 'awaiting_transfer' ? 'warning' : status === 'refunded' ? 'neutral' : 'neutral'
  return <Badge tone={tone}>{PAYMENT_STATUS_LABEL[status]}</Badge>
}

/** Barra di avanzamento: riflette lo stato impostato manualmente dall'admin. */
export function OrderProgress({ status, statuses }: { status: OrderStatus; statuses: OrderStatus[] }) {
  const steps = statuses.filter((s) => s.is_active && !s.is_cancelled).sort((a, b) => a.sort_order - b.sort_order)
  if (status.is_cancelled) {
    return (
      <div>
        <ProgressBar value={100} tone="danger" label="Ordine annullato" />
        <p className="mt-2 text-sm font-medium text-danger-700">{status.label}</p>
      </div>
    )
  }
  const currentIndex = steps.findIndex((s) => s.id === status.id)
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-semibold">{status.label}</p>
        <p className="text-sm text-ink-500">{status.progress}%</p>
      </div>
      <ProgressBar value={status.progress} label={`Avanzamento ordine: ${status.label}`} className="mt-2" />
      {status.description && <p className="mt-2 text-sm text-ink-500">{status.description}</p>}
      <ol className="no-scrollbar mt-5 flex gap-1 overflow-x-auto" aria-label="Fasi dell'ordine">
        {steps.map((s, i) => (
          <li key={s.id} className="min-w-[5.5rem] flex-1">
            <div className={cn('h-1 rounded-full', i <= currentIndex ? 'bg-ink-900' : 'bg-ink-200')} />
            <p className={cn('mt-1.5 text-2xs leading-tight', i === currentIndex ? 'font-semibold text-ink-900' : i < currentIndex ? 'text-ink-600' : 'text-ink-400')}>
              {s.label}
            </p>
          </li>
        ))}
      </ol>
    </div>
  )
}

// Indirizzi ----------------------------------------------------------------------

export function AddressBlock({ a }: { a: AddressSnapshot | null | undefined }) {
  if (!a) return <p className="text-sm text-ink-500">—</p>
  return (
    <address className="text-sm not-italic leading-6 text-ink-700">
      <span className="font-medium text-ink-900">{a.full_name}</span><br />
      {a.company && <>{a.company}<br /></>}
      {a.line1}{a.line2 ? `, ${a.line2}` : ''}<br />
      {a.postal_code} {a.city}{a.province ? ` (${a.province})` : ''} — {a.country}
      {a.phone && <><br />{a.phone}</>}
      {a.vat_number && <><br />P. IVA {a.vat_number}</>}
      {a.fiscal_code && <><br />C.F. {a.fiscal_code}</>}
    </address>
  )
}

// Bonifico -------------------------------------------------------------------------

/** Ordine ancora prima della conferma (in attesa o con la bozza grafica da approvare): il saldo non è ancora dovuto. */
export const beforeConfirmation = (o: Pick<Order, 'order_statuses'>) =>
  ['pending_confirmation', 'artwork_approval'].includes(o.order_statuses?.code ?? 'pending_confirmation')

/** Coordinate del bonifico solo dalla conferma dell'ordine (dopo l'approvazione della bozza). */
export function BankTransferBlock({ order, bank }: { order: Pick<Order, 'order_statuses' | 'reference' | 'total' | 'payment_method' | 'payment_status'>; bank: BankTransferSettings }) {
  if (order.payment_method !== 'bank_transfer' || order.order_statuses?.is_cancelled) return null
  if (beforeConfirmation(order)) {
    return (
      <div className="rounded-2xl border border-gold-300 bg-gold-100/50 p-5 text-sm">
        <p className="flex items-center gap-2 font-semibold"><Landmark className="h-5 w-5 text-gold-700" aria-hidden /> Bonifico bancario</p>
        <p className="mt-2 text-ink-700">Riceverai la bozza grafica da approvare; il saldo si versa alla conferma dell’ordine. Le coordinate per il bonifico compariranno qui.</p>
      </div>
    )
  }
  if (order.payment_status === 'paid') return null
  return <BankTransferInstructions bank={bank} reference={order.reference} total={order.total} />
}

export function BankTransferInstructions({ bank, reference, total }: { bank: BankTransferSettings; reference: string; total: number }) {
  const { toast } = useUi()
  const copy = (v: string) => navigator.clipboard?.writeText(v).then(() => toast('Copiato'))
  const configured = !!bank.iban
  return (
    <div className="rounded-2xl border border-gold-300 bg-gold-100/50 p-5">
      <p className="flex items-center gap-2 font-semibold"><Landmark className="h-5 w-5 text-gold-700" aria-hidden /> Istruzioni per il bonifico</p>
      {configured ? (
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <Row label="Intestatario" value={bank.account_holder} />
          <Row label="IBAN" value={bank.iban} onCopy={() => copy(bank.iban.replace(/\s/g, ''))} mono />
          {bank.bank_name && <Row label="Banca" value={bank.bank_name} />}
          {bank.bic && <Row label="BIC/SWIFT" value={bank.bic} mono />}
          <Row label="Causale" value={`Ordine ${reference}`} onCopy={() => copy(`Ordine ${reference}`)} />
          <Row label="Importo" value={formatPrice(total)} />
        </dl>
      ) : (
        <p className="mt-3 text-sm text-ink-700">Le coordinate bancarie ti verranno comunicate alla conferma dell’ordine.</p>
      )}
      {bank.instructions && <p className="mt-4 text-sm text-ink-600">{bank.instructions}</p>}
    </div>
  )
}

function Row({ label, value, onCopy, mono }: { label: string; value: string; onCopy?: () => void; mono?: boolean }) {
  return (
    <div>
      <dt className="text-ink-500">{label}</dt>
      <dd className="mt-0.5 flex items-center gap-2 font-medium text-ink-900">
        <span className={cn('break-all', mono && 'font-mono text-[13px]')}>{value || '—'}</span>
        {onCopy && value && (
          <button type="button" onClick={onCopy} className="rounded p-1 text-ink-500 hover:bg-white hover:text-ink-900" aria-label={`Copia ${label}`}>
            <Copy className="h-3.5 w-3.5" />
          </button>
        )}
      </dd>
    </div>
  )
}

/** Area (o zona) e, per loghi/sponsor liberi, misure e posizione in cm. */
const fontLabel = (id: string) => TEXT_FONTS.find((f) => f.id === id)?.label ?? id

function placementText(side: string | null, m: Record<string, unknown>, areaType?: string) {
  const shape = (m.shape as ModelShape | undefined) ?? null
  const zones: Record<string, string> = {
    front: 'Fronte', back: 'Retro', leg_left: 'Gamba sinistra', leg_right: 'Gamba destra',
    sleeve_left: zoneLabel('sleeve_left', shape), sleeve_right: zoneLabel('sleeve_right', shape),
    ...(shape === 'backpack' ? { front: zoneLabel('front', shape), back: zoneLabel('back', shape) } : {}),
  }
  if (m.band) return m.mode === 'color' ? 'Fascia o righe in colore (dettaglio nel file di produzione)' : 'Fascia con grafica'
  if (m.numberLogo && areaType === 'logo') return 'In basso dentro ogni cifra, su tutti i numeri'
  const zone = (m.zone as string) ?? side ?? 'front'
  // nome dell'area scelto dall'admin (es. "Frontale inferiore", "Davanti sinistro")
  if (typeof m.zoneLabel === 'string' && m.zoneLabel) zones[zone] = m.zoneLabel
  const fmt = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',')
  const technique = m.technique ? TECHNIQUE_LABEL[m.technique as TechniqueCode] ?? String(m.technique) : null
  if (!m.free) {
    // nomi e numeri: altezza delle lettere o cifre, larghezza massima, carattere, logo nel numero
    if (areaType === 'text' || areaType === 'number') {
      const size = m.heightCm ? `alt. ${fmt(Number(m.heightCm))} cm · largh. max ${fmt(Number(m.widthCm))} cm` : null
      return [zones[zone] ?? zone, size, typeof m.font === 'string' ? `carattere ${fontLabel(m.font)}` : null, m.numberLogo ? 'con il logo nel numero' : null].filter(Boolean).join(' · ')
    }
    // aree libere degli ordini manuali: tecnica e misure se indicate
    const size = m.widthCm && m.heightCm ? `${fmt(Number(m.widthCm))} × ${fmt(Number(m.heightCm))} cm` : null
    return [zones[zone] ?? zone, technique, size].filter(Boolean).join(' · ')
  }
  const x = Number(m.xCm), y = Number(m.yCm)
  const size = m.heightCm ? `${fmt(Number(m.widthCm))} × ${fmt(Number(m.heightCm))} cm` : `${fmt(Number(m.widthCm))} cm di larghezza`
  return `${zones[zone] ?? zone}${technique ? ` · ${technique}` : ''} · ${size} · ${x === 0 ? 'centrato' : `${fmt(Math.abs(x))} cm a ${x > 0 ? 'destra' : 'sinistra'}`} · ${fmt(y)} cm ${zoneReference(zone as PrintZone, shape).toLowerCase()}${zone === 'back' && zoneReference(zone as PrintZone, shape) === 'Sotto il collo' ? ' (dietro)' : ''}${Number(m.rotation) ? ` · ${m.rotation}°` : ''}`
}

/** Aree di stampa raggruppate per tecnica, con il prezzo a capo. */
function techniqueSummary(rows: NonNullable<OrderItem['order_item_customizations']>) {
  const out = new Map<string, { count: number; price: number; priced: boolean }>()
  for (const c of rows) {
    const m = c.asset_meta as { technique?: string; price?: number }
    if (!m.technique) continue
    const k = TECHNIQUE_LABEL[m.technique as TechniqueCode] ?? m.technique
    const g = out.get(k) ?? { count: 0, price: 0, priced: false }
    g.count++
    if (typeof m.price === 'number') { g.price += m.price; g.priced = true }
    out.set(k, g)
  }
  return [...out]
}

// Anteprime -----------------------------------------------------------------------

export function PreviewThumbs({ preview, className, size = 'md' }: { preview?: Configuration['preview']; className?: string; size?: 'sm' | 'md' }) {
  const [urls, setUrls] = useState<{ front?: string | null; back?: string | null; sleeveLeft?: string | null; sleeveRight?: string | null }>({})
  useEffect(() => {
    let cancelled = false
    Promise.all([previewDisplayUrl(preview?.front), previewDisplayUrl(preview?.back), previewDisplayUrl(preview?.sleeveLeft), previewDisplayUrl(preview?.sleeveRight)]).then(([front, back, sleeveLeft, sleeveRight]) => {
      if (!cancelled) setUrls({ front, back, sleeveLeft, sleeveRight })
    })
    return () => { cancelled = true }
  }, [preview?.front, preview?.back, preview?.sleeveLeft, preview?.sleeveRight])
  const box = size === 'sm' ? 'h-16 w-16' : 'h-24 w-24'
  if (!preview?.front && !preview?.back) {
    return <div className={cn('flex items-center justify-center rounded-xl bg-ink-100 text-ink-300', box, className)}><ImageOff className="h-5 w-5" aria-hidden /></div>
  }
  return (
    <div className={cn('flex gap-1.5', className)}>
      {(['front', 'back', 'sleeveLeft', 'sleeveRight'] as const).map((s) => urls[s] ? (
        <a key={s} href={urls[s]!} target="_blank" rel="noopener noreferrer" className={cn('overflow-hidden rounded-xl bg-ink-100 p-1', box)} aria-label={`Anteprima ${({ front: 'fronte', back: 'retro', sleeveLeft: 'manica sinistra', sleeveRight: 'manica destra' } as const)[s]}`}>
          <img src={urls[s]!} alt="" className="h-full w-full object-contain" loading="lazy" />
        </a>
      ) : null)}
    </div>
  )
}

// Riepilogo configurazione -------------------------------------------------------------

/** Righe leggibili della configurazione (per carrello e checkout). */
export function describeConfiguration(product: ProductDetail | undefined, config: Configuration) {
  const out: { label: string; value: string }[] = []
  if (!product) return out
  const gt = product.product_garment_types?.find((g) => g.garment_type_id === config.garmentTypeId)?.garment_types
  if (gt) out.push({ label: 'Tipologia', value: gt.name })
  const variant = product.product_variants.find((v) => v.id === config.variantId)
  if (variant) out.push({ label: 'Colore', value: variant.name })
  for (const o of product.product_options) {
    const vals = (o.product_option_values ?? []).filter((v) => config.optionValueIds.includes(v.id))
    if (vals.length) out.push({ label: o.name, value: vals.map((v) => v.label).join(', ') })
  }
  const areas = product.customization_areas.filter((a) => config.areas[a.id]?.enabled)
  if (areas.length) out.push({ label: 'Personalizzazioni', value: areas.map((a) => a.name).join(', ') })
  if (config.roster.length) {
    const sizes = new Map<string, number>()
    for (const r of config.roster) {
      const k = r.size ?? (r.sizes ? Object.values(r.sizes).join('/') : '')
      if (k) sizes.set(k, (sizes.get(k) ?? 0) + r.quantity)
    }
    if (sizes.size) out.push({ label: 'Taglie', value: [...sizes].map(([s, n]) => `${s}×${n}`).join(' · ') })
  }
  return out
}

/** Riepilogo taglie (pezzi e numeri per taglia), per componente nei kit. */
export function SizeSummaryTable({ groups, surcharges, stacked = false }: { groups: SizeGroup[]; surcharges?: Record<string, number>; stacked?: boolean }) {
  if (!groups.length) return null
  return (
    <div className={cn('grid gap-3', !stacked && 'sm:grid-cols-2')}>
      {groups.map((g) => (
        <div key={g.id ?? 'all'} className="overflow-x-auto rounded-xl border border-ink-200">
          <table className="w-full text-sm">
            <caption className="bg-ink-50 px-3 py-2 text-left text-xs font-semibold text-ink-700">
              {g.label ? `${g.label} · ` : ''}{g.pieces} {g.pieces === 1 ? 'pezzo' : 'pezzi'}
            </caption>
            <thead className="text-left text-2xs uppercase tracking-wider text-ink-500">
              <tr><th className="px-3 py-1.5">Taglia</th><th className="px-3 py-1.5 text-right">Pezzi</th><th className="px-3 py-1.5">Numeri</th></tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {g.sizes.map((e) => (
                <tr key={e.size}>
                  <td className="px-3 py-1.5 font-medium">
                    {e.size}
                    {surcharges?.[e.size] ? <span className="ml-1 text-xs font-normal text-ink-500">+{formatPrice(Number(surcharges[e.size]))}</span> : null}
                  </td>
                  <td className="px-3 py-1.5 text-right">{e.pieces}</td>
                  <td className="px-3 py-1.5 text-ink-600">{e.numbers.join(', ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  )
}

/** Riepilogo taglie di una riga ordine (componenti del kit dallo snapshot dell'ordine). */
export function orderItemSizeGroups(item: OrderItem): SizeGroup[] {
  const snap = (item.product_snapshot ?? {}) as { kit_items?: { id: string; label: string }[]; kit_modes?: Record<string, string> }
  const comps = (snap.kit_items ?? []).filter((k) => snap.kit_modes?.[k.id] !== 'off')
  const rows = (item.order_item_roster ?? []).map((r) => ({ size: r.size, sizes: r.sizes, quantity: r.quantity, number: r.player_number }))
  const isKit = comps.length > 0 || rows.some((r) => r.sizes && Object.keys(r.sizes).length)
  return sizeSummary(rows, isKit ? (comps.length ? comps : null) : null)
}

/** Voci del prezzo di una riga ordine (supplementi, omaggi) dal dettaglio salvato dal database. */
export function OrderItemPricing({ item }: { item: OrderItem }) {
  const p = item.pricing
  if (!p) return null
  const bits: string[] = []
  if (Number(p.sizeSurcharge) > 0) bits.push(`supplemento taglie ${formatPrice(Number(p.sizeSurcharge))} (${p.sizeSurchargeQty} pz)`)
  if (Number(p.smallOrderSurcharge) > 0) bits.push(`ordine sotto i pezzi minimi +${formatPrice(Number(p.smallOrderSurcharge))}`)
  if (Number(p.promoFree) > 0) bits.push(`promo squadra: ${p.promoFree} in omaggio −${formatPrice(Number(p.promoDiscount))}`)
  if (Number(p.discountPercent) > 0) bits.push(`sconto quantità −${Number(p.discountPercent)}%`)
  if (!bits.length) return null
  return <p className="text-xs text-ink-500">{bits.join(' · ')}</p>
}

/** Imponibile, spedizione, IVA e totale di un ordine. */
export function OrderTotals({ order, shippingNote }: { order: Pick<Order, 'subtotal' | 'shipping_cost' | 'vat_rate' | 'vat_amount' | 'total'>; shippingNote?: string }) {
  const rate = Number(order.vat_rate ?? 0)
  return (
    <dl className="space-y-1.5 text-sm">
      <div className="flex justify-between"><dt className="text-ink-500">Imponibile articoli</dt><dd>{formatPrice(order.subtotal)}</dd></div>
      <div className="flex justify-between"><dt className="text-ink-500">Spedizione</dt><dd>{order.shipping_cost == null ? (shippingNote ?? 'Da definire') : formatPrice(order.shipping_cost)}</dd></div>
      {rate > 0 && <div className="flex justify-between"><dt className="text-ink-500">IVA {rate}%</dt><dd>{formatPrice(order.vat_amount)}</dd></div>}
      <div className="flex justify-between border-t border-ink-200 pt-2 text-base font-semibold"><dt>Totale{rate > 0 ? ' IVA inclusa' : ''}</dt><dd>{formatPrice(order.total)}</dd></div>
    </dl>
  )
}

/** Totali di un carrello o checkout: imponibile, IVA e totale stimati (il database ricalcola all'ordine). */
export function CartTotals({ net, shipping, rate, shippingLabel }: { net: number; shipping: number | null; rate: number; shippingLabel?: string }) {
  const v = vatBreakdown(net + (shipping ?? 0), rate)
  return (
    <dl className="space-y-1.5 text-sm">
      <div className="flex justify-between"><dt className="text-ink-500">Imponibile articoli</dt><dd>{formatPrice(net)}</dd></div>
      <div className="flex justify-between"><dt className="text-ink-500">Spedizione</dt><dd>{shipping == null ? (shippingLabel ?? 'Da definire') : shipping === 0 ? 'Gratuita' : formatPrice(shipping)}</dd></div>
      <div className="flex justify-between"><dt className="text-ink-500">IVA {rate}%{shipping == null ? ' (sugli articoli)' : ''}</dt><dd>{formatPrice(v.vat)}</dd></div>
      <div className="flex justify-between border-t border-ink-200 pt-2 text-base font-semibold"><dt>Totale IVA inclusa</dt><dd>{formatPrice(v.gross)}</dd></div>
    </dl>
  )
}

/** Dettaglio completo di una riga ordine: personalizzazioni con file, roster. */
export function OrderItemDetails({ item, showFiles = false, actions }: { item: OrderItem; showFiles?: boolean; actions?: React.ReactNode }) {
  const customizations = item.order_item_customizations ?? []
  const roster = item.order_item_roster ?? []
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-4">
        <PreviewThumbs preview={item.configuration?.preview} />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{item.product_name}</p>
          {item.supply_mode === 'on_demand' && (
            <span className="mt-1 inline-flex rounded-full bg-gold-100 px-2.5 py-0.5 text-xs font-semibold text-gold-800">
              {showFiles ? 'Print-on-demand · da ordinare al fornitore' : 'Print-on-demand'}
            </span>
          )}
          <p className="text-sm text-ink-500">{item.quantity} × {formatPrice(item.unit_price)} = <span className="font-semibold text-ink-900">{formatPrice(item.line_total)}</span> <span className="text-xs">+ IVA</span></p>
          <OrderItemPricing item={item} />
          {item.configuration?.customDescription && <p className="mt-2 rounded-lg bg-ink-50 p-2 text-sm text-ink-700">{item.configuration.customDescription}</p>}
        </div>
      </div>
      {actions}
      {customizations.length > 0 && (
        <div>
          <p className="label-caps">Personalizzazioni</p>
          <ul className="mt-2 divide-y divide-ink-100 rounded-xl border border-ink-200">
            {customizations.map((c) => <CustomizationRow key={c.id} c={c} showFiles={showFiles} />)}
          </ul>
          {techniqueSummary(customizations).length > 0 && (
            <p className="mt-2 text-xs text-ink-500">
              {techniqueSummary(customizations).map(([k, g]) => `${k}: ${g.count} ${g.count === 1 ? 'area' : 'aree'}${g.priced ? ` (${formatPrice(g.price)} a capo)` : ''}`).join(' · ')}
            </p>
          )}
        </div>
      )}
      {orderItemSizeGroups(item).length > 0 && (
        <div>
          <p className="label-caps">Riepilogo taglie</p>
          <div className="mt-2"><SizeSummaryTable groups={orderItemSizeGroups(item)} /></div>
        </div>
      )}
      {roster.length > 0 && (
        <div>
          <p className="label-caps">Nomi, numeri e taglie</p>
          <div className="mt-2 overflow-x-auto rounded-xl border border-ink-200">
            <table className="w-full text-sm">
              <thead className="bg-ink-50 text-left text-2xs uppercase tracking-wider text-ink-500">
                <tr><th className="px-3 py-2">#</th><th className="px-3 py-2">Nome</th><th className="px-3 py-2">Numero</th><th className="px-3 py-2">Taglia</th><th className="px-3 py-2 text-right">Qtà</th></tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {roster.map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 text-ink-400">{r.position + 1}</td>
                    <td className="px-3 py-2 font-medium">{r.player_name ?? '—'}</td>
                    <td className="px-3 py-2">{r.player_number ?? '—'}</td>
                    <td className="px-3 py-2">{r.size ?? (Object.values(r.sizes ?? {}).join(' / ') || '—')}</td>
                    <td className="px-3 py-2 text-right">{r.quantity}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

function CustomizationRow({ c, showFiles }: { c: NonNullable<OrderItem['order_item_customizations']>[number]; showFiles: boolean }) {
  const [thumb, setThumb] = useState<string | null>(null)
  useEffect(() => {
    if (c.asset_path && c.asset_bucket) void signedUrl(c.asset_bucket, c.asset_path).then(setThumb)
  }, [c.asset_path, c.asset_bucket])
  const meta = c.asset_meta as {
    name?: string; width?: number; height?: number; effectiveDpi?: number | null; quality?: string; acknowledgedLowQuality?: boolean; isVector?: boolean
    text?: string; font?: string; color?: string; price?: number
  }
  const download = async () => {
    if (!c.asset_path) return
    const url = await downloadUrl(c.asset_bucket ?? UPLOADS_BUCKET, c.asset_path)
    if (url) window.open(url, '_blank', 'noopener')
  }
  return (
    <li className="flex items-center gap-3 p-3">
      {c.asset_path ? (
        <div className="checker flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-ink-200">
          {thumb && <img src={thumb} alt="" className="max-h-full max-w-full object-contain" />}
        </div>
      ) : meta.color && !meta.text ? (
        <span className="h-12 w-12 shrink-0 rounded-lg border border-ink-200" style={{ backgroundColor: meta.color }} aria-hidden />
      ) : null}
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium">{c.area_name} <span className="font-normal text-ink-500">· {placementText(c.side, c.asset_meta as Record<string, unknown>, c.area_type)}</span></p>
        {c.asset_path && (
          <p className="truncate text-xs text-ink-500">
            {meta.name}{meta.isVector ? ' · vettoriale' : meta.width ? ` · ${meta.width}×${meta.height} px` : ''}
            {meta.effectiveDpi ? ` · ≈${meta.effectiveDpi} dpi` : ''}
          </p>
        )}
        {meta.text && (
          <p className="flex items-center gap-1.5 text-xs text-ink-600">
            “{meta.text}”{meta.font ? ` · carattere ${fontLabel(meta.font)}` : ''}
            {meta.color && <><span className="h-3 w-3 rounded-full border border-ink-200" style={{ backgroundColor: meta.color }} aria-hidden /> {meta.color}</>}
          </p>
        )}
        {meta.color && !meta.text && <p className="text-xs text-ink-500">Colore {meta.color}</p>}
        {(meta.quality === 'warn' || meta.quality === 'poor') && (
          <p className="text-xs font-medium text-warning-700">Qualità {meta.quality === 'poor' ? 'insufficiente' : 'limitata'}{meta.acknowledgedLowQuality ? ' — accettata dal cliente' : ''}</p>
        )}
        {typeof (c.asset_meta as { note?: string }).note === 'string' && <p className="text-xs text-ink-500">{(c.asset_meta as { note?: string }).note}</p>}
      </div>
      {typeof meta.price === 'number' && <span className="shrink-0 text-sm text-ink-600">{formatPrice(meta.price)}</span>}
      {showFiles && c.asset_path && (
        <button type="button" onClick={download} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-ink-200 px-3 text-xs font-semibold hover:border-ink-900">
          <Download className="h-3.5 w-3.5" /> Originale
        </button>
      )}
    </li>
  )
}
