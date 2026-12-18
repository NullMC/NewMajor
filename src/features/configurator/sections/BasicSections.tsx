import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import type { AssetRef, TextFont } from '@/types/config'
import { errorMessage } from '@/lib/errors'
import { ACCEPTED_GRAPHIC_TYPES } from '@/lib/imageQuality'
import { fontSpec, TEXT_FONTS } from '@/lib/textFit'
import { Dropzone } from '@/components/ui/Dropzone'
import { QualityBadge, Thumb } from './GraphicsSection'
import { cn } from '@/lib/cn'
import { formatPrice } from '@/lib/format'
import { isKitOption } from '@/lib/kitModes'
import type { ProductOption } from '@/types/db'
import type { ConfiguratorApi } from '../useConfigurator'

const delta = (n: number | null | undefined) => (n && Number(n) !== 0 ? `${Number(n) > 0 ? '+' : ''}${formatPrice(n)}` : null)

export function GarmentSection({ api }: { api: ConfiguratorApi }) {
  const items = api.product.product_garment_types ?? []
  if (!items.length) return null
  return (
    <div role="radiogroup" aria-label="Tipologia capo" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {items.map((g) => {
        if (!g.garment_types) return null
        const active = api.config.garmentTypeId === g.garment_type_id
        const d = delta(g.price_delta ?? g.garment_types.price_delta)
        return (
          <button
            key={g.garment_type_id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => api.patch({ garmentTypeId: g.garment_type_id })}
            className={cn(
              'relative rounded-xl border px-3 py-3 text-left transition-colors',
              active ? 'border-ink-900 bg-ink-900 text-white' : 'border-ink-200 bg-white hover:border-ink-400',
            )}
          >
            <span className="block text-sm font-semibold">{g.garment_types.name}</span>
            {g.garment_types.brand && g.garment_types.brand !== g.garment_types.name && (
              <span className={cn('block text-xs', active ? 'text-white/70' : 'text-ink-500')}>{g.garment_types.brand}</span>
            )}
            {d && <span className={cn('mt-1 block text-xs font-medium', active ? 'text-gold-300' : 'text-ink-600')}>{d}</span>}
          </button>
        )
      })}
    </div>
  )
}

export function ColorSection({ api }: { api: ConfiguratorApi }) {
  const variants = api.product.product_variants.filter((v) => v.is_active)
  if (!variants.length) return null
  const current = variants.find((v) => v.id === api.config.variantId)
  return (
    <div>
      <div role="radiogroup" aria-label="Colore base" className="flex flex-wrap gap-2.5">
        {variants.map((v) => {
          const active = v.id === api.config.variantId
          return (
            <button
              key={v.id}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={`${v.name}${delta(v.price_delta) ? ` (${delta(v.price_delta)})` : ''}`}
              title={v.name}
              onClick={() => api.patch({ variantId: v.id })}
              className={cn(
                'relative h-11 w-11 overflow-hidden rounded-full border-2 transition-transform hover:scale-105',
                active ? 'border-ink-900 ring-2 ring-white ring-offset-2 ring-offset-ink-900' : 'border-ink-200',
              )}
              style={{ background: v.secondary_hex ? `linear-gradient(135deg, ${v.color_hex} 0 60%, ${v.secondary_hex} 60% 100%)` : v.color_hex }}
            >
              {active && <Check className="absolute inset-0 m-auto h-4 w-4 text-white mix-blend-difference" aria-hidden />}
            </button>
          )
        })}
      </div>
      {current && (
        <p className="mt-3 text-sm text-ink-600">
          <span className="font-medium text-ink-900">{current.name}</span>
          {delta(current.price_delta) && <span className="ml-2">{delta(current.price_delta)}</span>}
        </p>
      )}
    </div>
  )
}

export function OptionsSection({ api }: { api: ConfiguratorApi }) {
  const options = api.product.product_options.filter((o) => (o.product_option_values ?? []).length)
  if (!options.length) return null
  return (
    <div className="space-y-5">
      {options.map((o) => (
        <fieldset key={o.id}>
          <legend className="text-sm font-semibold text-ink-900">
            {o.name}{o.is_required && <span className="ml-0.5 text-danger-600" aria-hidden>*</span>}
          </legend>
          {o.help_text && <p className="mt-0.5 text-xs text-ink-500">{o.help_text}</p>}
          {isKitOption(o) ? <KitOptionCards api={api} option={o} /> : (
          <div className="mt-2 flex flex-wrap gap-2">
            {(o.product_option_values ?? []).map((v) => {
              const active = api.config.optionValueIds.includes(v.id)
              return (
                <button
                  key={v.id}
                  type="button"
                  role={o.is_multiple ? 'checkbox' : 'radio'}
                  aria-checked={active}
                  onClick={() => api.toggleOption(o.id, v.id, o.is_multiple)}
                  className={cn(
                    'inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-medium transition-colors',
                    active ? 'border-ink-900 bg-ink-900 text-white' : 'border-ink-200 bg-white hover:border-ink-400',
                  )}
                >
                  {v.color_hex && <span className="h-4 w-4 rounded-full border border-black/10" style={{ background: v.color_hex }} aria-hidden />}
                  {v.label}
                  {delta(v.price_delta) && <span className={cn('text-xs', active ? 'text-gold-300' : 'text-ink-500')}>{delta(v.price_delta)}</span>}
                </button>
              )
            })}
          </div>
          )}
        </fieldset>
      ))}
    </div>
  )
}

/** Opzioni dei kit (listino): ogni scelta con il prezzo finale e i capi compresi. */
function KitOptionCards({ api, option }: { api: ConfiguratorApi; option: ProductOption }) {
  const raw = api.rawProduct
  const base = Number(raw.base_price)
  return (
    <div className="mt-2 grid gap-2 sm:grid-cols-2">
      {(option.product_option_values ?? []).filter((v) => v.is_active).map((v) => {
        const active = api.config.optionValueIds.includes(v.id)
        const modes = v.kit_modes ?? {}
        const parts = raw.kit_items.filter((k) => modes[k.id] !== 'off').map((k) => (modes[k.id] === 'plain' ? `${k.label} (tinta unita, senza stampe)` : k.label))
        return (
          <button
            key={v.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => api.toggleOption(option.id, v.id, false)}
            className={cn(
              'flex min-h-[44px] flex-col items-start rounded-xl border px-3.5 py-2.5 text-left transition-colors',
              active ? 'border-ink-900 bg-ink-900 text-white' : 'border-ink-200 bg-white hover:border-ink-400',
            )}
          >
            <span className="text-sm font-semibold">{v.label}</span>
            <span className={cn('mt-0.5 text-xs', active ? 'text-ink-200' : 'text-ink-500')}>{parts.join(' + ')}</span>
            <span className={cn('mt-1 font-mono text-sm font-semibold', active ? 'text-gold-300' : 'text-ink-900')}>
              {formatPrice(base + Number(v.price_delta))} <span className="font-sans text-xs font-normal opacity-80">+ IVA</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}

const TEXT_COLORS = ['#FFFFFF', '#0E0E10', '#C2A063', '#B42318', '#1D4ED8', '#15803D', '#F59E0B']

export function TextStyleSection({ api }: { api: ConfiguratorApi }) {
  const style = api.config.textStyle!
  const active = api.product.customization_areas.filter(
    (a) => a.is_active && (a.area_type === 'text' || a.area_type === 'number') && api.config.areas[a.id]?.enabled,
  )
  if (!active.length) return null
  const hasName = active.some((a) => a.area_type === 'text')
  const hasNumber = active.some((a) => a.area_type === 'number')
  const row = api.config.roster[Math.min(api.previewRow, Math.max(0, api.config.roster.length - 1))]
  return (
    <div className="space-y-4 rounded-2xl border border-ink-200 bg-white p-4">
      <p className="text-sm font-semibold">Stile di nomi e numeri</p>
      <div>
        <p className="text-xs font-medium text-ink-600">Colore</p>
        <div className="mt-2 flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Colore testo">
          {TEXT_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={style.color === c}
              aria-label={c}
              onClick={() => api.setTextStyle({ color: c })}
              className={cn('h-9 w-9 rounded-full border-2', style.color === c ? 'border-ink-900 ring-2 ring-white ring-offset-2 ring-offset-ink-900' : 'border-ink-200')}
              style={{ background: c }}
            />
          ))}
          <label className="inline-flex h-9 items-center gap-2 rounded-xl border border-ink-200 px-2 text-xs font-medium">
            Altro
            <input type="color" value={style.color} onChange={(e) => api.setTextStyle({ color: e.target.value.toUpperCase() })} className="h-6 w-8 cursor-pointer border-0 bg-transparent p-0" />
          </label>
        </div>
      </div>
      <div className="flex flex-wrap gap-4">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-5 w-5 accent-ink-900"
            checked={!!style.outline}
            onChange={(e) => api.setTextStyle({ outline: e.target.checked ? (style.color === '#0E0E10' ? '#FFFFFF' : '#0E0E10') : null })}
          />
          Contorno
        </label>
        {style.outline && (
          <label className="flex items-center gap-2 text-sm">
            Colore contorno
            <input type="color" value={style.outline} onChange={(e) => api.setTextStyle({ outline: e.target.value.toUpperCase() })} className="h-6 w-8 cursor-pointer border-0 bg-transparent p-0" />
          </label>
        )}
      </div>
      {hasName && (
        <FontPicker label="Carattere dei nomi" kind="name" sample={(row?.name || 'ROSSI').toUpperCase().slice(0, 10)} value={style.font} api={api} onChange={(f) => api.setTextStyle({ font: f })} />
      )}
      {hasNumber && (
        <FontPicker label="Carattere dei numeri" kind="number" sample={row?.number || '10'} value={style.numberFont ?? style.font} api={api} onChange={(f) => api.setTextStyle({ numberFont: f })} />
      )}
      {hasNumber && <NumberLogo api={api} />}
      <p className="text-xs text-ink-500">Altezza e larghezza di nomi e numeri si scelgono per ogni area, dove le attivi.</p>
    </div>
  )
}

function FontPicker({ label, kind, sample, value, api, onChange }: {
  label: string; kind: 'name' | 'number'; sample: string; value: TextFont; api: ConfiguratorApi; onChange: (f: TextFont) => void
}) {
  const style = api.config.textStyle!
  return (
    <div>
      <p className="text-xs font-medium text-ink-600">{label}</p>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label={label}>
        {TEXT_FONTS.map((f) => {
          const css = fontSpec(f.id, kind).css
          const on = value === f.id
          return (
            <button
              key={f.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(f.id)}
              className={cn('rounded-xl border p-1.5 text-left transition-colors', on ? 'border-ink-900 ring-1 ring-ink-900' : 'border-ink-200 hover:border-ink-400')}
            >
              <span
                className="flex h-12 items-center justify-center overflow-hidden whitespace-nowrap rounded-lg px-1 leading-none"
                style={{ ...css, fontSize: Math.min(24, 120 / Math.max(4, sample.length)), background: api.baseColor, color: style.color, WebkitTextStroke: style.outline ? `1px ${style.outline}` : undefined }}
              >
                {sample}
              </span>
              <span className="mt-1 block text-center text-xs font-semibold">{f.label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** Logo dentro i numeri (gratuito): numero pulito oppure lo stesso logo in basso in ogni cifra, su tutti i capi. */
function NumberLogo({ api }: { api: ConfiguratorApi }) {
  const logo = api.config.numberLogo ?? null
  const [on, setOn] = useState(!!logo)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  useEffect(() => { if (logo) setOn(true) }, [logo])
  const isKit = api.product.product_type === 'kit' && api.product.kit_items.length > 0
  const pick = (v: boolean) => {
    setOn(v)
    setError(null)
    if (!v) api.setNumberLogo(null)
    else if (!logo && api.logoChoices.length === 1) api.setNumberLogo(api.logoChoices[0])
  }
  const upload = async (f: File) => {
    setError(null)
    setNotice(null)
    try {
      const r = await api.uploadNumberLogo(f)
      if (r.blocking) setError(r.messages.find((m) => m.level === 'error')?.text ?? 'File non valido.')
      else setNotice(r.messages.find((m) => m.level === 'warn')?.text ?? null)
    } catch (e) {
      setError(errorMessage(e))
    }
  }
  const keyOf = (a: AssetRef) => a.path ?? a.localKey
  return (
    <fieldset className="space-y-3 border-t border-ink-200 pt-4">
      <legend className="sr-only">Logo nei numeri</legend>
      <div>
        <p className="text-sm font-semibold">Logo nei numeri <span className="ml-1 rounded-full bg-success-50 px-2 py-0.5 text-xs font-semibold text-success-700">Gratis</span></p>
        <p className="mt-0.5 text-xs text-ink-500">
          Il logo della squadra ripetuto in basso dentro ogni cifra, su tutti i numeri{isKit ? ' del kit (maglia e pantaloncino)' : ''}.
        </p>
      </div>
      <div className="flex rounded-xl bg-ink-100 p-0.5 text-sm font-semibold" role="radiogroup" aria-label="Logo nei numeri">
        {([[false, 'Numero pulito'], [true, 'Con il logo']] as const).map(([v, l]) => (
          <button key={l} type="button" role="radio" aria-checked={on === v} onClick={() => pick(v)}
            className={cn('h-9 flex-1 rounded-lg px-3', on === v ? 'bg-ink-900 text-white' : 'text-ink-600')}>
            {l}
          </button>
        ))}
      </div>
      {on && (
        <div className="space-y-3">
          {api.logoChoices.length > 0 && (
            <div>
              <p className="text-xs font-medium text-ink-600">Usa un logo già caricato</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {api.logoChoices.map((a) => (
                  <button key={keyOf(a)} type="button" onClick={() => api.setNumberLogo(a)} aria-pressed={!!logo && keyOf(logo) === keyOf(a)} aria-label={`Usa ${a.name}`}
                    className={cn('rounded-2xl p-0.5', logo && keyOf(logo) === keyOf(a) ? 'ring-2 ring-ink-900' : 'ring-1 ring-transparent hover:ring-ink-300')}>
                    <Thumb asset={a} />
                  </button>
                ))}
              </div>
            </div>
          )}
          {logo && !api.logoChoices.some((a) => keyOf(a) === keyOf(logo)) && (
            <div className="flex items-center gap-3">
              <Thumb asset={logo} />
              <p className="min-w-0 flex-1 truncate text-sm font-medium">{logo.name}</p>
              <QualityBadge q={logo.quality} />
            </div>
          )}
          <Dropzone
            compact accept={ACCEPTED_GRAPHIC_TYPES.join(',')} disabled={api.numberLogoUploading}
            onFiles={(fs) => { if (fs[0]) void upload(fs[0]) }}
            label={api.numberLogoUploading ? 'Caricamento…' : logo ? 'Carica un altro logo' : 'Carica il logo'}
            hint={`Nel numero più grande è largo circa ${String(Math.round(api.numberLogoCm * 10) / 10).replace('.', ',')} cm. Meglio SVG o PNG con sfondo trasparente.`}
          />
          {!logo && <p className="text-xs font-medium text-warning-700">Scegli o carica il logo: finché manca, i numeri restano puliti.</p>}
          {notice && <p className="text-xs text-warning-700">{notice}</p>}
          {error && <p role="alert" className="text-sm font-medium text-danger-600">{error}</p>}
        </div>
      )}
    </fieldset>
  )
}
