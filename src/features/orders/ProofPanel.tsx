import { useEffect, useState } from 'react'
import { Check, FileText, MessageSquareWarning, Upload } from 'lucide-react'
import type { OrderProof } from '@/types/db'
import { errorMessage } from '@/lib/errors'
import { formatDateTime } from '@/lib/format'
import { signedUrl } from '@/lib/storage'
import { invalidate, useQuery } from '@/hooks/useQuery'
import { Badge, Card, CardHeader } from '@/components/ui/Display'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Overlay'
import { Field, Input, Textarea } from '@/components/ui/Form'
import { useUi } from '@/components/ui/Toast'
import { adminAddProof, adminRecordProofDecision, listProofs, PROOF_ACCEPT, PROOFS_BUCKET, respondToProof, type OrderDetail } from './api'

const STATUS: Record<OrderProof['status'], { label: string; tone: 'gold' | 'success' | 'warning' }> = {
  pending: { label: 'Da approvare', tone: 'gold' },
  approved: { label: 'Approvata', tone: 'success' },
  changes_requested: { label: 'Modifiche richieste', tone: 'warning' },
}

function ProofFile({ proof }: { proof: OrderProof }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (proof.file_path) void signedUrl(PROOFS_BUCKET, proof.file_path).then(setUrl)
  }, [proof.file_path])
  if (!proof.file_path) return null
  if (proof.mime === 'application/pdf') {
    return (
      <a href={url ?? undefined} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-xl border border-ink-200 px-3 py-2 text-sm font-semibold hover:border-ink-900">
        <FileText className="h-4 w-4" aria-hidden /> Apri la bozza (PDF)
      </a>
    )
  }
  return (
    <a href={url ?? undefined} target="_blank" rel="noopener noreferrer" className="block max-w-md overflow-hidden rounded-xl border border-ink-200 bg-ink-50" aria-label="Apri la bozza a schermo intero">
      {url ? <img src={url} alt={`Bozza grafica ${proof.file_name ?? ''}`} className="max-h-[28rem] w-full object-contain" /> : <div className="h-48" />}
    </a>
  )
}

/**
 * Bozza grafica da approvare. Cliente: approva (l'ordine è confermato) o chiede modifiche.
 * Admin: carica una nuova bozza o registra la risposta ricevuta fuori dal sito (WhatsApp, email, telefono).
 */
export function ProofPanel({ order, admin = false, onChanged }: { order: OrderDetail; admin?: boolean; onChanged: () => void }) {
  const { toast, confirm } = useUi()
  const key = `order-proofs:${order.id}`
  const { data: proofs, reload } = useQuery(key, () => listProofs(order.id))
  const [busy, setBusy] = useState(false)
  const [changesOpen, setChangesOpen] = useState(false)
  const [note, setNote] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [adminNote, setAdminNote] = useState('')
  const [outside, setOutside] = useState<null | 'approved' | 'changes'>(null)

  const status = order.order_statuses
  const open = !status.is_final && !status.is_cancelled
  const pending = (proofs ?? []).find((p) => p.status === 'pending') ?? null

  const done = async (msg: string) => {
    invalidate(key)
    invalidate('orders:')
    invalidate('admin:orders')
    await reload()
    onChanged()
    toast(msg)
  }
  const run = async (fn: () => Promise<void>, msg: string) => {
    setBusy(true)
    try {
      await fn()
      await done(msg)
      return true
    } catch (e) {
      toast(errorMessage(e), 'error')
      return false
    } finally {
      setBusy(false)
    }
  }

  const approve = async () => {
    if (!pending) return
    if (!(await confirm({ title: 'Approvare la bozza?', message: 'Con l’approvazione l’ordine è confermato e passa in lavorazione.', confirmLabel: 'Approva' }))) return
    await run(() => respondToProof(pending.id, true, ''), 'Bozza approvata: ordine confermato')
  }
  const askChanges = async () => {
    if (!pending) return
    if (await run(() => respondToProof(pending.id, false, note.trim()), 'Richiesta di modifiche inviata')) {
      setChangesOpen(false)
      setNote('')
    }
  }
  const upload = async () => {
    if (!file) return
    if (await run(() => adminAddProof(order, file, adminNote.trim()), 'Bozza inviata al cliente')) {
      setFile(null)
      setAdminNote('')
    }
  }
  const recordOutside = async () => {
    if (!outside) return
    if (await run(() => adminRecordProofDecision(order.id, outside === 'approved', note.trim()), outside === 'approved' ? 'Approvazione registrata: ordine confermato' : 'Richiesta di modifiche registrata')) {
      setOutside(null)
      setNote('')
    }
  }

  if (!admin && !proofs?.length && !open) return null

  return (
    <Card>
      <CardHeader
        title="Bozza grafica"
        description={admin
          ? 'Carica la bozza da far approvare al cliente, oppure registra l’approvazione ricevuta su WhatsApp, email o telefono.'
          : 'Prima della produzione ti inviamo la bozza grafica: approvala per confermare l’ordine, oppure chiedi le modifiche.'}
      />
      <div className="space-y-5 p-5">
        {!proofs?.length && !admin && (
          <p className="text-sm text-ink-600">Stiamo preparando la bozza grafica: la troverai qui. Puoi anche approvarla rispondendo al messaggio WhatsApp o email con cui te la inviamo.</p>
        )}

        {(proofs ?? []).map((p, i) => (
          <div key={p.id} className={i > 0 ? 'border-t border-ink-100 pt-5' : undefined}>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>
              <span className="text-xs text-ink-500">Inviata il {formatDateTime(p.created_at)}</span>
              {p.decided_at && <span className="text-xs text-ink-500">· decisione del {formatDateTime(p.decided_at)}{p.decided_via === 'admin' ? ' (registrata dallo staff)' : ''}</span>}
            </div>
            {p.admin_note && <p className="mt-2 text-sm text-ink-700">{p.admin_note}</p>}
            <div className="mt-3"><ProofFile proof={p} /></div>
            {p.customer_note && <p className="mt-2 rounded-lg bg-ink-50 p-2 text-sm text-ink-700"><span className="font-medium">Nota: </span>{p.customer_note}</p>}
          </div>
        ))}

        {!admin && pending && open && (
          <div className="flex flex-wrap gap-2 border-t border-ink-100 pt-4">
            <Button loading={busy} icon={<Check className="h-4 w-4" />} onClick={approve}>Approva la bozza</Button>
            <Button variant="secondary" disabled={busy} icon={<MessageSquareWarning className="h-4 w-4" />} onClick={() => setChangesOpen(true)}>Chiedi modifiche</Button>
          </div>
        )}

        {admin && open && (
          <div className="space-y-4 border-t border-ink-100 pt-4">
            <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
              <Field label="Nuova bozza (PDF, PNG, JPG o WebP, max 25 MB)">
                <Input type="file" accept={PROOF_ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </Field>
              <Button loading={busy} disabled={!file} icon={<Upload className="h-4 w-4" />} onClick={upload}>Invia al cliente</Button>
            </div>
            <Field label="Messaggio per il cliente (facoltativo)">
              <Textarea rows={2} maxLength={2000} value={adminNote} onChange={(e) => setAdminNote(e.target.value)} placeholder="Es. controlla nomi e numeri prima di approvare" />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => { setNote(''); setOutside('approved') }}>Approvata dal cliente fuori dal sito</Button>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => { setNote(''); setOutside('changes') }}>Modifiche chieste fuori dal sito</Button>
            </div>
          </div>
        )}
      </div>

      <Modal
        open={changesOpen}
        onClose={() => setChangesOpen(false)}
        title="Chiedi modifiche alla bozza"
        description="Descrivi cosa cambiare: ti invieremo una nuova bozza da approvare."
        footer={<><Button variant="secondary" onClick={() => setChangesOpen(false)}>Annulla</Button><Button loading={busy} disabled={!note.trim()} onClick={askChanges}>Invia richiesta</Button></>}
      >
        <Textarea rows={4} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Es. il numero 10 va in bianco, il nome è ROSSI non ROSI…" aria-label="Modifiche richieste" />
      </Modal>

      <Modal
        open={!!outside}
        onClose={() => setOutside(null)}
        title={outside === 'approved' ? 'Bozza approvata fuori dal sito' : 'Modifiche chieste fuori dal sito'}
        description={outside === 'approved'
          ? 'Registra l’approvazione ricevuta su WhatsApp, email o telefono: l’ordine passa a “Confermato” e il cliente riceve la notifica.'
          : 'Registra le modifiche chieste dal cliente: poi carica la nuova bozza.'}
        footer={<><Button variant="secondary" onClick={() => setOutside(null)}>Annulla</Button><Button loading={busy} onClick={recordOutside}>Registra</Button></>}
      >
        <Textarea rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Es. approvata su WhatsApp il 18/12 alle 10:30" aria-label="Nota" />
      </Modal>
    </Card>
  )
}
