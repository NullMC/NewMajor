// Ordine senza personalizzazione online: articoli non personalizzabili o personalizzati su
// consulenza (il modello 3D non corrisponde all'articolo). Il configuratore propone solo colore,
// opzioni, taglie e quantità; il server rifiuta comunque grafiche, aree, all-over e fasce.
import type { ProductDetail, ProductImage } from '@/types/db'
import { publicUrl } from '@/lib/storage'

export const isNeutralOrder = (p: Pick<ProductDetail, 'is_configurable' | 'customization_mode'>) =>
  !p.is_configurable || p.customization_mode === 'consultation'

/** Il prodotto senza ciò che si personalizza: il configuratore mostra solo colore, taglie e quantità. */
export function neutralProduct(p: ProductDetail): ProductDetail {
  return {
    ...p,
    customization_areas: [],
    print_zones: [],
    all_over_enabled: false,
    band_enabled: false,
    kit_items: p.kit_items.map((k) => ({ ...k, all_over_enabled: false, band_enabled: false })),
  }
}

/** Foto del colore scelto (la principale se il colore non ne ha). */
export function photoFor(p: ProductDetail, variantId: string | null | undefined): ProductImage | null {
  const imgs = [...(p.product_images ?? [])].sort((a, b) => a.sort_order - b.sort_order)
  return imgs.find((i) => variantId && i.variant_id === variantId)
    ?? imgs.find((i) => i.is_primary) ?? imgs[0] ?? null
}

/** Anteprima d'ordine dalla foto del colore: un JPEG quadrato su fondo bianco, come le anteprime 3D. */
export async function photoPreview(img: ProductImage | null): Promise<{ front?: Blob }> {
  const url = publicUrl(img?.storage_path)
  if (!url) return {}
  try {
    const el = new Image()
    el.crossOrigin = 'anonymous'
    el.src = url
    await el.decode()
    const size = 900
    const c = document.createElement('canvas')
    c.width = c.height = size
    const ctx = c.getContext('2d')
    if (!ctx) return {}
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, size, size)
    const k = Math.min(size / el.naturalWidth, size / el.naturalHeight)
    const w = el.naturalWidth * k, h = el.naturalHeight * k
    ctx.drawImage(el, (size - w) / 2, (size - h) / 2, w, h)
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.86))
    return blob ? { front: blob } : {}
  } catch {
    // foto non leggibile (rete, CORS): l'ordine resta valido senza anteprima
    return {}
  }
}
