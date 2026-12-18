import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, Circle, ShoppingBag } from 'lucide-react'
import type { ProductDetail } from '@/types/db'
import type { Configuration } from '@/types/config'
import { cn } from '@/lib/cn'
import { formatPrice } from '@/lib/format'
import { vatBreakdown } from '@/lib/pricing'
import { errorMessage } from '@/lib/errors'
import { useQuery } from '@/hooks/useQuery'
import { useMeta } from '@/hooks/useMeta'
import { Button, ButtonLink } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/Display'
import { PageLoader } from '@/components/ui/Spinner'
import { Textarea } from '@/components/ui/Form'
import { useUi } from '@/components/ui/Toast'
import { useAuth } from '@/features/auth/AuthProvider'
import { useCart } from '@/features/cart/CartProvider'
import { storePreviews } from '@/features/cart/assets'
import { useSettings } from '@/features/settings/SettingsProvider'
import { getPrintZones, getProductBySlug, listLibraryAssets } from '@/features/catalog/api'
import { useConfigurator, type ConfiguratorApi } from './useConfigurator'
import { ConfiguratorViewer } from './ConfiguratorViewer'
import { ColorSection, GarmentSection, OptionsSection, TextStyleSection } from './sections/BasicSections'
import { GraphicsSection } from './sections/GraphicsSection'
import { PrintAreasSection } from './sections/PrintAreasSection'
import { BandSection } from './sections/BandSection'
import { useTechniques } from '@/features/catalog/techniques'
import { AllOverSection } from './sections/AllOverSection'
import { RosterSection, TextAreaToggles } from './sections/RosterSection'
import { isNeutralOrder, neutralProduct, photoFor, photoPreview } from './neutral'
import { publicUrl } from '@/lib/storage'

function Step({ n, title, children, issues }: { n: number; title: string; children: ReactNode; issues?: string[] }) {
  return (
    <section aria-labelledby={`step-${n}`} className="border-b border-ink-200 py-6 last:border-0">
      <h2 id={`step-${n}`} className="mb-4 flex items-center gap-3 font-sans text-base font-semibold" style={{ fontStretch: '100%' }}>
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-ink-900 text-xs font-bold text-white">{n}</span>
        {title}
      </h2>
      {children}
      {!!issues?.length && (
        <ul className="mt-3 space-y-1">
          {issues.map((m) => <li key={m} className="flex gap-1.5 text-xs font-medium text-danger-600"><AlertCircle className="mt-0.5 h-3.5 w-3.5" aria-hidden />{m}</li>)}
        </ul>
      )}
    </section>
  )
}

type KitState = 'done' | 'plain' | 'todo'
const KIT_STATE_LABEL: Record<KitState, string> = { done: 'Personalizzato', plain: 'In tinta unita', todo: 'Da personalizzare' }

/** Il capo del kit ha qualcosa di suo oltre al colore base: grafiche, all-over, fasce, nome o numero. */
function kitCustomized(api: ConfiguratorApi, kitId: string): boolean {
  const { product, config } = api
  const first = product.kit_items[0]?.id ?? null
  return api.elements.some((e) => e.kitItemId === kitId)
    || (config.allOver ?? []).some((x) => x.kitItemId === kitId)
    || (config.bands ?? []).some((b) => b.kitItemId === kitId && (b.mode === 'graphic' ? !!b.asset : !!b.color || !!b.stripes))
    || product.customization_areas.some((a) => a.is_active && (a.kit_item_id ?? first) === kitId && !!config.areas[a.id]?.enabled)
}

/**
 * Intestazione della fase dei capi del kit: un capo alla volta, con lo stato di ciascuno. I passi
 * che seguono (grafiche, aree di stampa, fasce…) riguardano il capo scelto qui.
 */
function KitPhaseHeader({ api, visited, onPick }: { api: ConfiguratorApi; visited: Set<string>; onPick: (id: string) => void }) {
  const items = api.product.kit_items
  return (
    <div className="pb-2 pt-5">
      <h2 className="font-sans text-base font-semibold" style={{ fontStretch: '100%' }}>Personalizza ogni capo del kit</h2>
      <p className="mt-1 text-sm text-ink-500">
        Il kit comprende {items.map((k) => k.label).join(' e ')}: ogni capo ha le sue grafiche, aree di stampa e fasce.
      </p>
      <div className="mt-3 grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.min(items.length, 3)}, minmax(0, 1fr))` }} role="group" aria-label="Capo del kit da personalizzare">
        {items.map((k, i) => {
          const active = api.activeKitItem === k.id
          const state: KitState = kitCustomized(api, k.id) ? 'done' : visited.has(k.id) ? 'plain' : 'todo'
          return (
            <button
              key={k.id}
              type="button"
              aria-pressed={active}
              onClick={() => onPick(k.id)}
              className={cn(
                'min-h-[4.5rem] rounded-2xl border p-3 text-left transition-colors',
                active ? 'border-ink-900 bg-ink-900 text-white' : 'border-ink-200 bg-white text-ink-900 hover:border-ink-400',
              )}
            >
              <span className={cn('block text-[11px] font-medium', active ? 'text-white/70' : 'text-ink-500')}>Capo {i + 1} di {items.length}</span>
              <span className="block truncate text-sm font-semibold">{k.label}</span>
              <span className={cn('mt-1 flex items-center gap-1 text-[11px] font-medium', state === 'done' ? (active ? 'text-white' : 'text-success-700') : active ? 'text-white/70' : state === 'todo' ? 'text-warning-700' : 'text-ink-500')}>
                {state === 'done' ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden /> : <Circle className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                {KIT_STATE_LABEL[state]}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** Foto del colore scelto, al posto del 3D, per gli articoli senza personalizzazione online. */
function NeutralPhoto({ product, variantId }: { product: ProductDetail; variantId: string | null }) {
  const img = photoFor(product, variantId)
  const url = publicUrl(img?.storage_path)
  return (
    <div className="flex h-full items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-b from-white to-ink-100 p-4">
      {url
        ? <img src={url} alt={img?.alt ?? product.name} className="h-full w-full object-contain" />
        : <p className="text-sm text-ink-500">Foto non disponibile</p>}
    </div>
  )
}

function Configurator({ product: source, editLine, initialVariantId }: { product: ProductDetail; editLine: { id: string; configuration: Configuration; quantity: number } | null; initialVariantId?: string | null }) {
  // ordine senza personalizzazione online (articolo non personalizzabile o su consulenza)
  const neutral = isNeutralOrder(source)
  const product = useMemo(() => (neutral ? neutralProduct(source) : source), [neutral, source])
  const consultation = source.is_configurable && neutral
  const { user } = useAuth()
  const { settings } = useSettings()
  const cart = useCart()
  const { toast } = useUi()
  const navigate = useNavigate()
  const { data: library } = useQuery('assets:library', listLibraryAssets, { staleMs: 5 * 60_000 })
  // pezzi della taglia di riferimento, solo se il prodotto consente loghi e sponsor liberi o l'all-over
  // pezzi della taglia di riferimento del cartamodello (se c'è): posizionamento reale delle aree,
  // all-over e fasce sulle maniche
  const { data: zones } = useQuery(`print-zones:${product.id}`, () => getPrintZones(product.id), { staleMs: 5 * 60_000 })
  const techniques = useTechniques()
  const api = useConfigurator(product, {
    zones: zones ?? [],
    techniques,
    initial: editLine?.configuration ?? null,
    initialQuantity: editLine?.quantity,
    initialVariantId,
    userId: user?.id ?? null,
    quality: settings.quality,
  })
  const [submitting, setSubmitting] = useState(false)
  const [showIssues, setShowIssues] = useState(false)
  const [note, setNote] = useState(editLine?.configuration.customDescription ?? '')

  // Kit con più capi: una fase per capo. Si tiene traccia dei capi visti, così nessun componente
  // (es. il pantaloncino) resta fuori dall'ordine per distrazione.
  const kitPhase = !neutral && product.product_type === 'kit' && api.product.kit_items.length > 1
  const [visited, setVisited] = useState<Set<string>>(() =>
    new Set(editLine ? api.product.kit_items.map((k) => k.id) : api.activeKitItem ? [api.activeKitItem] : []))
  useEffect(() => {
    const k = api.activeKitItem
    if (k) setVisited((v) => (v.has(k) ? v : new Set(v).add(k)))
  }, [api.activeKitItem])
  const nextUnvisited = kitPhase ? api.product.kit_items.find((k) => !visited.has(k.id)) ?? null : null
  const kitIndex = api.product.kit_items.findIndex((k) => k.id === api.activeKitItem)
  const nextKit = kitPhase ? api.product.kit_items[kitIndex + 1] ?? null : null
  const phaseRef = useRef<HTMLDivElement>(null)
  const viewerRef = useRef<HTMLDivElement>(null)

  /** Porta la fase del kit in vista: sotto il visore fisso su telefono, sotto l'intestazione su desktop. */
  const scrollToPhase = () => {
    const el = phaseRef.current
    if (!el) return
    const wide = window.matchMedia('(min-width: 1024px)').matches
    const offset = wide ? 96 : 64 + (viewerRef.current?.offsetHeight ?? 0) + 12
    window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - offset), behavior: 'smooth' })
  }
  const pickKit = (id: string, scroll: boolean) => {
    api.setSelectedElement(null)
    api.setActiveKitItem(id)
    api.setView('front')
    if (scroll) requestAnimationFrame(scrollToPhase)
  }

  const issuesBy = (s: string) => (showIssues ? api.issues.filter((i) => i.section === s).map((i) => i.message) : [])

  const submit = async () => {
    if (nextUnvisited) {
      pickKit(nextUnvisited.id, true)
      toast(`Personalizza anche: ${nextUnvisited.label}`, 'info')
      return
    }
    if (api.issues.length) {
      setShowIssues(true)
      toast(api.issues[0].message, 'error')
      return
    }
    setSubmitting(true)
    try {
      const finalConfig = await api.finalizeConfig() // modelli pronti salvati come SVG d'archivio
      // senza personalizzazione l'anteprima è la foto del colore (il modello 3D può non corrispondere)
      const blobs = neutral ? await photoPreview(photoFor(source, api.config.variantId)) : await api.renderPreviews()
      const { preview, pending } = await storePreviews(blobs, user?.id ?? null)
      const configuration: Configuration = { ...finalConfig, preview: preview ?? finalConfig.preview, customDescription: note.trim() || undefined }
      if (editLine) {
        await cart.update(editLine.id, configuration, api.qty)
        toast('Configurazione aggiornata')
      } else {
        await cart.add(product.id, configuration, api.qty, pending)
        toast('Prodotto aggiunto al carrello')
      }
      navigate('/carrello')
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setSubmitting(false)
    }
  }

  let n = 0
  const hasGraphics = api.areas.some((a) => ['logo', 'sponsor', 'all_over'].includes(a.area_type))
  // nei kit le aree nome/numero stanno nella fase del capo (es. il numero sul pantaloncino)
  const kitTextAreas = kitPhase ? api.areas.filter((a) => a.area_type === 'text' || a.area_type === 'number') : []
  const kitTextTitle = kitTextAreas.some((a) => a.area_type === 'text')
    ? kitTextAreas.some((a) => a.area_type === 'number') ? 'Nome e numero' : 'Nome'
    : 'Numero'
  const of = kitPhase && api.kitItem ? ` · ${api.kitItem.label}` : ''
  const kitSteps = hasGraphics || kitTextAreas.length > 0 || api.allOverEnabled || api.printEnabled || api.bandEnabled
  const nextLabel = nextUnvisited ? `Avanti: ${nextUnvisited.label}` : null

  // funzione, non elemento: i passi si numerano nel punto in cui compaiono
  const kitSpecific = () => (
    <>
      {hasGraphics && (
        <Step n={++n} title={`Loghi, sponsor e grafiche${of}`} issues={issuesBy('graphics')}>
          <GraphicsSection api={api} library={library ?? []} />
        </Step>
      )}
      {kitTextAreas.length > 0 && (
        <Step n={++n} title={`${kitTextTitle}${of}`}>
          <TextAreaToggles api={api} areas={kitTextAreas} />
          <p className="mt-2 text-xs text-ink-500">Nomi e numeri dei giocatori si inseriscono più avanti, nella lista.</p>
        </Step>
      )}
      {api.allOverEnabled && (
        <Step n={++n} title={`Grafica all-over${of}`} issues={issuesBy('allover')}>
          <AllOverSection api={api} library={library ?? []} />
        </Step>
      )}
      {api.printEnabled && (
        <Step n={++n} title={`Aree di stampa${of}`} issues={issuesBy('elements')}>
          <PrintAreasSection api={api} library={library ?? []} />
        </Step>
      )}
      {api.bandEnabled && (
        <Step n={++n} title={`${api.isBottomShape ? 'Fasce laterali' : api.isSleevelessShape ? 'Fasce sulle spalle' : 'Fasce su spalle e maniche'}${of}`} issues={issuesBy('bands')}>
          <BandSection api={api} />
        </Step>
      )}
    </>
  )

  return (
    <div className="container pb-32 pt-4 lg:pb-16">
      <Link to={`/prodotti/${product.slug}`} className="inline-flex items-center gap-1.5 rounded-lg py-2 text-sm font-medium text-ink-500 hover:text-ink-900">
        <ArrowLeft className="h-4 w-4" /> {product.name}
      </Link>
      <div className="mt-2 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:gap-10">
        <div ref={viewerRef} className="sticky top-16 z-10 -mx-4 h-[46vh] min-h-[300px] bg-ink-50 px-4 pb-2 sm:mx-0 sm:px-0 lg:top-20 lg:h-[calc(100dvh-7rem)]">
          {neutral ? <NeutralPhoto product={source} variantId={api.config.variantId ?? null} /> : <ConfiguratorViewer api={api} />}
        </div>

        <div>
          <h1 className="display-lg text-2xl sm:text-3xl">{editLine ? 'Modifica configurazione' : neutral ? 'Configura il tuo ordine' : 'Personalizza'}</h1>
          <p className="mt-1 text-ink-500">{product.name}</p>
          {neutral && !editLine && (
            <p className="mt-3 rounded-xl bg-ink-100 px-4 py-3 text-sm text-ink-700">
              {consultation
                ? 'La personalizzazione di questo articolo si concorda direttamente con noi; qui puoi ordinarlo senza personalizzazione. '
                : 'Ti serve una lavorazione particolare? '}
              <Link to={`/contatti?prodotto=${encodeURIComponent(product.slug)}${api.config.variantId ? `&colore=${encodeURIComponent(api.config.variantId)}` : ''}`} className="font-semibold text-ink-900 underline underline-offset-4">
                Richiedi una consulenza
              </Link>
            </p>
          )}

          {(product.product_garment_types?.length ?? 0) > 0 && (
            <Step n={++n} title="Tipologia di capo" issues={issuesBy('garment')}><GarmentSection api={api} /></Step>
          )}
          {product.product_variants.some((v) => v.is_active) && (
            <Step n={++n} title="Colore base" issues={issuesBy('color')}><ColorSection api={api} /></Step>
          )}
          {product.product_options.some((o) => (o.product_option_values ?? []).length) && (
            <Step n={++n} title="Opzioni" issues={issuesBy('options')}><OptionsSection api={api} /></Step>
          )}
          {kitPhase ? (
            <div ref={phaseRef} className="mt-6 rounded-3xl border border-ink-200 bg-white/70 px-4 sm:px-5">
              <KitPhaseHeader api={api} visited={visited} onPick={(id) => pickKit(id, false)} />
              {kitSteps ? kitSpecific() : (
                <p className="border-t border-ink-200 py-5 text-sm text-ink-600">
                  {api.kitItem?.label} non ha personalizzazioni proprie: viene prodotto nel colore base scelto.
                </p>
              )}
              {nextKit && (
                <div className={cn('py-4', !kitSteps && 'border-t border-ink-200')}>
                  <Button variant="secondary" className="w-full" onClick={() => pickKit(nextKit.id, true)} icon={<ArrowRight className="h-4 w-4" />}>
                    Avanti: {nextKit.label}
                  </Button>
                </div>
              )}
            </div>
          ) : kitSpecific()}
          <Step n={++n} title={!api.roster ? 'Quantità' : api.areas.some((a) => a.area_type === 'text' || a.area_type === 'number') ? 'Nomi, numeri, taglie e quantità' : 'Taglie e quantità'} issues={issuesBy('roster')}>
            <RosterSection api={api} showAreaToggles={!kitPhase} />
            <div className="mt-4"><TextStyleSection api={api} /></div>
          </Step>
          <Step n={++n} title="Riepilogo">
            <div className="space-y-4">
              <dl className="space-y-2 text-sm">
                <div className="flex justify-between"><dt className="text-ink-500">Prezzo base</dt><dd>{formatPrice(api.price.base)}</dd></div>
                {api.price.lines.map((l) => (
                  <div key={l.label} className="flex justify-between gap-4"><dt className="text-ink-500">{l.label}</dt><dd>{l.amount > 0 ? '+' : ''}{formatPrice(l.amount)}</dd></div>
                ))}
                <div className="flex justify-between border-t border-ink-200 pt-2"><dt className="text-ink-500">Prezzo unitario</dt><dd className="font-medium">{formatPrice(api.price.unit)}</dd></div>
                <div className="flex justify-between"><dt className="text-ink-500">Quantità</dt><dd>{api.qty}</dd></div>
                {api.price.extras.map((e) => (
                  <div key={e.kind} className={cn('flex justify-between gap-4', e.amount < 0 && 'font-medium text-success-700')}>
                    <dt className={e.amount < 0 ? undefined : 'text-ink-500'}>{e.label}</dt><dd className="shrink-0">{e.amount < 0 ? '−' : '+'}{formatPrice(Math.abs(e.amount))}</dd>
                  </div>
                ))}
                {api.price.discountPercent > 0 && (
                  <div className="flex justify-between text-success-700"><dt>Sconto quantità</dt><dd>−{api.price.discountPercent}%</dd></div>
                )}
                <div className="flex justify-between border-t border-ink-200 pt-2 text-base font-semibold"><dt>Totale <span className="text-xs font-normal text-ink-500">IVA esclusa</span></dt><dd>{formatPrice(api.price.total)}</dd></div>
                <div className="flex justify-between text-xs text-ink-500"><dt>Con IVA {settings.tax.rate}%</dt><dd>{formatPrice(vatBreakdown(api.price.total, settings.tax.rate).gross)}</dd></div>
              </dl>
              {api.price.promo && (
                <p className="rounded-xl bg-gold-50 px-3 py-2 text-xs text-gold-800">
                  <strong>Promo squadra:</strong> ogni {api.price.promo.every} completi, 1 è in omaggio.
                  {' '}{api.price.promo.free > 0 ? `Ne hai ${api.price.promo.free} in omaggio; ancora` : 'Ancora'} {api.price.promo.toNext} {api.price.promo.toNext === 1 ? 'completo' : 'completi'} per il prossimo omaggio.
                </p>
              )}
              {product.supply_terms && <p className="whitespace-pre-line text-xs text-ink-600"><strong>Condizioni di fornitura:</strong> {product.supply_terms}</p>}
              {product.price_tiers.length > 0 && (
                <p className="text-xs text-ink-500">
                  Sconti quantità: {product.price_tiers.map((t) => `da ${t.min_quantity} pz −${Number(t.discount_percent)}%`).join(' · ')}
                </p>
              )}
              <label className="block">
                <span className="text-sm font-medium">Indicazioni per la produzione <span className="font-normal text-ink-500">(facoltative)</span></span>
                <Textarea className="mt-1.5" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Es. posizione particolare dello sponsor, colori Pantone…" />
              </label>
              <p className="text-xs text-ink-500">Il prezzo finale viene verificato al momento dell’ordine. L’anteprima è indicativa.</p>
            </div>
          </Step>
          <div className="hidden lg:block">
            <Button size="lg" className="w-full" loading={submitting} onClick={submit} icon={nextLabel ? <ArrowRight className="h-5 w-5" /> : <ShoppingBag className="h-5 w-5" />}>
              {nextLabel ?? `${editLine ? 'Salva modifiche' : 'Aggiungi al carrello'} · ${formatPrice(api.price.total)} + IVA`}
            </Button>
          </div>
        </div>
      </div>

      <div className="glass glass-light fixed inset-x-2 bottom-2 z-30 rounded-[1.5rem] p-3 pb-safe lg:hidden">
        <div className="container flex items-center gap-3 px-0">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-ink-500">{api.qty} {api.qty === 1 ? 'capo' : 'capi'}</p>
            <p className="text-lg font-bold leading-tight">{formatPrice(api.price.total)} <span className="text-xs font-normal text-ink-500">+ IVA</span></p>
          </div>
          <Button size="lg" loading={submitting} onClick={submit} icon={nextLabel ? <ArrowRight className="h-5 w-5" /> : <ShoppingBag className="h-5 w-5" />}>
            {nextLabel ?? (editLine ? 'Salva' : 'Aggiungi')}
          </Button>
        </div>
      </div>
    </div>
  )
}

export default function ConfiguratorPage() {
  const { slug = '' } = useParams()
  const [params] = useSearchParams()
  const cart = useCart()
  const { data: product, loading, error } = useQuery(`product:${slug}`, () => getProductBySlug(slug))
  const lineId = params.get('riga')
  const editLine = useMemo(() => {
    const l = lineId ? cart.lines.find((x) => x.id === lineId) : null
    return l ? { id: l.id, configuration: l.configuration, quantity: l.quantity } : null
  }, [lineId, cart.lines])

  useMeta({ title: product ? `Personalizza ${product.name}` : 'Configuratore', noindex: !!lineId })

  if (loading || (lineId && cart.loading)) return <PageLoader />
  if (error || !product) {
    return (
      <div className="container py-16">
        <EmptyState title="Prodotto non trovato" description="Il prodotto potrebbe non essere più disponibile." action={<ButtonLink to="/catalogo">Vai al catalogo</ButtonLink>} />
      </div>
    )
  }
  return <Configurator key={editLine?.id ?? 'new'} product={product} editLine={editLine} initialVariantId={params.get('colore')} />
}
