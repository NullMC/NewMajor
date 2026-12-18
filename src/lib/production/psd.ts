// Scrittura di file Photoshop (PSD) a livelli: RGB 8 bit, livelli raster con trasparenza, gruppi
// (cartelle) annidati, nomi Unicode, risoluzione in dpi (scala reale) e immagine composita.
// Compressione RLE (PackBits) riga per riga, come Photoshop. Funzione pura (testata in
// tests/patterns.test.ts con un lettore minimo); il disegno dei pezzi è in psdPieces.ts.
//
// Riferimento: Adobe Photoshop File Formats Specification (header, image resources 1005,
// layer and mask information, additional layer information 'luni' e 'lsct').

export interface PsdLayer {
  type: 'layer'
  name: string
  /** Posizione e misure in px nel documento. */
  left: number
  top: number
  width: number
  height: number
  /** Pixel RGBA (width × height × 4), non premoltiplicati; oppure già compressi (`compressLayer`). */
  rgba?: Uint8ClampedArray | Uint8Array
  encoded?: EncodedChannel[]
  hidden?: boolean
}

export interface EncodedChannel { id: number; counts: Uint8Array; rows: Uint8Array[]; size: number }

export interface PsdGroup {
  type: 'group'
  name: string
  /** Dall'alto verso il basso, come nel pannello Livelli. */
  children: PsdNode[]
  hidden?: boolean
  /** Cartella aperta nel pannello Livelli. */
  open?: boolean
}

export type PsdNode = PsdLayer | PsdGroup

export interface PsdDocument {
  width: number
  height: number
  /** Risoluzione (pixel per pollice). */
  dpi: number
  /** Livelli dall'alto verso il basso, come nel pannello Livelli. */
  nodes: PsdNode[]
  /** Immagine composita RGBA (width × height × 4) appiattita su bianco nel file, o già compressa (`compressComposite`). */
  composite: Uint8ClampedArray | Uint8Array | EncodedChannel[]
}

/** Scrittura a pezzi: il file finale si compone in un Blob senza copiare tutto in un unico array. */
class Out {
  parts: Uint8Array[] = []
  length = 0
  private buf = new Uint8Array(4096)
  private pos = 0
  private flush() {
    if (this.pos) { this.parts.push(this.buf.slice(0, this.pos)); this.pos = 0 }
  }
  private room(n: number) {
    if (this.pos + n > this.buf.length) {
      this.flush()
      if (n > this.buf.length) this.buf = new Uint8Array(n)
    }
  }
  u8(v: number) { this.room(1); this.buf[this.pos++] = v & 255; this.length++ }
  u16(v: number) { this.room(2); this.buf[this.pos++] = (v >> 8) & 255; this.buf[this.pos++] = v & 255; this.length += 2 }
  i16(v: number) { this.u16(v < 0 ? v + 0x10000 : v) }
  u32(v: number) { this.room(4); const b = this.buf; b[this.pos++] = (v >>> 24) & 255; b[this.pos++] = (v >>> 16) & 255; b[this.pos++] = (v >>> 8) & 255; b[this.pos++] = v & 255; this.length += 4 }
  i32(v: number) { this.u32(v >>> 0) }
  ascii(s: string) { for (let i = 0; i < s.length; i++) this.u8(s.charCodeAt(i)) }
  bytes(b: Uint8Array) {
    if (b.length > 2048) { this.flush(); this.parts.push(b); this.length += b.length; return }
    this.room(b.length); this.buf.set(b, this.pos); this.pos += b.length; this.length += b.length
  }
  zeros(n: number) { for (let i = 0; i < n; i++) this.u8(0) }
  done(): Uint8Array[] { this.flush(); return this.parts }
}

/** PackBits di una riga (run di byte uguali e tratti letterali, al massimo 128 byte ciascuno). */
export function packBits(src: Uint8Array): Uint8Array {
  const n = src.length
  const out = new Uint8Array(n + Math.ceil(n / 128) + 1)
  let o = 0, i = 0
  while (i < n) {
    let run = 1
    while (i + run < n && run < 128 && src[i + run] === src[i]) run++
    if (run >= 3 || (run === 2 && i + 2 >= n)) {
      out[o++] = (257 - run) & 255
      out[o++] = src[i]
      i += run
      continue
    }
    // tratto letterale fino al prossimo run di almeno 3 byte
    const start = i
    while (i < n && i - start < 128) {
      if (i + 2 < n && src[i] === src[i + 1] && src[i] === src[i + 2]) break
      i++
    }
    if (i === start) i++
    out[o++] = i - start - 1
    out.set(src.subarray(start, i), o)
    o += i - start
  }
  return out.slice(0, o)
}

/** Decodifica PackBits (per i test). */
export function unpackBits(src: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size)
  let i = 0, o = 0
  while (i < src.length && o < size) {
    const h = src[i++]
    if (h < 128) { out.set(src.subarray(i, i + h + 1), o); o += h + 1; i += h + 1 }
    else if (h > 128) { out.fill(src[i++], o, o + 257 - h); o += 257 - h }
  }
  return out
}

/** Un canale (offset 0..3 in RGBA, o -1 = bianco sotto per la composita) compresso in RLE riga per riga. */
function encodeChannel(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, ch: number, flattenWhite = false) {
  const counts = new Uint8Array(h * 2)
  const rows: Uint8Array[] = []
  const row = new Uint8Array(w)
  let size = 0
  for (let y = 0; y < h; y++) {
    const base = y * w * 4
    if (flattenWhite) {
      for (let x = 0; x < w; x++) {
        const a = rgba[base + x * 4 + 3]
        row[x] = Math.round((rgba[base + x * 4 + ch] * a + 255 * (255 - a)) / 255)
      }
    } else for (let x = 0; x < w; x++) row[x] = rgba[base + x * 4 + ch]
    const p = packBits(row)
    counts[y * 2] = p.length >> 8
    counts[y * 2 + 1] = p.length & 255
    rows.push(p)
    size += p.length
  }
  return { counts, rows, size }
}

/** Nome Pascal (ASCII, al massimo 255 caratteri) con lunghezza totale multipla di 4. */
function pascal(out: Out, name: string) {
  const ascii = name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '?').slice(0, 255)
  out.u8(ascii.length)
  out.ascii(ascii)
  out.zeros((4 - ((ascii.length + 1) % 4)) % 4)
}

/** Blocco di informazioni aggiuntive del livello ('8BIM' + chiave + lunghezza + dati, pari a 4 byte). */
function extra(out: Out, key: string, data: Uint8Array) {
  const padded = data.length + ((4 - (data.length % 4)) % 4)
  out.ascii('8BIM'); out.ascii(key); out.u32(padded); out.bytes(data); out.zeros(padded - data.length)
}

function unicodeName(name: string) {
  const d = new Uint8Array(4 + name.length * 2)
  const v = new DataView(d.buffer)
  v.setUint32(0, name.length)
  for (let i = 0; i < name.length; i++) v.setUint16(4 + i * 2, name.charCodeAt(i))
  return d
}

function sectionDivider(type: 1 | 2 | 3) {
  if (type === 3) { const d = new Uint8Array(4); new DataView(d.buffer).setUint32(0, 3); return d }
  const d = new Uint8Array(12)
  const v = new DataView(d.buffer)
  v.setUint32(0, type)
  d.set([56, 66, 73, 77], 4) // '8BIM'
  d.set([112, 97, 115, 115], 8) // 'pass'
  return d
}

/** Livello con i canali già compressi (i pixel RGBA si possono liberare subito). */
export function compressLayer(l: PsdLayer): PsdLayer {
  if (l.encoded || !l.rgba || l.width < 1 || l.height < 1) return l
  const rgba = l.rgba
  return { ...l, rgba: undefined, encoded: ([[-1, 3], [0, 0], [1, 1], [2, 2]] as const).map(([id, off]) => ({ id, ...encodeChannel(rgba, l.width, l.height, off) })) }
}

/** Composita compressa: RGB appiattito su bianco. */
export function compressComposite(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): EncodedChannel[] {
  return [0, 1, 2].map((id) => ({ id, ...encodeChannel(rgba, w, h, id, true) }))
}

/**
 * Riquadro dei pixel non trasparenti (per ritagliare i livelli grandi quasi vuoti); null se il
 * livello è tutto trasparente.
 */
export function alphaBox(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): { left: number; top: number; width: number; height: number } | null {
  let top = -1, bottom = -1, left = w, right = -1
  for (let y = 0; y < h; y++) {
    const base = y * w * 4
    let first = -1, last = -1
    for (let x = 0; x < w; x++) if (rgba[base + x * 4 + 3]) { if (first < 0) first = x; last = x }
    if (first < 0) continue
    if (top < 0) top = y
    bottom = y
    left = Math.min(left, first)
    right = Math.max(right, last)
  }
  return top < 0 ? null : { left, top, width: right - left + 1, height: bottom - top + 1 }
}

/** Ritaglio RGBA di un riquadro. */
export function cropRgba(rgba: Uint8ClampedArray | Uint8Array, w: number, box: { left: number; top: number; width: number; height: number }): Uint8ClampedArray {
  const out = new Uint8ClampedArray(box.width * box.height * 4)
  for (let y = 0; y < box.height; y++) {
    const from = ((box.top + y) * w + box.left) * 4
    out.set(rgba.subarray(from, from + box.width * 4), y * box.width * 4)
  }
  return out
}

interface Record_ {
  name: string
  hidden: boolean
  section?: 1 | 2 | 3
  layer?: PsdLayer
  channels?: EncodedChannel[]
}

/** Livelli in ordine di file: dal basso verso l'alto, con i marcatori di inizio e fine dei gruppi. */
function flatten(nodes: PsdNode[]): Record_[] {
  const out: Record_[] = []
  for (const n of [...nodes].reverse()) {
    if (n.type === 'layer') out.push({ name: n.name, hidden: !!n.hidden, layer: n })
    else {
      out.push({ name: '</Layer group>', hidden: false, section: 3 })
      out.push(...flatten(n.children))
      out.push({ name: n.name, hidden: !!n.hidden, section: n.open === false ? 2 : 1 })
    }
  }
  return out
}

/** File PSD come parti di un Blob (`new Blob(writePsd(doc))`). */
export function writePsd(doc: PsdDocument): Uint8Array[] {
  const { width: W, height: H } = doc
  if (W < 1 || H < 1 || W > 30000 || H > 30000) throw new Error('Misure del documento Photoshop non valide (massimo 30000 px per lato).')
  const records = flatten(doc.nodes)
  // canali dei livelli (alfa, rosso, verde, blu), compressi prima di scrivere le dimensioni
  for (const r of records) {
    const l = r.layer
    if (!l || l.width < 1 || l.height < 1) continue
    r.channels = compressLayer(l).encoded
  }

  const out = new Out()
  // intestazione
  out.ascii('8BPS'); out.u16(1); out.zeros(6); out.u16(3); out.u32(H); out.u32(W); out.u16(8); out.u16(3)
  // dati del modo colore: nessuno
  out.u32(0)
  // risorse: risoluzione (1005), in pixel per pollice
  const res = new Uint8Array(16)
  const rv = new DataView(res.buffer)
  rv.setUint32(0, Math.round(doc.dpi * 65536)); rv.setUint16(4, 1); rv.setUint16(6, 2)
  rv.setUint32(8, Math.round(doc.dpi * 65536)); rv.setUint16(12, 1); rv.setUint16(14, 2)
  out.u32(4 + 2 + 2 + 4 + 16)
  out.ascii('8BIM'); out.u16(1005); out.u16(0); out.u32(16); out.bytes(res)

  // informazioni sui livelli: prima i record, poi i dati dei canali
  const info = new Out()
  info.i16(records.length)
  for (const r of records) {
    const l = r.layer
    const has = !!r.channels
    info.i32(has ? l!.top : 0); info.i32(has ? l!.left : 0); info.i32(has ? l!.top + l!.height : 0); info.i32(has ? l!.left + l!.width : 0)
    info.u16(4)
    for (const id of [-1, 0, 1, 2]) {
      info.i16(id)
      const c = r.channels?.find((x) => x.id === id)
      info.u32(c ? 2 + c.counts.length + c.size : 2)
    }
    info.ascii('8BIM'); info.ascii(r.section === 1 || r.section === 2 ? 'pass' : 'norm')
    info.u8(255) // opacità
    info.u8(0) // clipping
    info.u8((r.hidden ? 2 : 0) | 8 | (r.section ? 16 : 0))
    info.u8(0)
    const ex = new Out()
    ex.u32(0) // maschera
    ex.u32(0) // intervalli di fusione
    pascal(ex, r.name)
    extra(ex, 'luni', unicodeName(r.name))
    if (r.section) extra(ex, 'lsct', sectionDivider(r.section))
    const exParts = ex.done()
    info.u32(ex.length)
    for (const p of exParts) info.bytes(p)
  }
  for (const r of records) {
    for (const id of [-1, 0, 1, 2]) {
      const c = r.channels?.find((x) => x.id === id)
      if (!c) { info.u16(0); continue }
      info.u16(1)
      info.bytes(c.counts)
      for (const row of c.rows) info.bytes(row)
    }
  }
  if (info.length % 2) info.u8(0)
  const infoParts = info.done()
  out.u32(4 + info.length + 4) // sezione livelli e maschere
  out.u32(info.length)
  for (const p of infoParts) out.bytes(p)
  out.u32(0) // maschera globale

  // immagine composita: RGB appiattito su bianco, RLE (prima tutti i conteggi delle righe, poi i dati)
  const comp = Array.isArray(doc.composite) ? doc.composite : compressComposite(doc.composite as Uint8Array, W, H)
  out.u16(1)
  for (const c of comp) out.bytes(c.counts)
  for (const c of comp) for (const row of c.rows) out.bytes(row)
  return out.done()
}
