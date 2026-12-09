import { Component, type ErrorInfo, type ReactNode } from 'react'

/**
 * Isola un pezzo di pagina che può fallire (anteprima 3D, moduli caricati a richiesta):
 * se va in errore mostra `fallback` al suo posto e il resto della pagina, compreso lo
 * stato di quello che l'utente sta facendo, resta com'è. `reset` riprova.
 */
export class ErrorBoundary extends Component<
  { fallback: (error: Error, reset: () => void) => ReactNode; children: ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack)
  }

  reset = () => this.setState({ error: null })

  render() {
    return this.state.error ? this.props.fallback(this.state.error, this.reset) : this.props.children
  }
}
