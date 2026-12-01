// Modelli all-over pronti: galleria dei motivi e pannello per colori, misura e variante.

import { memo, useMemo } from 'react'
import { Shuffle } from 'lucide-react'
import type { PatternId, PatternSpec } from '@/types/config'
import { cn } from '@/lib/cn'
import { PATTERNS, patternInfo, patternSvg, THUMB_REGION } from '@/lib/patterns/templates'

/** Tavolozze rapide ispirate ai kit più richiesti (fondo, motivo, dettagli). */
export const QUICK_PALETTES: { name: string; colors: [string, string, string] }[] = [
  { name: 'Nero e oro', colors: ['#141416', '#3B3B42', '#C9A24E'] },
  { name: 'Bianco e oro', colors: ['#F7F7F5', '#D9D9DC', '#C9A24E'] },
  { name: 'Nero e grigio', colors: ['#111114', '#6E6E76', '#D7D7DB'] },
  { name: 'Oro e nero', colors: ['#D9B24C', '#17171A', '#FFFFFF'] },
  { name: 'Verde e bianco', colors: ['#2EA84F', '#FFFFFF', '#14361F'] },
  { name: 'Blu e celeste', colors: ['#14254F', '#3B82C4', '#FFFFFF'] },
  { name: 'Rosso e nero', colors: ['#C21F2C', '#16161A', '#FFFFFF'] },
  { name: 'Viola e lilla', colors: ['#2B2236', '#B79AE0', '#E4447A'] },
]

const urlCache = new Map<string, string>()
function thumbUrl(spec: PatternSpec) {
  const key = `${spec.id}|${spec.colors.join(',')}|${spec.scale}|${spec.seed}`
  let url = urlCache.get(key)
  if (!url) {
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(patternSvg(spec, THUMB_REGION))}`
    if (urlCache.size > 120) urlCache.clear()
    urlCache.set(key, url)
  }
  return url
}

export const PatternThumb = memo(function PatternThumb({ spec, className }: { spec: PatternSpec; className?: string }) {
  const url = useMemo(() => thumbUrl(spec), [spec])
  return <img src={url} alt="" draggable={false} className={cn('block h-full w-full object-cover', className)} />
})

/** Griglia dei motivi con i colori indicati; `current` evidenzia quello in uso. */
export function PatternGrid({ colors, current, onPick }: { colors: [string, string, string]; current?: PatternId | null; onPick: (id: PatternId) => void }) {
  return (
    <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
      {PATTERNS.map((p) => (
        <li key={p.id}>
          <button
            type="button"
            onClick={() => onPick(p.id)}
            aria-pressed={current === p.id}
            className={cn(
              'group w-full rounded-xl border bg-white p-1.5 text-left transition-colors',
              current === p.id ? 'border-ink-900 ring-1 ring-ink-900' : 'border-ink-200 hover:border-ink-500',
            )}
          >
            <span className="block aspect-[4/5] overflow-hidden rounded-lg">
              <PatternThumb spec={{ id: p.id, colors, scale: 1, seed: 1 }} />
            </span>
            <span className="mt-1.5 block truncate px-0.5 text-xs font-semibold text-ink-900">{p.name}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

function ColorInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-ink-600">
      {label}
      <span className="flex items-center gap-2">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} className="h-9 w-12 shrink-0 cursor-pointer rounded-lg border border-ink-200 bg-white p-1" />
        <span className="font-mono text-[11px] text-ink-500">{value}</span>
      </span>
    </label>
  )
}

/** Colori, misura e variante del modello scelto. */
export function PatternControls({ spec, onChange, palette }: { spec: PatternSpec; onChange: (s: PatternSpec) => void; palette: [string, string, string] }) {
  const info = patternInfo(spec.id)
  const setColor = (i: 0 | 1 | 2, v: string) => {
    const colors = [...spec.colors] as PatternSpec['colors']
    colors[i] = v
    onChange({ ...spec, colors })
  }
  const palettes = [{ name: 'Colori del capo', colors: palette }, ...QUICK_PALETTES]
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <ColorInput label="Fondo" value={spec.colors[0]} onChange={(v) => setColor(0, v)} />
        <ColorInput label="Motivo" value={spec.colors[1]} onChange={(v) => setColor(1, v)} />
        {info.usesDetail && <ColorInput label="Dettagli" value={spec.colors[2]} onChange={(v) => setColor(2, v)} />}
      </div>
      <div>
        <p className="text-xs font-medium text-ink-600">Tavolozze</p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {palettes.map((p) => (
            <button
              key={p.name}
              type="button"
              title={p.name}
              aria-label={`Tavolozza ${p.name}`}
              onClick={() => onChange({ ...spec, colors: [...p.colors] as PatternSpec['colors'] })}
              className="flex h-8 overflow-hidden rounded-full border border-ink-200 hover:border-ink-500"
            >
              {p.colors.map((c, i) => <span key={i} className="h-full w-4" style={{ background: c }} />)}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <label className="flex min-w-[12rem] flex-1 flex-col gap-1 text-xs font-medium text-ink-600">
          Dimensione del motivo: {Math.round(spec.scale * 100)}%
          <input type="range" min={0.5} max={2} step={0.1} value={spec.scale} onChange={(e) => onChange({ ...spec, scale: Number(e.target.value) })} className="accent-ink-900" />
        </label>
        {info.random && (
          <button type="button" onClick={() => onChange({ ...spec, seed: (spec.seed % 9999) + 1 })} className="inline-flex h-9 items-center gap-2 rounded-xl border border-ink-200 px-3 text-sm font-semibold hover:border-ink-400">
            <Shuffle className="h-4 w-4" aria-hidden /> Nuova variante
          </button>
        )}
      </div>
    </div>
  )
}
