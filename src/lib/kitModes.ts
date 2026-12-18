// Opzioni dei kit (listino kit gara): un valore d'opzione può escludere un componente del kit ('off',
// es. "Solo maglia") o lasciarlo in tinta unita senza stampe ('plain', es. "Completo Mix").
// Rispecchia public.config_kit_modes: se più valori scelti toccano lo stesso componente, 'off' vince.

import type { Configuration } from '@/types/config'
import type { KitItem, KitItemMode, ProductDetail } from '@/types/db'

type ProductLike = Pick<ProductDetail, 'product_options' | 'kit_items'>

export function kitItemModes(product: ProductLike, config: Pick<Configuration, 'optionValueIds'>): Record<string, KitItemMode> {
  const out: Record<string, KitItemMode> = {}
  const chosen = new Set(config.optionValueIds ?? [])
  for (const o of product.product_options ?? []) {
    for (const v of o.product_option_values ?? []) {
      if (!v.is_active || !chosen.has(v.id)) continue
      for (const [k, m] of Object.entries(v.kit_modes ?? {})) {
        if (m === 'off' || (m === 'plain' && out[k] !== 'off')) out[k] = m
      }
    }
  }
  return out
}

/** Componenti presenti nella configurazione (esclusi quelli 'off'). */
export function activeKitItems(product: ProductLike, config: Pick<Configuration, 'optionValueIds'>): KitItem[] {
  const modes = kitItemModes(product, config)
  return product.kit_items.filter((k) => modes[k.id] !== 'off')
}

/** Componenti personalizzabili (né esclusi né in tinta unita). */
export function printableKitItems(product: ProductLike, config: Pick<Configuration, 'optionValueIds'>): KitItem[] {
  const modes = kitItemModes(product, config)
  return product.kit_items.filter((k) => !modes[k.id])
}

/** true se l'opzione ha almeno un valore che esclude o lascia in tinta unita un componente. */
export const isKitOption = (o: { product_option_values?: { kit_modes?: Record<string, KitItemMode> }[] }) =>
  (o.product_option_values ?? []).some((v) => Object.keys(v.kit_modes ?? {}).length > 0)

/** È un completo (nessun componente escluso): vale per la promo "1 omaggio ogni N". */
export const isFullKit = (modes: Record<string, KitItemMode>) => !Object.values(modes).includes('off')

/**
 * Prodotto "efficace" per la configurazione: senza i componenti esclusi; i componenti in tinta unita
 * restano (taglie, colore) ma senza aree, zone di stampa, all-over e fasce.
 */
export function withKitModes<P extends ProductDetail>(product: P, modes: Record<string, KitItemMode>): P {
  if (product.product_type !== 'kit' || !Object.keys(modes).length) return product
  const first = product.kit_items[0]?.id ?? null
  const blockedArea = (kit: string | null | undefined) => !!modes[kit ?? first ?? '']
  return {
    ...product,
    kit_items: product.kit_items
      .filter((k) => modes[k.id] !== 'off')
      .map((k) => (modes[k.id] === 'plain' ? { ...k, all_over_enabled: false, band_enabled: false } : k)),
    customization_areas: product.customization_areas.filter((a) => !blockedArea(a.kit_item_id)),
    print_zones: (product.print_zones ?? []).filter((z) => !(z.kit_item_id && modes[z.kit_item_id])),
  }
}

/** Toglie dalla configurazione ciò che riguarda componenti esclusi o in tinta unita (come rifiuta il server). */
export function stripForKitModes(product: ProductDetail, config: Configuration): Configuration {
  const modes = kitItemModes(product, config)
  if (product.product_type !== 'kit' || !Object.keys(modes).length) return config
  const first = product.kit_items[0]?.id ?? null
  const hit = (kit: string | null | undefined) => !!kit && !!modes[kit]
  const areas = { ...config.areas }
  for (const a of product.customization_areas) if (modes[a.kit_item_id ?? first ?? ''] && areas[a.id]) delete areas[a.id]
  const numberOn = product.customization_areas.some((a) => a.area_type === 'number' && a.is_active && areas[a.id]?.enabled)
  return {
    ...config,
    areas,
    elements: (config.elements ?? []).filter((e) => !hit(e.kitItemId)),
    allOver: (config.allOver ?? []).filter((x) => !hit(x.kitItemId)),
    bands: (config.bands ?? []).filter((b) => !hit(b.kitItemId)),
    numberLogo: numberOn ? config.numberLogo : null,
    roster: (config.roster ?? []).map((r) => {
      if (!r.sizes) return r
      const sizes = Object.fromEntries(Object.entries(r.sizes).filter(([k]) => modes[k] !== 'off'))
      return { ...r, sizes }
    }),
  }
}
