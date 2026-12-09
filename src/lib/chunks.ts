// Moduli caricati a richiesta (pagine, anteprima 3D, librerie dei file di stampa) che il
// browser non riesce a scaricare: succede quando il server di sviluppo si è fermato o
// riavviato, quando la connessione cade, e in produzione quando un nuovo rilascio ha
// sostituito i file con la scheda ancora aperta (i nomi dei file cambiano a ogni build).
// In tutti questi casi basta ricaricare la pagina: carrello, sessione e bozze salvate
// restano, perché vivono nel database o nell'archivio del browser.

const KEY = 'nm.chunk-reload'
const WINDOW_MS = 30_000

export function isChunkLoadError(err: unknown): boolean {
  const msg = typeof err === 'string' ? err : (err as { message?: string } | null)?.message ?? ''
  const name = (err as { name?: string } | null)?.name ?? ''
  return (
    name === 'ChunkLoadError' ||
    /error loading dynamically imported module|Failed to fetch dynamically imported module|Importing a module script failed|Unable to preload CSS|Loading (CSS )?chunk [\w-]+ failed|Outdated Optimize Dep/i.test(msg)
  )
}

/**
 * Ricarica la pagina una sola volta ogni 30 secondi. Restituisce false se una ricarica
 * è già stata tentata da poco: il modulo manca davvero (server spento, rete assente) e
 * ricaricare di nuovo creerebbe un ciclo, quindi decide la pagina d'errore.
 */
export function reloadForChunkError(): boolean {
  try {
    const last = Number(sessionStorage.getItem(KEY) ?? 0)
    if (Date.now() - last < WINDOW_MS) return false
    sessionStorage.setItem(KEY, String(Date.now()))
  } catch {
    return false
  }
  window.location.reload()
  return true
}

/** Import di una pagina: se il file non si scarica ricarica una volta, poi lascia l'errore alla pagina d'errore. */
export function retryImport<T>(factory: () => Promise<T>): () => Promise<T> {
  return () =>
    factory().catch((err: unknown) => {
      if (isChunkLoadError(err) && reloadForChunkError()) return new Promise<T>(() => undefined) // la pagina si sta ricaricando
      throw err
    })
}
