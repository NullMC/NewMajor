import { useEffect, useState } from 'react'
import type { KitItemMode, ProductDetail, ProductOptionValue } from '@/types/db'
import { supabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader } from '@/components/ui/Display'
import { Field, Input, Select, Textarea } from '@/components/ui/Form'
import { useUi } from '@/components/ui/Toast'

const parseSurcharges = (text: string): Record<string, number> | null => {
  const out: Record<string, number> = {}
  for (const part of text.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean)) {
    const m = /^([^=:]+)[=:]\s*([\d.,]+)$/.exec(part)
    if (!m) return null
    const v = Number(m[2].replace(',', '.'))
    if (!Number.isFinite(v) || v < 0 || v > 1000) return null
    out[m[1].trim().toUpperCase()] = v
  }
  return out
}
const formatSurcharges = (s: Record<string, number> | undefined) => Object.entries(s ?? {}).map(([k, v]) => `${k}=${v}`).join(', ')

/** Regole del listino: supplementi per taglia, ordini piccoli (integrazioni e riordini), promo, condizioni. */
export function PriceRulesCard({ product, onChanged }: { product: ProductDetail; onChanged: () => void }) {
  const { toast } = useUi()
  const [f, setF] = useState({ surcharges: '', smallQty: '', smallFee: '', every: '', terms: '' })
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    setF({
      surcharges: formatSurcharges(product.size_surcharges),
      smallQty: product.small_order_qty ? String(product.small_order_qty) : '',
      smallFee: Number(product.small_order_surcharge ?? 0) ? String(product.small_order_surcharge) : '',
      every: product.promo_free_every ? String(product.promo_free_every) : '',
      terms: product.supply_terms ?? '',
    })
  }, [product])
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((v) => ({ ...v, [k]: e.target.value }))

  const save = async () => {
    const surcharges = parseSurcharges(f.surcharges)
    if (!surcharges) return toast('Supplementi taglia: scrivi ad esempio 3XL=3, 4XL=3, 5XL=3', 'error')
    const int = (v: string) => (v.trim() === '' ? null : Math.round(Number(v)))
    const smallQty = int(f.smallQty)
    const every = int(f.every)
    if (smallQty !== null && (smallQty < 2 || smallQty > 1000)) return toast('La soglia per gli ordini piccoli va da 2 a 1000 pezzi', 'error')
    if (every !== null && (every < 2 || every > 1000)) return toast('La promo va da 2 a 1000 pezzi', 'error')
    setSaving(true)
    try {
      const { error } = await supabase.from('products').update({
        size_surcharges: surcharges,
        small_order_qty: smallQty,
        small_order_surcharge: Math.max(0, Number(f.smallFee.replace(',', '.')) || 0),
        promo_free_every: every,
        supply_terms: f.terms.trim() || null,
      }).eq('id', product.id)
      if (error) throw error
      onChanged()
      toast('Regole del listino salvate')
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader title="Regole del listino" description="Prezzi IVA esclusa. Si applicano alla riga d’ordine e vengono ricalcolate dal database all’ordine." />
      <div className="grid gap-4 p-5 sm:grid-cols-2">
        <Field label="Supplementi per taglia (€ a pezzo)" hint="Es. 3XL=3, 4XL=3, 5XL=3. Nei kit si applica una volta per completo." className="sm:col-span-2">
          <Input value={f.surcharges} onChange={set('surcharges')} placeholder="3XL=3, 4XL=3, 5XL=3" />
        </Field>
        <Field label="Ordini piccoli: sotto (pezzi)" hint="Integrazioni e riordini: vuoto = nessun supplemento">
          <Input type="number" min={2} step={1} value={f.smallQty} onChange={set('smallQty')} placeholder="5" />
        </Field>
        <Field label="Supplemento ordini piccoli (€ a pezzo)">
          <Input type="number" min={0} step={0.01} value={f.smallFee} onChange={set('smallFee')} placeholder="5" />
        </Field>
        <Field label="Promo: 1 in omaggio ogni (pezzi)" hint="Solo per le composizioni complete (nessun capo escluso). Vuoto = nessuna promo.">
          <Input type="number" min={2} step={1} value={f.every} onChange={set('every')} placeholder="30" />
        </Field>
        <Field label="Condizioni di fornitura" hint="Mostrate nel listino della scheda prodotto e nel configuratore" className="sm:col-span-2">
          <Textarea rows={3} maxLength={1000} value={f.terms} onChange={set('terms')} />
        </Field>
      </div>
      <div className="flex justify-end border-t border-ink-100 px-5 py-3"><Button size="sm" loading={saving} onClick={() => void save()}>Salva</Button></div>
    </Card>
  )
}

const MODE_LABEL: Record<'in' | KitItemMode, string> = { in: 'Incluso', plain: 'Tinta unita (senza stampe)', off: 'Escluso' }

/** Composizione del kit per un valore d'opzione (es. Completo Mix: pantaloncino in tinta unita). */
export function KitModesEditor({ value, product, onChanged }: { value: ProductOptionValue; product: ProductDetail; onChanged: () => void }) {
  const { toast } = useUi()
  const [modes, setModes] = useState<Record<string, KitItemMode>>(value.kit_modes ?? {})
  useEffect(() => setModes(value.kit_modes ?? {}), [value.kit_modes])
  const change = async (kitId: string, m: 'in' | KitItemMode) => {
    const next = { ...modes }
    if (m === 'in') delete next[kitId]
    else next[kitId] = m
    if (product.kit_items.every((k) => next[k.id] === 'off')) return toast('Almeno un componente deve restare nel kit', 'error')
    setModes(next)
    const { error } = await supabase.from('product_option_values').update({ kit_modes: next }).eq('id', value.id)
    if (error) {
      setModes(value.kit_modes ?? {})
      return toast(errorMessage(error), 'error')
    }
    onChanged()
  }
  return (
    <div className="mt-3 rounded-xl bg-ink-50 p-3">
      <p className="text-xs font-semibold text-ink-600">Composizione del kit con questo valore</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {product.kit_items.map((k) => (
          <label key={k.id} className="flex items-center gap-2 text-sm">
            <span className="w-28 shrink-0 truncate">{k.label}</span>
            <Select className="h-9 text-sm" value={modes[k.id] ?? 'in'} onChange={(e) => void change(k.id, e.target.value as 'in' | KitItemMode)} aria-label={`Composizione: ${k.label}`}>
              {(['in', 'plain', 'off'] as const).map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
            </Select>
          </label>
        ))}
      </div>
    </div>
  )
}
