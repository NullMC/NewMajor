import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Box, Eye, EyeOff, Image as ImageIcon, RotateCcw } from 'lucide-react'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'
import { cn } from '@/lib/cn'
import { Spinner } from '@/components/ui/Spinner'
import type { ConfiguratorApi } from './useConfigurator'
import { supportsWebGL } from './garment/webgl'
import { drawPanelEdges } from './garment/panel'
import type { ModelShape } from '@/types/db'
import { SHAPE_LABEL } from './garment/shapes'
import { PlacementEditor } from './PlacementEditor'
import { areaLabel, zoneLabel } from '@/lib/patterns/placement'
import { findZone } from '@/lib/printing'
import { hasSidePanels } from './garment/sidePanels'

// Un componente lazy che non si è scaricato resta in errore: per riprovare serve un lazy nuovo.
const loadViewer = () => lazy(() => import('./garment/GarmentViewer'))

function FlatPreview({ source, version, label, shape, side }: { source: HTMLCanvasElement; version: number; label: string; shape: ModelShape; side: 'front' | 'back' }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c || !source.width) return
    c.width = source.width
    c.height = source.height
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.drawImage(source, 0, 0)
    // il pannello live non ha l'ombreggiatura del contorno (serve senza per la texture 3D)
    drawPanelEdges(ctx, shape, side, c.width, c.height)
  }, [source, version, shape, side])
  return <canvas ref={ref} role="img" aria-label={label} className="mx-auto h-full max-h-full w-auto max-w-full object-contain drop-shadow-xl" />
}

export function ConfiguratorViewer({ api }: { api: ConfiguratorApi }) {
  const [webgl] = useState(() => supportsWebGL())
  const [mode, setMode] = useState<'3d' | '2d'>(webgl ? '3d' : '2d')
  const [resetToken, setResetToken] = useState(0)
  const [GarmentViewer, setGarmentViewer] = useState(loadViewer)
  const { product, view, setView, sideView, setSideView, frontCanvas, backCanvas, version, shape, guides, setGuides } = api
  // laterali stampabili (zaino): viste dei fianchi, solo nel 3D
  const sides = hasSidePanels(shape) && mode === '3d'

  // con un logo/sponsor selezionato la vista diventa l'editor di posizionamento sul pezzo reale
  const selected = api.elements.find((e) => e.id === api.selectedElement) ?? null
  const placePiece = selected ? api.pieceFor(selected.zone, selected.kitItemId ?? null) : null
  const selectedZone = selected ? findZone(product.print_zones ?? [], selected.zone, selected.kitItemId, selected.slot) : null
  const selectedShape = selected ? api.shapeOf(selected.kitItemId ?? null) : shape

  const seg = (active: boolean) =>
    cn('h-9 rounded-lg px-3 text-xs font-semibold transition-colors', active ? 'bg-ink-900 text-white' : 'text-ink-600 hover:text-ink-900')

  return (
    <div className="relative flex h-full flex-col overflow-hidden rounded-2xl bg-gradient-to-b from-white to-ink-100">
      {product.product_type === 'kit' && product.kit_items.length > 1 && (
        <div className="no-scrollbar flex gap-1 overflow-x-auto p-2" role="group" aria-label="Componente del kit">
          {product.kit_items.map((k) => (
            <button key={k.id} type="button" className={seg(api.activeKitItem === k.id)} onClick={() => api.setActiveKitItem(k.id)} aria-pressed={api.activeKitItem === k.id}>
              {k.label}
            </button>
          ))}
        </div>
      )}

      <div className="relative min-h-0 flex-1">
        {selected && placePiece ? (
          <div className="absolute inset-0 flex flex-col p-3 sm:p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-ink-900">{selectedZone ? areaLabel(selectedZone, selectedShape) : zoneLabel(selected.zone, selectedShape)} <span className="font-normal text-ink-500">· {placePiece.virtual ? 'misure reali in cm' : `pezzo reale, taglia ${placePiece.size}`}</span></p>
              <button type="button" onClick={() => api.setSelectedElement(null)} className="h-8 rounded-lg bg-ink-900 px-3 text-xs font-semibold text-white">Fatto</button>
            </div>
            <div className="min-h-0 flex-1"><PlacementEditor api={api} zone={selected.zone} piece={placePiece} baseColor={api.baseColor} /></div>
          </div>
        ) : mode === '3d' ? (
          <ErrorBoundary
            fallback={(_, reset) => (
              // l'anteprima 3D non parte (file non scaricato, WebGL non disponibile): la configurazione resta
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center" role="alert">
                <p className="text-sm font-semibold text-ink-900">Anteprima 3D non disponibile</p>
                <p className="max-w-xs text-xs text-ink-500">La configurazione non è andata persa. Riprova o passa alla vista piana.</p>
                <div className="flex gap-2">
                  <button type="button" className="h-9 rounded-lg bg-ink-900 px-3 text-xs font-semibold text-white" onClick={() => { setGarmentViewer(loadViewer); reset() }}>Riprova</button>
                  <button type="button" className="h-9 rounded-lg bg-ink-100 px-3 text-xs font-semibold text-ink-700" onClick={() => { setMode('2d'); reset() }}>Vista piana</button>
                </div>
              </div>
            )}
          >
            <Suspense fallback={<div className="flex h-full items-center justify-center text-ink-400"><Spinner label="Caricamento anteprima 3D" /></div>}>
              <GarmentViewer shape={shape} front={frontCanvas} back={backCanvas} version={version} view={view} turn={sides ? sideView : null} baseColor={api.baseColor} sleeves={api.sleeveCanvases} pieces={api.pieceSet} trimColor={api.trimColor} resetToken={resetToken} className="!absolute inset-0 touch-none" />
            </Suspense>
          </ErrorBoundary>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center p-6">
            <FlatPreview
              source={view === 'front' ? frontCanvas : backCanvas}
              shape={shape}
              side={view}
              version={version}
              label={`Anteprima ${view === 'front' ? 'fronte' : 'retro'} — ${SHAPE_LABEL[shape]}`}
            />
          </div>
        )}
        {!selected && mode === '3d' && (
          <p className="pointer-events-none absolute bottom-2 left-0 right-0 text-center text-2xs text-ink-400">
            Trascina per ruotare · pizzica o scorri per lo zoom
          </p>
        )}
      </div>

      <div className="glass glass-light flex flex-wrap items-center justify-between gap-2 !rounded-none p-2">
        <div className="flex rounded-xl bg-ink-100 p-0.5" role="group" aria-label="Lato visualizzato">
          <button type="button" className={seg(view === 'front' && !(sides && sideView))} aria-pressed={view === 'front' && !(sides && sideView)} onClick={() => setView('front')}>Fronte</button>
          <button type="button" className={seg(view === 'back' && !(sides && sideView))} aria-pressed={view === 'back' && !(sides && sideView)} onClick={() => setView('back')}>Retro</button>
          {sides && (['sleeve_right', 'sleeve_left'] as const).map((z) => (
            <button key={z} type="button" className={seg(sideView === z)} aria-pressed={sideView === z} onClick={() => setSideView(z)}
              aria-label={zoneLabel(z, shape)} title={zoneLabel(z, shape)}>
              {z === 'sleeve_right' ? 'Lato sx' : 'Lato dx'}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setGuides(!guides)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-ink-600 hover:bg-ink-100"
            aria-pressed={guides}
          >
            {guides ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            <span className="hidden sm:inline">Aree</span>
          </button>
          {mode === '3d' && (
            <button type="button" onClick={() => setResetToken((t) => t + 1)} className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-600 hover:bg-ink-100" aria-label="Ripristina vista">
              <RotateCcw className="h-4 w-4" />
            </button>
          )}
          {webgl && (
            <div className="flex rounded-xl bg-ink-100 p-0.5" role="group" aria-label="Modalità anteprima">
              <button type="button" className={seg(mode === '3d')} aria-pressed={mode === '3d'} onClick={() => setMode('3d')}>
                <Box className="h-4 w-4 sm:hidden" aria-hidden /><span className="hidden sm:inline">3D</span><span className="sr-only sm:hidden">Vista 3D</span>
              </button>
              <button type="button" className={seg(mode === '2d')} aria-pressed={mode === '2d'} onClick={() => setMode('2d')}>
                <ImageIcon className="h-4 w-4 sm:hidden" aria-hidden /><span className="hidden sm:inline">2D</span><span className="sr-only sm:hidden">Vista piana</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
