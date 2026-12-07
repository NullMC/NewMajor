// Legge il foglio del catalogo ("ARTICOLI PER WEB.xlsx") e scrive scripts/catalog/data/catalog.json,
// la fonte da cui apply.mjs genera i dati del sito. Nessuna dipendenza nuova: l'xlsx è uno zip di XML.
//
// Struttura del foglio: ogni articolo parte dalla riga con il nome (colonna A); le righe sotto
// aggiungono categorie (C), tecniche di personalizzazione (H), pezzi di descrizione (I) e colori
// (K, con foto J e disponibilità E). Una foto senza colore è un'altra vista del colore precedente
// (o, se nessun colore è ancora comparso, una foto generale dell'articolo).
//
// Uso: node scripts/catalog/import_xlsx.mjs "<percorso>/ARTICOLI PER WEB.xlsx"
import fs from 'node:fs'
import path from 'node:path'
import JSZip from 'jszip'

const [input] = process.argv.slice(2)
if (!input) throw new Error('Uso: node scripts/catalog/import_xlsx.mjs <file.xlsx>')
const out = path.join(import.meta.dirname, 'data', 'catalog.json')

const zip = await JSZip.loadAsync(fs.readFileSync(input))
const dec = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
const texts = (xml) => [...xml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => dec(t[1])).join('')
const shared = [...(await zip.file('xl/sharedStrings.xml').async('string')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]))
const sheet = await zip.file('xl/worksheets/sheet1.xml').async('string')

/** Righe del foglio: numero di riga → { colonna: testo } */
const rows = []
for (const r of sheet.matchAll(/<row [^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
  const cells = {}
  for (const c of r[2].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const type = /t="(\w+)"/.exec(c[2])?.[1]
    const v = /<v>([\s\S]*?)<\/v>/.exec(c[3] ?? '')?.[1]
    const val = type === 's' ? shared[+v] : type === 'inlineStr' ? texts(c[3] ?? '') : v
    const clean = val?.replace(/\s+/g, ' ').trim()
    if (clean) cells[c[1]] = clean
  }
  if (Object.keys(cells).length) rows.push({ n: +r[1], c: cells })
}

// Righe che nel foglio stanno sopra il nome dell'articolo a cui appartengono (blocco JHK)
const OWNER = { 375: 'SWRA290', 376: 'SWRA290', 388: 'SWRAKNG', 404: 'SWUAHOOD' }

const TYPE = {
  felpa: 'felpa', pantalone: 'pantalone', 't-shirt': 't-shirt', pantaloncino: 'pantaloncino',
  'panta gonna': 'pantagonna', leggins: 'leggings', polo: 'polo', giubbotot: 'giubbotto', giubbotto: 'giubbotto',
  giubbino: 'giubbotto', 'k-way': 'k-way', maglia: 'maglia', zaino: 'zaino', calza: 'calza', completo: 'completo',
}
const SPORT = { 'volley allenamento': 'volley' }
// Refusi nei nomi dei colori
const COLOR_FIX = { 'bianco eosso': 'bianco/rosso', 'bhianco blu': 'bianco/blu', 'erde bianco': 'verde/bianco', navy: 'blu navy', 'blu navi': 'blu navy', "bordo'": 'bordò', 'grigio m': 'grigio melange', kaky: 'kaki' }

const BASE_COLORS = new Set(['bianco', 'rosso', 'azzurro', 'blu', 'verde', 'nero', 'giallo', 'arancio', 'fucsia', 'fuxia', 'celeste', 'grigio'])

const items = []
const byName = new Map()
let cur = null
for (const { n, c } of rows.filter((r) => r.n > 2)) {
  if (c.A) {
    cur = byName.get(c.A) ?? { code: c.A, row: n, rawType: null, sub: [], categories: [], sale: null, sizes: null, kids: null, techniques: [], description: [], brand: null, price: null, colors: [], images: [] }
    byName.set(c.A, cur)
    if (!items.includes(cur)) items.push(cur)
  }
  const it = OWNER[n] ? (byName.get(OWNER[n]) ?? (() => {
    const p = { code: OWNER[n], row: n, rawType: null, sub: [], categories: [], sale: null, sizes: null, kids: null, techniques: [], description: [], brand: null, price: null, colors: [], images: [] }
    byName.set(OWNER[n], p); items.push(p); return p
  })()) : cur
  if (!it) continue
  if (c.B) { if (!it.rawType) it.rawType = c.B.toLowerCase(); else it.sub.push(c.B.toLowerCase()) }
  if (c.C) it.categories.push(c.C.toLowerCase())
  if (c.D && !it.sale) it.sale = c.D
  if (c.F && !it.sizes) it.sizes = c.F
  if (c.G && !it.kids) it.kids = c.G
  if (c.H) it.techniques.push(c.H.toLowerCase())
  if (c.I) it.description.push(c.I)
  if (c.L && !it.brand) it.brand = c.L.toUpperCase()
  if (c.M && it.price == null) it.price = Number(c.M.replace(',', '.'))
  if (c.K) {
    let name = c.K.toLowerCase().replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ').trim()
    name = COLOR_FIX[name] ?? name
    // bicolori scritti con lo spazio ("bianco azzurro") → "bianco/azzurro"
    const words = name.split(' ')
    if (words.length === 2 && words.every((w) => BASE_COLORS.has(w))) name = words.join('/')
    it.colors.push({ name, availability: c.E ?? null, images: c.J ? [c.J] : [] })
  } else if (c.J) {
    const last = it.colors[it.colors.length - 1]
    if (last) last.images.push(c.J)
    else it.images.push(c.J)
  }
}

const sizeList = (s) => {
  if (!s) return []
  const ADULT = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL']
  const m = /^(xs|s|m)\s*[/ ]\s*(xl|2xl|3xl)$/i.exec(s.trim())
  if (m) {
    const to = m[2].toUpperCase().replace('2XL', 'XXL')
    return ADULT.slice(ADULT.indexOf(m[1].toUpperCase()), ADULT.indexOf(to) + 1)
  }
  return s.split(/\s+/).filter(Boolean)
}
const kidList = (s) => (s ? s.split(/\s+/).filter(Boolean).map((k) => `${k} anni`) : [])
const slugify = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const AVAIL = { 'in stock': 'in_stock', 'disp.brand': 'on_request' }
const TECH = { ricamo: 'embroidery', dtf: 'dtf', serigrafia: 'screen', sublimazione: 'sublimation' }

const products = items.map((it) => {
  const type = TYPE[it.rawType?.trim()] ?? it.rawType?.trim()
  const desc = it.description.join(' ').replace(/\s+/g, ' ').replace(/\s+\./g, '.').trim()
  const socks = type === 'calza'
  return {
    code: it.code,
    slug: slugify(it.code),
    name: it.code,
    type: it.sub.includes('termica') ? 'termica' : type,
    detail: it.sub.filter((s) => s !== 'termica'),
    categories: [...new Set(it.categories.map((c) => SPORT[c] ?? c))],
    soldSingly: /singolo/i.test(it.sale ?? ''),
    // calze: le misure del foglio sono numeri di piede (bimbo e adulto insieme)
    sizes: socks ? [...sizeList(it.sizes), ...sizeList(it.kids)] : sizeList(it.sizes),
    kidSizes: socks ? [] : kidList(it.kids),
    techniques: [...new Set(it.techniques.map((t) => TECH[t]).filter(Boolean))],
    description: desc,
    brand: it.brand,
    price: it.price,
    images: it.images,
    colors: it.colors.map((c) => ({ ...c, availability: AVAIL[c.availability?.toLowerCase()] ?? null })),
  }
})

fs.mkdirSync(path.dirname(out), { recursive: true })
fs.writeFileSync(out, JSON.stringify({ source: path.basename(input), products }, null, 2) + '\n')
console.log(`${products.length} articoli →`, path.relative(process.cwd(), out))
for (const p of products) {
  const miss = [!p.price && 'prezzo', !p.brand && 'marca', !p.sizes.length && 'taglie', !p.categories.length && 'categorie', !p.description && 'descrizione', p.colors.some((c) => !c.images.length) && 'foto di un colore'].filter(Boolean)
  console.log(p.code.padEnd(12), p.type.padEnd(12), String(p.price).padEnd(4), p.brand?.padEnd(5), p.colors.length, 'colori', p.sizes.join(' '), '|', p.kidSizes.length, 'bimbo |', p.techniques.join(','), miss.length ? '  MANCA: ' + miss.join(', ') : '')
}
