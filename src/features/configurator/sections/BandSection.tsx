// Fasce e righe su maniche e pantaloncini.
// - Righe (consigliato): longitudinali dal colletto lungo spalla e manica (capi superiori) o lungo
//   il fianco della gamba (pantaloni), e/o parallele all'orlo sul fondo della manica o della gamba
//   (polsini, tricolore, filetti). Numero, larghezza, distanza e colori a scelta. Sui capi senza
//   maniche (canotta) solo le righe lungo la spalla.
// - Fascia classica: una banda longitudinale larga quanto stabilito dall'admin, in colore o grafica.

import { useId, useMemo, useState } from 'react'
import { Minus, Plus, Replace } from 'lucide-react'
import type { HemStripes, LongStripes, StripesConfig } from '@/types/config'
import { cn } from '@/lib/cn'
import { formatPrice } from '@/lib/format'
import { errorMessage } from '@/lib/errors'
import { ACCEPTED_GRAPHIC_TYPES } from '@/lib/imageQuality'
import { longIntervals } from '@/lib/patterns/bands'
import { Dropzone } from '@/components/ui/Dropzone'
import { Switch } from '@/components/ui/Form'
import { isDark } from '../garment/panel'
import type { ConfiguratorApi } from '../useConfigurator'
import { Thumb } from './GraphicsSection'

type Preset = { name: string; build: (accent: string) => StripesConfig }

const ITALIA = ['#009246', '#FFFFFF', '#CE2B37']

/** Combinazioni frequenti nei kit (righe sulle maniche, polsini, fianchi dei pantaloncini). */
const PRESETS: Preset[] = [
  { name: 'Tre righe sottili', build: (a) => ({ long: { color: a, count: 3, lineMm: 7, gapMm: 7 } }) },
  { name: 'Due righe', build: (a) => ({ long: { color: a, count: 2, lineMm: 12, gapMm: 10 } }) },
  { name: 'Riga larga', build: (a) => ({ long: { color: a, count: 1, lineMm: 30, gapMm: 0 } }) },
  { name: 'Fascia sul fondo', build: (a) => ({ hem: { colors: [a], lineMm: 30, gapMm: 0, offsetMm: 0 } }) },
  { name: 'Doppio filetto sul fondo', build: (a) => ({ hem: { colors: [a, a], lineMm: 6, gapMm: 6, offsetMm: 18 } }) },
  { name: 'Tricolore sul fondo', build: () => ({ hem: { colors: [...ITALIA], lineMm: 10, gapMm: 0, offsetMm: 12 } }) },
  { name: 'Righe e fondo', build: (a) => ({ long: { color: a, count: 3, lineMm: 6, gapMm: 6 }, hem: { colors: [a], lineMm: 25, gapMm: 0, offsetMm: 0 } }) },
]

const cmText = (mm: number) => String(Math.round(mm) / 10).replace('.', ',')

/** Miniatura: un tratto di manica o gamba (20 × 24 cm) con le righe. */
function StripesThumb({ st, base, bottom }: { st: StripesConfig; base: string; bottom: boolean }) {
  const W = 200, H = 240
  const rects: { x: number; y: number; w: number; h: number; c: string }[] = []
  if (st.long?.color) for (const [a, b] of longIntervals(st.long)) rects.push({ x: W / 2 + a, y: 0, w: b - a, h: H, c: st.long.color })
  if (st.hem) st.hem.colors.forEach((c, i) => {
    const y0 = H - (st.hem!.offsetMm + i * (st.hem!.lineMm + st.hem!.gapMm)) - st.hem!.lineMm
    rects.push({ x: 0, y: y0, w: W, h: st.hem!.lineMm, c })
  })
  const id = useId().replace(/:/g, '')
  const d = bottom ? 'M30 0H170L185 240H15Z' : 'M40 0H160L178 240H22Z'
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-full w-full" aria-hidden>
      <path d={d} fill={base} stroke="rgba(0,0,0,.15)" strokeWidth="3" />
      <clipPath id={`clip-${id}`}><path d={d} /></clipPath>
      <g clipPath={`url(#clip-${id})`}>{rects.map((r, i) => <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} fill={r.c} />)}</g>
    </svg>
  )
}

function NumberCm({ label, mm, min, max, onChange }: { label: string; mm: number; min: number; max: number; onChange: (mm: number) => void }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-ink-600">
      {label}
      <span className="flex items-center gap-1.5">
        <input
          type="number" inputMode="decimal" step={0.1} min={min / 10} max={max / 10} value={Math.round(mm) / 10}
          onChange={(e) => { const v = Number(e.target.value.replace(',', '.')); if (Number.isFinite(v)) onChange(Math.max(min, Math.min(max, Math.round(v * 10)))) }}
          className="h-9 w-20 rounded-lg border border-ink-200 bg-white px-2 text-sm text-ink-900 focus:border-ink-500 focus:outline-none"
        />
        <span className="text-ink-500">cm</span>
      </span>
    </label>
  )
}

function Swatch({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} className="h-9 w-12 cursor-pointer rounded-lg border border-ink-200 bg-white p-1" />
}

function StripesEditor({ api, st, accent }: { api: ConfiguratorApi; st: StripesConfig; accent: string }) {
  const bottom = api.isBottomShape
  const sleeveless = api.isSleevelessShape
  const set = (next: StripesConfig) => api.setBandStripes(next)
  const long: LongStripes | null = st.long ?? null
  const hem: HemStripes | null = st.hem ?? null
  const setLong = (p: Partial<LongStripes>) => set({ ...st, long: { ...(long ?? { color: accent, count: 3, lineMm: 7, gapMm: 7 }), ...p } })
  const setHem = (p: Partial<HemStripes>) => set({ ...st, hem: { ...(hem ?? { colors: [accent], lineMm: 25, gapMm: 0, offsetMm: 0 }), ...p } })

  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-ink-200 bg-white p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-ink-900">{bottom ? 'Lungo il fianco' : sleeveless ? 'Lungo la spalla' : 'Lungo spalla e manica'}</p>
            <p className="text-xs text-ink-500">{bottom ? 'Dalla vita all’orlo, sul lato esterno della gamba.' : sleeveless ? 'Dal colletto al giromanica, sulla cucitura della spalla.' : 'Dal colletto, sulla cucitura della spalla e lungo la manica.'}</p>
          </div>
          <Switch checked={!!long} onChange={(on: boolean) => set({ ...st, long: on ? { color: accent, count: 3, lineMm: 7, gapMm: 7 } : null })} label="Righe longitudinali" />
        </div>
        {long && (
          <div className="mt-4 flex flex-wrap items-end gap-4">
            <label className="flex flex-col gap-1 text-xs font-medium text-ink-600">Colore<Swatch label="Colore delle righe longitudinali" value={long.color} onChange={(color) => setLong({ color })} /></label>
            <div className="flex flex-col gap-1 text-xs font-medium text-ink-600">
              Righe
              <div className="inline-flex h-9 items-center rounded-lg border border-ink-200">
                <button type="button" aria-label="Una riga in meno" disabled={long.count <= 1} onClick={() => setLong({ count: long.count - 1 })} className="grid h-full w-8 place-items-center disabled:opacity-40"><Minus className="h-3.5 w-3.5" /></button>
                <span className="w-6 text-center text-sm font-semibold text-ink-900">{long.count}</span>
                <button type="button" aria-label="Una riga in più" disabled={long.count >= 5} onClick={() => setLong({ count: long.count + 1 })} className="grid h-full w-8 place-items-center disabled:opacity-40"><Plus className="h-3.5 w-3.5" /></button>
              </div>
            </div>
            <NumberCm label="Larghezza riga" mm={long.lineMm} min={3} max={80} onChange={(lineMm) => setLong({ lineMm })} />
            {long.count > 1 && <NumberCm label="Distanza" mm={long.gapMm} min={0} max={50} onChange={(gapMm) => setLong({ gapMm })} />}
          </div>
        )}
      </div>

      {!sleeveless && (
        <div className="rounded-2xl border border-ink-200 bg-white p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-ink-900">{bottom ? 'Sul fondo della gamba' : 'Sul fondo della manica'}</p>
              <p className="text-xs text-ink-500">Parallele all’orlo: fascia, filetti o tricolore.</p>
            </div>
            <Switch checked={!!hem} onChange={(on: boolean) => set({ ...st, hem: on ? { colors: [accent], lineMm: 25, gapMm: 0, offsetMm: 0 } : null })} label="Righe sul fondo" />
          </div>
          {hem && (
            <div className="mt-4 space-y-4">
              <div className="flex flex-col gap-1 text-xs font-medium text-ink-600">
                Colori, dall’orlo verso l’alto
                <div className="flex flex-wrap items-center gap-2">
                  {hem.colors.map((c, i) => (
                    <span key={i} className="inline-flex items-center gap-1">
                      <Swatch label={`Colore riga ${i + 1}`} value={c} onChange={(v) => setHem({ colors: hem.colors.map((x, j) => (j === i ? v : x)) })} />
                      {hem.colors.length > 1 && (
                        <button type="button" aria-label={`Togli la riga ${i + 1}`} onClick={() => setHem({ colors: hem.colors.filter((_, j) => j !== i) })} className="grid h-7 w-7 place-items-center rounded-full text-ink-500 hover:bg-ink-100 hover:text-ink-900"><Minus className="h-3.5 w-3.5" /></button>
                      )}
                    </span>
                  ))}
                  {hem.colors.length < 4 && (
                    <button type="button" onClick={() => setHem({ colors: [...hem.colors, hem.colors[hem.colors.length - 1] ?? accent] })} className="inline-flex h-9 items-center gap-1 rounded-lg border border-dashed border-ink-300 px-3 text-sm font-semibold text-ink-700 hover:border-ink-500">
                      <Plus className="h-3.5 w-3.5" /> Riga
                    </button>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-end gap-4">
                <NumberCm label="Larghezza riga" mm={hem.lineMm} min={3} max={80} onChange={(lineMm) => setHem({ lineMm })} />
                {hem.colors.length > 1 && <NumberCm label="Distanza" mm={hem.gapMm} min={0} max={50} onChange={(gapMm) => setHem({ gapMm })} />}
                <NumberCm label="Dall’orlo" mm={hem.offsetMm} min={0} max={150} onChange={(offsetMm) => setHem({ offsetMm })} />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function BandSection({ api }: { api: ConfiguratorApi }) {
  const [error, setError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const b = api.band
  const mode = b?.stripes ? 'stripes' : b?.mode ?? 'none'
  const source = api.product.product_type === 'kit' ? api.kitItem : api.product
  const price = Number(source?.band_price ?? 0)
  const bottom = api.isBottomShape
  const sleeveless = api.isSleevelessShape
  // senza maniche le righe sul fondo della manica non hanno dove stare
  const presets = sleeveless ? PRESETS.filter((p) => !p.build('#000000').hem) : PRESETS
  const accent = useMemo(() => (api.secondaryColor && api.secondaryColor.toUpperCase() !== api.baseColor.toUpperCase()
    ? api.secondaryColor : isDark(api.baseColor) ? '#FFFFFF' : '#141416').toUpperCase(), [api.secondaryColor, api.baseColor])

  const upload = async (f: File) => {
    setError(null)
    setUploading(true)
    try {
      const r = await api.uploadBand(f)
      if (r.blocking) setError(r.messages.find((m) => m.level === 'error')?.text ?? 'File non valido.')
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setUploading(false)
    }
  }

  const opt = (on: boolean) => cn('h-10 rounded-full px-4 text-sm font-semibold transition-colors', on ? 'bg-ink-900 text-white' : 'bg-white text-ink-700 ring-1 ring-ink-200 hover:ring-ink-400')

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-600">
        {bottom ? 'Righe lungo il fianco o sul fondo della gamba, oppure una fascia unica.'
          : sleeveless ? 'Righe lungo le spalle, oppure una fascia unica.'
          : 'Righe sulle spalle e sulle maniche o sul fondo della manica, oppure una fascia unica.'}
        {price > 0 && <> Costo: <strong>+{formatPrice(price)}</strong> a capo.</>}
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Fascia">
        <button type="button" className={opt(mode === 'none')} aria-pressed={mode === 'none'} onClick={() => api.setBand(null)}>Nessuna</button>
        <button type="button" className={opt(mode === 'stripes')} aria-pressed={mode === 'stripes'} onClick={() => { if (mode !== 'stripes') api.setBandStripes(PRESETS[bottom || sleeveless ? 0 : 6].build(accent)) }}>Righe</button>
        <button type="button" className={opt(mode === 'color')} aria-pressed={mode === 'color'} onClick={() => api.setBand({ mode: 'color', color: b?.color ?? accent })}>Fascia in colore</button>
        <button type="button" className={opt(mode === 'graphic')} aria-pressed={mode === 'graphic'} onClick={() => { if (mode !== 'graphic') api.setBand({ mode: 'graphic', asset: null }) }}>Fascia con grafica</button>
      </div>

      {mode === 'stripes' && b?.stripes && (
        <>
          <ul className="grid grid-cols-4 gap-2 sm:grid-cols-7" aria-label="Combinazioni pronte">
            {presets.map((p) => {
              const st = p.build(accent)
              return (
                <li key={p.name}>
                  <button type="button" onClick={() => api.setBandStripes(st)} title={p.name} className="w-full rounded-xl border border-ink-200 bg-white p-1.5 text-left hover:border-ink-500">
                    <span className="block aspect-[5/6]"><StripesThumb st={st} base={api.baseColor} bottom={bottom} /></span>
                    <span className="mt-1 block text-[11px] font-medium leading-tight text-ink-700">{p.name}</span>
                  </button>
                </li>
              )
            })}
          </ul>
          <StripesEditor api={api} st={b.stripes} accent={accent} />
        </>
      )}

      {mode === 'color' && (
        <>
          <p className="text-xs text-ink-500">
            {bottom
              ? <>Fascia larga {cmText(api.bandHeightCm * 10)} cm lungo il lato esterno di ogni gamba, dalla vita all’orlo.</>
              : sleeveless
                ? <>Fascia larga {cmText(api.bandHeightCm * 10)} cm dal colletto lungo la spalla fino al giromanica.</>
                : <>Fascia larga {cmText(api.bandHeightCm * 10)} cm dal colletto lungo la spalla e la manica fino al polsino.</>}
          </p>
          <label className="flex items-center gap-3 text-sm font-medium text-ink-700">
            Colore della fascia
            <input type="color" value={b?.color ?? '#111111'} onChange={(e) => api.setBand({ mode: 'color', color: e.target.value.toUpperCase() })} className="h-10 w-16 cursor-pointer rounded-lg border border-ink-200 bg-white p-1" />
          </label>
        </>
      )}
      {mode === 'graphic' && (b?.asset ? (
        <div className="flex items-center gap-3">
          <Thumb asset={b.asset} />
          <p className="min-w-0 flex-1 truncate text-sm font-medium">{b.asset.name}</p>
          <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-ink-200 px-3 text-sm font-semibold hover:border-ink-400">
            <Replace className="h-4 w-4" /> Sostituisci
            <input type="file" accept={ACCEPTED_GRAPHIC_TYPES.join(',')} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = '' }} />
          </label>
        </div>
      ) : (
        <Dropzone compact accept={ACCEPTED_GRAPHIC_TYPES.join(',')} disabled={uploading} onFiles={(fs) => { if (fs[0]) void upload(fs[0]) }}
          label={uploading ? 'Caricamento…' : 'Carica la grafica della fascia'} hint={`Fascia larga ${cmText(api.bandHeightCm * 10)} cm: la grafica la riempie per tutta la lunghezza`} />
      ))}
      {error && <p role="alert" className="text-sm font-medium text-danger-600">{error}</p>}
    </div>
  )
}
