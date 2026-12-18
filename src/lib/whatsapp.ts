/** Link WhatsApp (wa.me) da un numero scritto liberamente; senza prefisso internazionale si assume +39. */
export function whatsappLink(number: string | null | undefined, text?: string): string | null {
  if (!number?.trim()) return null
  let digits = number.replace(/\D/g, '')
  if (number.trim().startsWith('00')) digits = digits.slice(2)
  else if (!number.trim().startsWith('+') && digits.length <= 10) digits = `39${digits}`
  if (digits.length < 8) return null
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`
}
