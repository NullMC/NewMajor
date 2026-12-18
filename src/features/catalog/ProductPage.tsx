import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Brush, Layers, MessageSquareText, Ruler, Shirt, Users } from 'lucide-react'
import { cn } from '@/lib/cn'
import { AVAILABILITY_LABEL, ON_DEMAND_NOTE, SUPPLY_LABEL } from '@/lib/format'
import { publicUrl } from '@/lib/storage'
import { stripMarkdown } from '@/lib/markdown'
import { useQuery } from '@/hooks/useQuery'
import { useMeta } from '@/hooks/useMeta'
import { Badge, EmptyState, Skeleton } from '@/components/ui/Display'
import { Markdown } from '@/components/ui/Markdown'
import { ButtonLink } from '@/components/ui/Button'
import { SHAPE_LABEL } from '@/features/configurator/garment/shapes'
import type { ModelShape } from '@/types/db'
import { getProductBySlug, listRelated } from './api'
import { ProductCard } from './ProductCard'
import { PriceListBox } from './PriceListBox'
import { AnimatedPrice, ProductStage } from './ProductStage'
import { portfolioImages, usePortfolioCover } from './portfolioCover'

const SITE_URL = (import.meta.env.VITE_SITE_URL || '').replace(/\/$/, '')

export default function ProductPage() {
  const { slug = '' } = useParams()
  const { data: product, loading } = useQuery(`product:${slug}`, () => getProductBySlug(slug))
  const { data: related } = useQuery(product ? `related:${product.id}` : null, () => listRelated(product!.id))
  const [color, setColor] = useState<string | null>(null)
  const cover = usePortfolioCover(product)

  // Pre-caricamento del visualizzatore 3D e dei modelli del prodotto, a pagina ferma:
  // aprendo il configuratore il 3D è già pronto.
  useEffect(() => {
    if (!product?.is_configurable || product.customization_mode === 'consultation') return
    const shapes = [product.model_shape, ...product.kit_items.map((k) => k.model_shape)].filter(Boolean) as ModelShape[]
    const run = () => {
      void import('@/features/configurator/garment/GarmentViewer').catch(() => undefined)
      void import('@/features/configurator/garment/ModelGarment').then((m) => m.preloadGarmentModels(shapes)).catch(() => undefined)
    }
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number; cancelIdleCallback?: (id: number) => void }
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(run)
      return () => w.cancelIdleCallback?.(id)
    }
    const t = window.setTimeout(run, 1200)
    return () => window.clearTimeout(t)
  }, [product?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const images = product?.product_images ?? []
  const imageUrl = publicUrl(images[0]?.storage_path)

  useMeta({
    title: product?.seo_title || product?.name,
    description: product?.seo_description || product?.short_description || stripMarkdown(product?.description),
    image: imageUrl,
    type: 'product',
    jsonLd: product
      ? {
          '@context': 'https://schema.org',
          '@type': 'Product',
          name: product.name,
          description: product.short_description || stripMarkdown(product.description, 300),
          image: images.map((i) => publicUrl(i.storage_path)).filter(Boolean),
          category: product.categories?.name,
          brand: { '@type': 'Brand', name: 'New Major' },
          ...(Number(product.base_price) > 0 && {
            offers: {
              '@type': 'Offer',
              priceCurrency: 'EUR',
              price: Number(product.base_price).toFixed(2),
              // prezzi del catalogo IVA esclusa
              priceSpecification: { '@type': 'UnitPriceSpecification', price: Number(product.base_price).toFixed(2), priceCurrency: 'EUR', valueAddedTaxIncluded: false },
              url: `${SITE_URL || window.location.origin}/prodotti/${product.slug}`,
              availability:
                product.availability === 'in_stock' ? 'https://schema.org/InStock'
                : product.availability === 'on_request' ? 'https://schema.org/PreOrder'
                : 'https://schema.org/OutOfStock',
            },
          }),
        }
      : null,
  })

  if (loading && !product) {
    return (
      <div className="container grid gap-10 py-10 lg:grid-cols-2">
        <Skeleton className="aspect-[4/5]" />
        <div className="space-y-4"><Skeleton className="h-10 w-2/3" /><Skeleton className="h-6 w-1/3" /><Skeleton className="h-32" /></div>
      </div>
    )
  }
  if (!product) {
    return (
      <div className="container py-16">
        <EmptyState title="Prodotto non trovato" description="Il prodotto potrebbe essere stato rimosso." action={<ButtonLink to="/catalogo">Vai al catalogo</ButtonLink>} />
      </div>
    )
  }

  const variants = product.product_variants.filter((v) => v.is_active)
  // Colore scelto (o il primo): se ha immagini dedicate compaiono per prime, seguite da quelle
  // valide per tutti i colori; altrimenti resta la galleria completa.
  const selectedVariant = color ?? variants[0]?.id ?? null
  const colorImages = images.filter((i) => i.variant_id && i.variant_id === selectedVariant)
  const gallery = colorImages.length ? [...colorImages, ...images.filter((i) => !i.variant_id)] : images
  const garmentTypes = (product.product_garment_types ?? []).filter((g) => g.garment_types)
  const graphicAreas = product.customization_areas.filter((a) => a.is_active && ['logo', 'sponsor', 'all_over'].includes(a.area_type))
  const hasRoster = product.customization_areas.some((a) => a.is_active && ['text', 'number'].includes(a.area_type))
  const unavailable = product.availability === 'out_of_stock'
  const current = variants.find((v) => v.id === selectedVariant) ?? null
  // personalizzazione su consulenza: il configuratore 3D è disattivato, si ordina neutro o si contatta l'admin
  const consultation = product.is_configurable && product.customization_mode === 'consultation'
  const online = product.is_configurable && !consultation
  const consultUrl = `/contatti?prodotto=${encodeURIComponent(product.slug)}${selectedVariant ? `&colore=${encodeURIComponent(selectedVariant)}` : ''}`
  const configureUrl = `/prodotti/${product.slug}/personalizza${color ? `?colore=${encodeURIComponent(color)}` : ''}`
  // disponibilità del colore scelto, se diversa da quella dell'articolo
  const colorAvailability = current?.availability && current.availability !== product.availability ? current.availability : null
  // taglie bimbo ("4 anni", "3/4 anni") separate da quelle adulto
  const kidSizes = product.sizes.filter((s) => /anni$/i.test(s))
  const adultSizes = product.sizes.filter((s) => !/anni$/i.test(s))

  return (
    <div className="container py-6 sm:py-10">
      <nav aria-label="Percorso" className="text-sm text-ink-500">
        <Link to="/catalogo" className="hover:text-ink-900">Catalogo</Link>
        {product.categories && <><span className="mx-2">/</span><Link to={`/catalogo/${product.categories.slug}`} className="hover:text-ink-900">{product.categories.name}</Link></>}
      </nav>

      <div className="mt-4 grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-14">
        <ProductStage key={cover ? 'portfolio' : colorImages.length ? selectedVariant : 'all'} images={cover ? [...portfolioImages(cover), ...gallery] : gallery} reviews={cover} name={product.name} />

        {/* Info */}
        <div className="lg:pt-6">
          <div className="flex flex-wrap gap-2">
            {product.product_type === 'kit' && <Badge tone="dark">Kit da gara</Badge>}
            {product.is_configurable && <Badge tone="gold">Personalizzabile</Badge>}
            {product.supply_mode === 'on_demand' && <Badge tone="dark">{SUPPLY_LABEL.on_demand}</Badge>}
            <Badge tone={product.availability === 'in_stock' ? 'success' : product.availability === 'out_of_stock' ? 'danger' : 'neutral'}>
              {AVAILABILITY_LABEL[product.availability]}
            </Badge>
          </div>
          {product.categories?.name && <p className="mt-5 font-mono text-xs uppercase tracking-[.2em] text-ink-500">{product.categories.name}</p>}
          <h1 className="mt-2 font-display text-[clamp(2.1rem,5.4vw,3.6rem)] font-black uppercase leading-[.92] text-ink-950" style={{ fontStretch: '112%' }}>{product.name}</h1>
          {product.short_description && <p className="mt-4 max-w-lg text-lg leading-8 text-ink-600">{product.short_description}</p>}
          {product.supply_mode === 'on_demand' && <p className="mt-3 max-w-lg text-sm text-ink-500">{ON_DEMAND_NOTE}</p>}

          <div className="mt-6 flex flex-wrap items-end gap-x-3 gap-y-1">
            {Number(product.base_price) > 0 ? (
              <>
                <span className="pb-1.5 text-sm text-ink-500">a partire da</span>
                <AnimatedPrice value={Number(product.base_price)} className="font-mono text-4xl font-semibold tabular-nums tracking-tight text-ink-950 sm:text-5xl" />
                <span className="pb-1.5 text-sm text-ink-500">+ IVA / {product.product_type === 'kit' ? 'pezzo' : 'capo'}</span>
              </>
            ) : (
              <span className="text-lg font-semibold text-ink-700">Prezzo su richiesta</span>
            )}
          </div>
          {product.price_tiers.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2">
              {product.price_tiers.map((t) => (
                <li key={t.id} className="rounded-full bg-success-50 px-3 py-1 font-mono text-xs font-semibold text-success-700">
                  da {t.min_quantity} pz −{Number(t.discount_percent)}%
                </li>
              ))}
            </ul>
          )}

          <PriceListBox product={product} />

          {/* Colori: la scelta viene passata al configuratore */}
          {variants.length > 0 && (
            <fieldset className="mt-7">
              <legend className="text-sm font-semibold text-ink-900">
                Colore <span className="font-normal text-ink-500">· {current?.name}</span>
                {colorAvailability && <span className={cn('ml-2 font-normal', colorAvailability === 'out_of_stock' ? 'text-danger-600' : 'text-ink-500')}>· {AVAILABILITY_LABEL[colorAvailability]}</span>}
              </legend>
              <div className="mt-3 flex flex-wrap gap-2.5">
                {variants.map((v) => {
                  const on = (color ?? variants[0].id) === v.id
                  const note = v.availability && v.availability !== product.availability ? AVAILABILITY_LABEL[v.availability] : null
                  return (
                    <label key={v.id} className="relative cursor-pointer" title={note ? `${v.name} · ${note}` : v.name}>
                      <input type="radio" name="colore" value={v.id} checked={on} onChange={() => setColor(v.id)} className="peer sr-only" />
                      <span
                        aria-hidden
                        className={cn('block h-10 w-10 rounded-full ring-1 ring-ink-900/15 transition peer-focus-visible:ring-2 peer-focus-visible:ring-gold-500', on ? 'outline outline-2 outline-offset-[3px] outline-ink-900' : 'scale-90 hover:scale-100')}
                        style={{ background: v.secondary_hex ? `linear-gradient(135deg, ${v.color_hex} 0 58%, ${v.secondary_hex} 58%)` : v.color_hex }}
                      />
                      {note && <span aria-hidden className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-white bg-ink-400" />}
                      <span className="sr-only">{note ? `${v.name} (${note})` : v.name}</span>
                    </label>
                  )
                })}
              </div>
            </fieldset>
          )}

          {product.sizes.length > 0 && (
            <div className="mt-6">
              {[['Taglie disponibili', adultSizes], ['Taglie bambino', kidSizes]].map(([label, list]) => (list as string[]).length > 0 && (
                <div key={label as string} className="mt-4 first:mt-0">
                  <p className="text-sm font-semibold text-ink-900">{kidSizes.length && adultSizes.length && label === 'Taglie disponibili' ? 'Taglie adulto' : label}</p>
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {(list as string[]).map((s) => (
                      <li key={s} className="flex h-10 min-w-[2.75rem] items-center justify-center rounded-xl px-3 font-mono text-sm ring-1 ring-ink-200">{s}</li>
                    ))}
                  </ul>
                </div>
              ))}
              <p className="mt-2 text-xs text-ink-500">Taglie e quantità per ogni giocatore si indicano nel passaggio successivo.</p>
            </div>
          )}

          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            {unavailable ? (
              <p className="rounded-xl bg-ink-100 p-4 text-sm text-ink-600">Prodotto al momento non disponibile. <Link to="/contatti" className="font-semibold text-ink-900 underline">Contattaci</Link> per informazioni.</p>
            ) : consultation ? (
              <>
                {/* personalizzazione su consulenza: prima il contatto con l'admin, poi l'ordine neutro */}
                <ButtonLink to={consultUrl} size="lg" className="h-14 w-full rounded-full text-base sm:w-auto sm:px-8" icon={<MessageSquareText className="h-5 w-5" />}>
                  Richiedi una consulenza
                </ButtonLink>
                <ButtonLink to={configureUrl} variant="secondary" size="lg" className="h-14 w-full rounded-full text-base sm:w-auto sm:px-8">
                  Ordina senza personalizzazione
                </ButtonLink>
              </>
            ) : (
              <ButtonLink to={configureUrl} size="lg" className="h-14 w-full rounded-full text-base sm:w-auto sm:px-8" icon={<Brush className="h-5 w-5" />}>
                {online ? 'Personalizza con anteprima 3D' : 'Scegli taglie e quantità'}
              </ButtonLink>
            )}
            {/* Articoli non configurabili dalla piattaforma: consulenza dedicata tramite il modulo contatti */}
            {!product.is_configurable && !unavailable && (
              <ButtonLink to={consultUrl} variant="secondary" size="lg" className="h-14 w-full rounded-full text-base sm:w-auto sm:px-8" icon={<MessageSquareText className="h-5 w-5" />}>
                Richiedi una consulenza
              </ButtonLink>
            )}
          </div>
          {!unavailable && (consultation ? (
            <p className="mt-3 max-w-lg text-sm text-ink-500">
              La personalizzazione di questo articolo si concorda direttamente con noi: richiedi una consulenza indicando cosa ti serve e ti guidiamo nella scelta di posizioni e lavorazioni. Puoi anche ordinarlo senza personalizzazione, scegliendo colore, taglie e quantità.
            </p>
          ) : !product.is_configurable ? (
            <p className="mt-3 max-w-lg text-sm text-ink-500">
              Questo articolo non si personalizza online: puoi ordinarlo neutro scegliendo taglie e quantità, oppure chiederci una consulenza per lavorazioni e personalizzazioni dedicate.
            </p>
          ) : (
            <p className="mt-3 max-w-lg text-sm text-ink-500">
              Cerchi una lavorazione o una posizione non prevista dal configuratore?{' '}
              <Link to={consultUrl} className="font-semibold text-ink-900 underline underline-offset-4">Richiedi una consulenza</Link>
            </p>
          ))}

          <div className="mt-10 space-y-5 border-t border-ink-200 pt-6">
            {product.product_type === 'kit' && product.kit_items.length > 0 && (
              <Info icon={<Layers className="h-4 w-4" />} label="Composizione kit">
                {product.kit_items.map((k) => `${k.quantity > 1 ? `${k.quantity}× ` : ''}${k.label}`).join(' · ')}
              </Info>
            )}
            {garmentTypes.length > 0 && (
              <Info icon={<Shirt className="h-4 w-4" />} label="Tipologie disponibili">
                {garmentTypes.map((g) => g.garment_types!.name).join(' · ')}
              </Info>
            )}
            {product.product_type === 'simple' && !consultation && (
              <Info icon={<Shirt className="h-4 w-4" />} label="Modello">{SHAPE_LABEL[product.model_shape]}</Info>
            )}
            {(graphicAreas.length > 0 || hasRoster) && (
              <Info icon={<Users className="h-4 w-4" />} label="Personalizzazioni">
                {[...graphicAreas.map((a) => a.name), ...(hasRoster ? ['Nomi e numeri'] : [])].join(' · ')}
              </Info>
            )}
            {product.min_quantity > 1 && (
              <Info icon={<Ruler className="h-4 w-4" />} label="Ordine minimo">{product.min_quantity} pezzi</Info>
            )}
          </div>

          {product.description && (
            <div className="mt-10">
              <h2 className="font-sans text-base font-semibold" style={{ fontStretch: '100%' }}>Descrizione</h2>
              <Markdown source={product.description} className="mt-3" />
            </div>
          )}
        </div>
      </div>

      {!!related?.length && (
        <section className="mt-20" aria-labelledby="related">
          <h2 id="related" className="display-lg text-2xl">Prodotti correlati</h2>
          <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-4">
            {related.map((p) => <ProductCard key={p.id} product={p} />)}
          </div>
        </section>
      )}
    </div>
  )
}

function Info({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-ink-100 text-ink-700">{icon}</span>
      <div className="min-w-0 text-sm">
        <p className="font-semibold text-ink-900">{label}</p>
        <div className="text-ink-600">{children}</div>
      </div>
    </div>
  )
}
