import { MessageCircle } from 'lucide-react'
import type { ProductDetail } from '@/types/db'
import { formatPrice } from '@/lib/format'
import { compareSizes } from '@/lib/sizeSummary'
import { isKitOption } from '@/lib/kitModes'
import { whatsappLink } from '@/lib/whatsapp'
import { useSettings } from '@/features/settings/SettingsProvider'

/** Listino della scheda prodotto: composizioni con prezzo, taglie e supplementi, riordini, promo, condizioni. */
export function PriceListBox({ product }: { product: ProductDetail }) {
  const { settings } = useSettings()
  const base = Number(product.base_price)
  const kitOption = product.product_options.find((o) => o.is_required && isKitOption(o))
  const surcharges = Object.entries(product.size_surcharges ?? {}).filter(([, v]) => Number(v) > 0)
  const allSizes = [...new Set(product.product_type === 'kit' ? product.kit_items.flatMap((k) => k.sizes) : product.sizes)].sort(compareSizes)
  const included = allSizes.filter((s) => !surcharges.some(([k]) => k === s))
  const smallQty = product.small_order_qty ?? null
  const smallFee = Number(product.small_order_surcharge ?? 0)
  const every = product.promo_free_every ?? null
  const unit = product.product_type === 'kit' ? 'pezzo' : 'capo'
  const wa = whatsappLink(settings.company.whatsapp, `Informazioni su ${product.name}`)

  if (!kitOption && !surcharges.length && !(smallQty && smallFee) && !every && !product.supply_terms) return null

  const sameSurcharge = surcharges.length > 0 && surcharges.every(([, v]) => Number(v) === Number(surcharges[0][1]))

  return (
    <section className="mt-8 rounded-3xl border border-ink-200 bg-white p-5 sm:p-6" aria-labelledby="listino-title">
      <h2 id="listino-title" className="font-display text-xl font-black uppercase" style={{ fontStretch: '112%' }}>Listino</h2>
      <p className="mt-1 text-xs text-ink-500">Prezzi IVA esclusa: l’IVA si aggiunge nel totale dell’ordine.</p>

      {kitOption && (
        <ul className="mt-4 divide-y divide-ink-100 rounded-2xl border border-ink-200">
          {(kitOption.product_option_values ?? []).filter((v) => v.is_active).map((v) => {
            const modes = v.kit_modes ?? {}
            const parts = product.kit_items.filter((k) => modes[k.id] !== 'off').map((k) => (modes[k.id] === 'plain' ? `${k.label} (tinta unita)` : k.label))
            return (
              <li key={v.id} className="flex items-center justify-between gap-4 px-4 py-3">
                <div className="min-w-0">
                  <p className="font-semibold">{v.label}</p>
                  <p className="text-xs text-ink-500">{parts.join(' + ')}</p>
                </div>
                <p className="shrink-0 font-mono text-lg font-semibold">{formatPrice(base + Number(v.price_delta))} <span className="font-sans text-xs font-normal text-ink-500">+ IVA</span></p>
              </li>
            )
          })}
        </ul>
      )}

      <dl className="mt-4 space-y-3 text-sm">
        {(included.length > 0 || surcharges.length > 0) && (
          <div>
            <dt className="font-semibold">Taglie</dt>
            <dd className="text-ink-600">
              {included.length > 0 && <>Dalla {included[0]} alla {included[included.length - 1]} incluse nel prezzo.</>}
              {surcharges.length > 0 && (
                <> {sameSurcharge
                  ? `${surcharges.map(([k]) => k).join(', ')}: + ${formatPrice(Number(surcharges[0][1]))} + IVA a ${unit}`
                  : surcharges.map(([k, v]) => `${k} + ${formatPrice(Number(v))}`).join(', ') + ` + IVA a ${unit}`}
                {kitOption ? ' (su tutte le opzioni).' : '.'}</>
              )}
            </dd>
          </div>
        )}
        {smallQty && smallFee > 0 && (
          <div>
            <dt className="font-semibold">Integrazioni e riordini</dt>
            <dd className="text-ink-600">Da {smallQty} pezzi: stesso prezzo di listino. Sotto i {smallQty} pezzi (da 1 a {smallQty - 1}): + {formatPrice(smallFee)} + IVA a {unit}.</dd>
          </div>
        )}
        {product.supply_terms && (
          <div>
            <dt className="font-semibold">Condizioni di fornitura</dt>
            <dd className="whitespace-pre-line text-ink-600">{product.supply_terms}</dd>
          </div>
        )}
      </dl>

      {every && (
        <p className="mt-4 rounded-2xl bg-gold-100/70 px-4 py-3 text-sm font-semibold text-gold-900">
          Promo squadra: ogni {every} completi acquistati, 1 completo è in omaggio!
        </p>
      )}

      {wa && (
        <a href={wa} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex items-center gap-2 text-sm font-semibold underline underline-offset-4">
          <MessageCircle className="h-4 w-4" aria-hidden /> Domande sul listino? Scrivici su WhatsApp ({settings.company.whatsapp})
        </a>
      )}
    </section>
  )
}
