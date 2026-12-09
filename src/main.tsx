import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@/styles/index.css'
import { App } from '@/app/App'
import { AuthProvider } from '@/features/auth/AuthProvider'
import { CartProvider } from '@/features/cart/CartProvider'
import { SettingsProvider } from '@/features/settings/SettingsProvider'
import { UiProvider } from '@/components/ui/Toast'
import { reloadForChunkError } from '@/lib/chunks'

// Un file precaricato da Vite non si scarica (di solito un rilascio nuovo con la scheda
// aperta): ricarica una volta invece di lasciare la pagina a metà.
window.addEventListener('vite:preloadError', (event) => {
  if (reloadForChunkError()) event.preventDefault()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <UiProvider>
      <AuthProvider>
        <SettingsProvider>
          <CartProvider>
            <App />
          </CartProvider>
        </SettingsProvider>
      </AuthProvider>
    </UiProvider>
  </StrictMode>,
)
