import { useEffect } from 'react'
import { isRouteErrorResponse, useLocation, useRouteError } from 'react-router-dom'
import { RefreshCw } from 'lucide-react'
import { Button, ButtonLink } from '@/components/ui/Button'
import { Logo } from '@/components/layout/Logo'
import { isChunkLoadError } from '@/lib/chunks'

/**
 * Pagina d'errore delle rotte (errorElement). Sostituisce la schermata predefinita di
 * React Router: spiega cosa è successo in italiano e offre come uscire.
 * - `home`: dove riporta il pulsante secondario (sito o backoffice);
 * - `standalone`: senza intestazione e piè di pagina intorno (errore nel layout stesso).
 */
export function RouteError({ home = '/', standalone = false }: { home?: string; standalone?: boolean }) {
  const error = useRouteError()
  const { pathname } = useLocation()
  useEffect(() => { console.error(error) }, [error])

  const notFound = isRouteErrorResponse(error) && error.status === 404
  const chunk = isChunkLoadError(error)
  const title = notFound ? 'Pagina non trovata' : chunk ? 'La pagina non si è caricata' : 'Si è verificato un errore'
  const text = notFound
    ? 'La pagina che cerchi non esiste o è stata spostata.'
    : chunk
      ? 'Il sito è stato aggiornato o la connessione si è interrotta. Ricarica la pagina per continuare: il carrello e i dati salvati restano.'
      : 'Qualcosa non ha funzionato mentre mostravamo questa pagina. Riprova: se il problema continua, contattaci.'
  const detail = import.meta.env.DEV && !notFound && error ? String((error as Error)?.stack ?? (error as Error)?.message ?? error) : null

  const body = (
    <div className="container flex min-h-[60vh] flex-col items-center justify-center py-16 text-center" role="alert">
      <h1 className="text-2xl font-bold">{title}</h1>
      <p className="mt-2 max-w-md text-ink-500">{text}</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        {!notFound && (
          <Button icon={<RefreshCw className="h-4 w-4" aria-hidden />} onClick={() => window.location.reload()}>Ricarica la pagina</Button>
        )}
        {pathname !== home && <ButtonLink to={home} variant={notFound ? 'primary' : 'secondary'} reloadDocument={!notFound}>{home === '/' ? 'Torna alla home' : 'Torna alla dashboard'}</ButtonLink>}
      </div>
      {detail && <pre className="mt-8 max-h-60 max-w-full overflow-auto rounded-xl bg-ink-100 p-4 text-left text-xs text-ink-600">{detail}</pre>}
    </div>
  )

  if (!standalone) return body
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="container py-5">
        <Logo />
      </header>
      <main className="flex-1">{body}</main>
    </div>
  )
}
