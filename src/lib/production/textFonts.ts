// File dei caratteri di nomi, numeri e testi (gli stessi dell'anteprima, da @fontsource-variable)
// per i contorni vettoriali del file di produzione. Caricati una volta, solo quando servono.

import archivoLatin from '@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2?url'
import archivoLatinExt from '@fontsource-variable/archivo/files/archivo-latin-ext-wdth-normal.woff2?url'
import interLatin from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url'
import interLatinExt from '@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2?url'
import { parseTextFonts, type TextFonts } from './vectorText'

let fonts: Promise<TextFonts> | null = null

export function loadTextFonts(): Promise<TextFonts> {
  fonts ??= (async () => {
    const get = async (url: string) => {
      const res = await fetch(url)
      if (!res.ok) throw new Error(`Carattere non disponibile (${res.status}).`)
      return new Uint8Array(await res.arrayBuffer())
    }
    const [a, b, c, d] = await Promise.all([archivoLatin, archivoLatinExt, interLatin, interLatinExt].map(get))
    return parseTextFonts({ archivo: [a, b], inter: [c, d] })
  })()
  fonts.catch(() => { fonts = null })
  return fonts
}
