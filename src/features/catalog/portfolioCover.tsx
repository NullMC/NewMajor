// Copertina "portfolio": per gli articoli con attributes.cover = 'portfolio' (es. la divisa da
// creare da zero) la scheda e la vetrina mostrano le foto dei progetti pubblicati, ognuna con il
// commento del progetto presentato come una recensione.

import { Quote } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useQuery } from '@/hooks/useQuery'
import type { PortfolioPost, Product, ProductImage } from '@/types/db'
import { listPortfolio } from '@/features/content/api'

export const usesPortfolioCover = (p: Pick<Product, 'attributes'>) => p.attributes?.cover === 'portfolio'

/** Progetti pubblicati da usare come copertina (null se l'articolo non la usa o non ce ne sono). */
export function usePortfolioCover(product: Pick<Product, 'attributes'> | null | undefined): PortfolioPost[] | null {
  const on = !!product && usesPortfolioCover(product)
  const { data } = useQuery(on ? 'portfolio:home' : null, listPortfolio, { staleMs: 5 * 60_000 })
  return on && data?.length ? data : null
}

/** Le foto dei progetti nel formato delle immagini prodotto (id = id del progetto). */
export function portfolioImages(posts: PortfolioPost[]): ProductImage[] {
  return posts.map((p, i): ProductImage => ({
    id: `portfolio-${p.id}`, product_id: '', variant_id: null, storage_path: p.image_path,
    alt: p.image_alt || `Divise ${p.team_name}`, is_primary: i === 0, sort_order: i, width: null, height: null,
  }))
}

export const postOf = (posts: PortfolioPost[] | null, imageId: string | undefined) =>
  posts?.find((p) => `portfolio-${p.id}` === imageId) ?? null

/**
 * Scheda in stile recensione: virgolette, commento (troncato salvo `expanded`), squadra e titolo.
 * `tone` dark = sopra le foto della scheda catalogo, light = vetrina della pagina prodotto.
 */
export function ReviewCard({ post, lines = 3, expanded, onToggle, tone = 'light', className }: {
  post: PortfolioPost
  lines?: 2 | 3 | 4
  expanded?: boolean
  onToggle?: () => void
  tone?: 'light' | 'dark'
  className?: string
}) {
  const caption = post.caption?.trim()
  const clamp = expanded ? '' : lines === 2 ? 'line-clamp-2' : lines === 4 ? 'line-clamp-4' : 'line-clamp-3'
  const long = !!caption && caption.length > (lines === 2 ? 70 : 120)
  const body = (
    <>
      <Quote aria-hidden className={cn('h-5 w-5 shrink-0 -scale-x-100', tone === 'dark' ? 'fill-gold-400 text-gold-400' : 'fill-gold-500 text-gold-500')} />
      {caption && <p className={cn('mt-1.5 whitespace-pre-line text-left leading-snug', clamp, expanded && 'max-h-60 overflow-y-auto pr-1')}>{caption}</p>}
      <p className={cn('mt-2 text-left font-semibold', tone === 'dark' ? 'text-white' : 'text-ink-950')}>
        {post.team_name}
        {post.title && <span className={cn('font-normal', tone === 'dark' ? 'text-white/60' : 'text-ink-500')}> · {post.title}</span>}
      </p>
      {onToggle && long && <span className={cn('mt-1 block text-left text-2xs font-semibold underline underline-offset-2', tone === 'dark' ? 'text-white/70' : 'text-ink-600')}>{expanded ? 'Mostra meno' : 'Leggi tutto'}</span>}
    </>
  )
  const cls = cn(
    'block w-full rounded-2xl p-3 text-xs shadow-[0_18px_40px_-18px_rgba(8,8,10,.55)] sm:p-3.5 sm:text-[13px]',
    tone === 'dark' ? 'glass glass-dark text-white/85' : 'glass glass-light text-ink-700',
    className,
  )
  return onToggle && long ? (
    <button type="button" onClick={onToggle} onPointerDown={(e) => e.stopPropagation()} aria-expanded={expanded} className={cls}>{body}</button>
  ) : (
    <div className={cls}>{body}</div>
  )
}
