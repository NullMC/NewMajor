// Genera l'SQL che porta il catalogo del foglio sul database: categorie per sport, articoli,
// colori con foto e disponibilità, categorie multiple, zone di stampa, kit RACING, e l'integrazione
// degli articoli già presenti. Idempotente: rieseguito aggiorna gli stessi articoli (per slug).
//
// Uso: node scripts/catalog/apply.mjs > catalog.sql   (poi eseguito in un'unica transazione)
// Dati: data/catalog.json (import_xlsx.mjs) e data/images.json (foto caricate in public-media,
// con misure e colori letti dalle foto).
import fs from 'node:fs'
import path from 'node:path'

const dir = path.join(import.meta.dirname, 'data')
const { products } = JSON.parse(fs.readFileSync(path.join(dir, 'catalog.json'), 'utf8'))
const images = JSON.parse(fs.readFileSync(path.join(dir, 'images.json'), 'utf8'))

const lit = (s) => (s == null ? 'null' : `'${String(s).replace(/'/g, "''")}'`)
const arr = (a) => `array[${a.map(lit).join(',')}]::text[]`
const json = (o) => `${lit(JSON.stringify(o))}::jsonb`
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)
const slugify = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

// Sport (categorie principali), nell'ordine del menu
const SPORTS = [['calcio', 'Calcio'], ['volley', 'Volley'], ['basket', 'Basket'], ['palestra', 'Palestra'], ['tempo libero', 'Tempo libero'], ['tennis', 'Tennis'], ['padel', 'Padel']]
const sportSlug = (s) => slugify(s)

const TYPE_LABEL = {
  felpa: 'Felpa', pantalone: 'Pantalone', 't-shirt': 'T-shirt', pantaloncino: 'Pantaloncino', pantagonna: 'Pantagonna',
  leggings: 'Leggings', polo: 'Polo', giubbotto: 'Giubbotto', 'k-way': 'K-way', termica: 'Termica', zaino: 'Zaino',
  calza: 'Calza', completo: 'Completo',
}

// Modello 3D per articolo (dove la tipologia non basta: felpe con zip, girocollo o cappuccio, giubbotti)
const SHAPE_BY_CODE = {
  EPIRO: 'track_jacket', VALIER: 'track_jacket', GLADIUS: 'track_jacket', SWRA290: 'longsleeve', SWRAKNG: 'hoodie', SWUAHOOD: 'hoodie',
  NEPAL: 'puffer', SURGUT: 'puffer', AMERICA: 'puffer', NORWAY: 'puffer', MAKALU: 'jacket', ANGELO: 'jacket', ISLAND: 'jacket',
  PRIME: 'longsleeve',
}
const SHAPE_BY_TYPE = {
  pantalone: 'track_pants', 't-shirt': 'tshirt', pantaloncino: 'shorts', polo: 'polo', completo: 'tshirt',
  zaino: 'backpack', calza: 'socks', leggings: 'leggings', pantagonna: 'skirt',
}

// Zone di stampa predefinite per sagoma (cm dal centro collo/vita, y verso il basso), modificabili da
// "Aree di stampa". La t-shirt usa quelle della MJ15 già impostata; le altre sono calcolate dentro la
// sagoma del modello 3D (margine dai bordi, sotto il collo, sopra l'orlo): i capi inferiori sulla gamba
// sinistra sotto il cavallo, lo zaino sul corpo sotto la maniglia, la calza sullo stinco sotto il bordo
// (le calze sono in coppia: la zona vale per entrambe).
const SLEEVES = [['sleeve_left', -5, 4, 10, 10, 1], ['sleeve_right', -5, 4, 10, 10, 1]]
const ZONES = {
  tshirt: [['front', -17.5, 2, 35, 57.5, 8], ['back', -16.5, 6.5, 33, 59, 8], ...SLEEVES],
  longsleeve: [['front', -13.5, 5, 26.5, 57.5, 8], ['back', -13.5, 6, 26.5, 61, 8], ...SLEEVES],
  polo: [['front', -14, 5, 28, 55, 8], ['back', -14, 6, 28, 58, 8], ...SLEEVES],
  hoodie: [['front', -13, 5, 26.5, 49, 8], ['back', -13, 6, 26.5, 52.5, 8], ...SLEEVES],
  track_jacket: [['front', -14, 5, 27.5, 50, 8], ['back', -14, 6, 27.5, 52.5, 8], ...SLEEVES],
  jacket: [['front', -14, 5, 28, 55.5, 8], ['back', -14, 6, 27.5, 59, 8], ...SLEEVES],
  puffer: [['front', -16, 5, 32, 53, 8], ['back', -16, 6, 32, 57.5, 8], ...SLEEVES],
  shorts: [['front', 4.5, 32, 11, 11, 2], ['back', -15.5, 32, 11, 11, 2]],
  track_pants: [['front', 8.5, 37, 10, 10, 2], ['back', -18.5, 37, 10, 10, 2]],
  leggings: [['front', 5.5, 26, 9, 9, 2], ['back', -14.5, 26, 9, 9, 2]],
  skirt: [['front', 4.5, 23.5, 11, 11, 2], ['back', -15.5, 23.5, 11, 11, 2]],
  backpack: [['front', -8, 11, 15.5, 18, 3]],
  socks: [['front', -2.75, 7, 5.5, 10, 1], ['back', -2.75, 7, 5.5, 10, 1]], // sullo stinco e sul polpaccio, sotto il bordo
}

// Aree con nome sullo stesso lato: [zona, slot, nome, x, y, larghezza, altezza, massimo]. Valori
// iniziali da verificare in "Aree di stampa".
// Zaini: frontale e laterali divisi dalla zip orizzontale (superiore e inferiore), niente retro.
// Misure dalle dimensioni dichiarate (FALCO 32×46×20, GRAJO 34×47×22) e dalla posizione delle zip
// nelle foto (FALCO ≈ 31 cm dal bordo superiore, GRAJO ≈ 34), con 2 cm di margine da bordi e zip;
// GRAJO: frontale sotto il profilo curvo, laterali sopra e sotto la tasca a rete porta borraccia.
// Le aree stanno anche sulle superfici piane del modello 3D (corpo largo ≈ 30 cm, fianco piatto
// profondo ≈ 16 cm da ≈ 7 cm sotto il bordo superiore, tasca frontale da ≈ 25 cm): frontali larghe
// 24 cm, laterali 14 cm, frontale superiore fino a 23 cm, così l'anteprima non mostra grafiche a
// cavallo della tasca o sui bordi arrotondati.
const backpack = (front, side) => [
  ['front', 'top', 'Frontale superiore', ...front[0], 3], ['front', 'bottom', 'Frontale inferiore', ...front[1], 2],
  ['sleeve_right', 'top', 'Laterale sinistro superiore', ...side[0], 2], ['sleeve_right', 'bottom', 'Laterale sinistro inferiore', ...side[1], 1],
  ['sleeve_left', 'top', 'Laterale destro superiore', ...side[0], 2], ['sleeve_left', 'bottom', 'Laterale destro inferiore', ...side[1], 1],
]
const AREAS_BY_CODE = {
  FALCO: backpack([[-12, 4, 24, 19], [-12, 33, 24, 11]], [[-7, 8, 14, 21], [-7, 33, 14, 11]]),
  GRAJO: backpack([[-12, 12, 24, 11], [-12, 37, 24, 8]], [[-7, 7, 14, 7], [-7, 37, 14, 8]]),
}
// Capi con zip centrale: il davanti diventa sinistro (lato cuore, a destra di chi guarda) e destro,
// con 3 cm liberi sulla zip; il massimo di aree è diviso tra le due metà.
const ZIP_FRONT = new Set(['GLADIUS', 'VALIER', 'ANGELO', 'ISLAND', 'MAKALU', 'NEPAL', 'NORWAY', 'SURGUT', 'AMERICA', 'SWUAHOOD'])
const ZIP_GAP = 1.5
function zoneRows(code, shape) {
  if (AREAS_BY_CODE[code]) return AREAS_BY_CODE[code]
  return ZONES[shape].flatMap(([zone, x, y, w, h, max]) => zone === 'front' && ZIP_FRONT.has(code)
    ? [['front', 'sinistro', 'Davanti sinistro (lato cuore)', ZIP_GAP, y, x + w - ZIP_GAP, h, Math.ceil(max / 2)],
       ['front', 'destro', 'Davanti destro', x, y, -ZIP_GAP - x, h, Math.floor(max / 2)]]
    : [[zone, '', null, x, y, w, h, max]])
}
const ZONE_ORDER = ['front', 'back', 'sleeve_left', 'sleeve_right']
/** Ordine delle aree: per lato (0, 10, 20, 30) e, nel lato, nell'ordine dato. */
const sortOrders = (rows) => rows.map(([zone], i) => ZONE_ORDER.indexOf(zone) * 10 + rows.slice(0, i).filter((r) => r[0] === zone).length)
// Articoli personalizzati su consulenza: il modello 3D non corrisponde all'articolo (CANARY è un
// borsone con tracolla, il modello è uno zaino), il configuratore propone il contatto con l'admin.
const CONSULTATION = new Set(['CANARY'])

// Colori del pallino: tinta letta dalla foto; per i bicolori ogni parte prende la tinta mediana
// della stessa parola negli articoli a un colore (la foto di un bicolore è quasi tutta di un colore).
const singles = {}
for (const p of products) for (const c of p.colors) {
  const hex = images[c.images[0]]?.main
  if (hex && !c.name.includes('/')) (singles[c.name] ??= []).push(hex)
}
const lum = (h) => parseInt(h.slice(1, 3), 16) * 0.3 + parseInt(h.slice(3, 5), 16) * 0.59 + parseInt(h.slice(5, 7), 16) * 0.11
const median = (list) => [...list].sort((a, b) => lum(a) - lum(b))[Math.floor(list.length / 2)]
const ALIAS = { fucsia: 'fuxia' }
const partHex = (w) => (w === 'bianco' ? '#F4F4F4' : singles[ALIAS[w] ?? w] ? median(singles[ALIAS[w] ?? w]) : null)
function swatch(c) {
  const parts = c.name.split('/')
  if (parts.length > 1) {
    const [a, b] = parts.map(partHex)
    return { hex: a ?? images[c.images[0]]?.main ?? '#FFFFFF', second: b ?? images[c.images[0]]?.second ?? null }
  }
  return { hex: c.name === 'bianco' ? '#F4F4F4' : images[c.images[0]]?.main ?? '#FFFFFF', second: null }
}

const out = []
const sql = (s) => out.push(s.trim() + ';')

// Categorie ----------------------------------------------------------------------------------
SPORTS.forEach(([key, name], i) => sql(`
  insert into categories (name, slug, sort_order, is_active, parent_id, deleted_at)
  values (${lit(name)}, ${lit(sportSlug(key))}, ${(i + 1) * 10}, true, null, null)
  on conflict (slug) do update set name = excluded.name, sort_order = excluded.sort_order, is_active = true, parent_id = null, deleted_at = null`))
sql(`update categories set parent_id = (select id from categories where slug = 'calcio'), sort_order = 5 where slug = 'divise-calcio'`)
sql(`update categories set is_active = false where slug = 'abbigliamento'`)

// Filtri del catalogo: tipologia e marca (attributi degli articoli)
sql(`insert into settings (key, value) values ('catalog', ${json({ filters: [{ key: 'tipologia', label: 'Tipologia' }, { key: 'marca', label: 'Marca' }] })})
  on conflict (key) do update set value = settings.value || ${json({ filters: [{ key: 'tipologia', label: 'Tipologia' }, { key: 'marca', label: 'Marca' }] })}`)

// Articoli del foglio ------------------------------------------------------------------------
products.forEach((p, i) => {
  const shape = SHAPE_BY_CODE[p.code] ?? SHAPE_BY_TYPE[p.type]
  if (!shape) throw new Error(`modello 3D non previsto per ${p.code} (${p.type})`)
  const sports = p.categories.length ? p.categories : ['calcio'] // SOCCER (calze) senza categoria nel foglio
  const kit = p.code === 'RACING'
  const sublimation = p.techniques.includes('sublimation')
  const techniques = p.techniques.length ? p.techniques : ['screen', 'dtf', 'embroidery']
  const zoneTech = techniques.filter((t) => t !== 'sublimation' || sublimation)
  const avail = p.colors.map((c) => c.availability)
  const productAvail = avail.includes('in_stock') ? 'in_stock' : 'on_request'
  const sizes = p.type === 'zaino' ? ['Taglia unica'] : [...p.sizes, ...p.kidSizes]
  const firstSentence = (p.description.match(/^.*?\.(\s|$)/)?.[0] ?? p.description).trim().slice(0, 400)
  const attrs = { tipologia: TYPE_LABEL[p.type] ?? cap(p.type), ...(p.brand ? { marca: p.brand } : {}) }
  const pid = `(select id from products where slug = ${lit(p.slug)})`

  sql(`
  insert into products (category_id, name, slug, short_description, description, product_type, base_price, availability,
    is_configurable, model_shape, sizes, min_quantity, attributes, is_published, sort_order, supply_mode, all_over_enabled, customization_mode, deleted_at)
  values ((select id from categories where slug = ${lit(sportSlug(sports[0]))}), ${lit(p.name)}, ${lit(p.slug)}, ${lit(firstSentence || null)},
    ${lit(p.description || null)}, ${lit(kit ? 'kit' : 'simple')}, ${p.price ?? 0}, ${lit(productAvail)}, true, ${lit(shape)},
    ${arr(kit ? [] : sizes)}, 1, ${json(attrs)}, true, ${100 + i * 10}, 'immediate', ${sublimation}, ${lit(CONSULTATION.has(p.code) ? 'consultation' : 'online')}, null)
  on conflict (slug) do update set category_id = excluded.category_id, name = excluded.name, short_description = excluded.short_description,
    description = excluded.description, product_type = excluded.product_type, base_price = excluded.base_price,
    availability = excluded.availability, is_configurable = true, model_shape = excluded.model_shape, sizes = excluded.sizes,
    attributes = products.attributes || excluded.attributes, sort_order = excluded.sort_order, all_over_enabled = excluded.all_over_enabled,
    customization_mode = excluded.customization_mode, deleted_at = null`)

  // categorie (sport)
  sql(`delete from product_categories where product_id = ${pid}`)
  sql(`insert into product_categories (product_id, category_id)
    select ${pid}, id from categories where slug in (${sports.map((s) => lit(sportSlug(s))).join(',')}) on conflict do nothing`)

  // colori e foto (rigenerati a ogni esecuzione)
  sql(`delete from product_images where product_id = ${pid}`)
  sql(`delete from product_variants where product_id = ${pid}`)
  let order = 0
  p.colors.forEach((c, k) => {
    const { hex, second } = swatch(c)
    sql(`insert into product_variants (product_id, name, color_hex, secondary_hex, sort_order, availability)
      values (${pid}, ${lit(cap(c.name))}, ${lit(hex)}, ${lit(second)}, ${k * 10}, ${lit(c.availability)})`)
    c.images.forEach((url) => {
      const im = images[url]
      if (!im?.path) return
      sql(`insert into product_images (product_id, variant_id, storage_path, alt, width, height, sort_order, is_primary)
        values (${pid}, (select id from product_variants where product_id = ${pid} and name = ${lit(cap(c.name))}),
          ${lit(im.path)}, ${lit(`${p.name} ${c.name}`)}, ${im.width}, ${im.height}, ${order}, ${order === 0})`)
      order++
    })
  })
  p.images.forEach((url) => {
    const im = images[url]
    if (!im?.path) return
    sql(`insert into product_images (product_id, storage_path, alt, width, height, sort_order, is_primary)
      values (${pid}, ${lit(im.path)}, ${lit(p.name)}, ${im.width}, ${im.height}, ${order}, ${order === 0})`)
    order++
  })

  // zone di stampa
  sql(`delete from print_zones where product_id = ${pid}`)
  if (kit) {
    // RACING: completo con due t-shirt e un pantaloncino
    sql(`delete from kit_items where kit_id = ${pid}`)
    const comps = [['Maglia', 'tshirt', 2, 0], ['Pantaloncino', 'shorts', 1, 10]]
    for (const [label, s, qty, so] of comps) {
      sql(`insert into kit_items (kit_id, label, model_shape, quantity, sizes, sort_order, all_over_enabled)
        values (${pid}, ${lit(label)}, ${lit(s)}, ${qty}, ${arr(sizes)}, ${so}, false)`)
      const rows = zoneRows(null, s), order = sortOrders(rows)
      rows.forEach(([zone, slot, name, x, y, w, h, max], j) => sql(`insert into print_zones (product_id, kit_item_id, zone, slot, label, x_cm, y_cm, width_cm, height_cm, max_items, techniques, sort_order)
        values (${pid}, (select id from kit_items where kit_id = ${pid} and label = ${lit(label)}), ${lit(zone)}, ${lit(slot)}, ${lit(name)}, ${x}, ${y}, ${w}, ${h}, ${max}, ${arr(zoneTech)}, ${order[j]})`))
    }
  } else {
    const rows = zoneRows(p.code, shape), order = sortOrders(rows)
    rows.forEach(([zone, slot, name, x, y, w, h, max], j) => sql(`insert into print_zones (product_id, zone, slot, label, x_cm, y_cm, width_cm, height_cm, max_items, techniques, sort_order)
      values (${pid}, ${lit(zone)}, ${lit(slot)}, ${lit(name)}, ${x}, ${y}, ${w}, ${h}, ${max}, ${arr(zoneTech)}, ${order[j]})`))
  }
})

// Articoli già presenti: integrati nelle nuove categorie, il resto invariato ---------------------
const ALL = SPORTS.map(([k]) => k)
const EXISTING = {
  'divisa-calcio': { primary: 'divise-calcio', sports: ['calcio'], tipologia: 'Completo', cover: 'portfolio' },
  'calcio-boca': { primary: 'divise-calcio', sports: ['calcio'], tipologia: 'Completo' },
  'calcio-united': { primary: 'divise-calcio', sports: ['calcio'], tipologia: 'Completo' },
  tsra150: { primary: 'tempo-libero', sports: ALL, tipologia: 'T-shirt' }, // come JT150
  'tuta-rodi-zeus': { primary: 'calcio', sports: ['calcio', 'volley', 'basket', 'palestra', 'tempo libero'], tipologia: 'Tuta' }, // come EPIRO
  'felpa-con-cappuccio': { primary: 'tempo-libero', sports: ALL, tipologia: 'Felpa' }, // come SWRAKNG
  'polo-uomo-m-c': { primary: 'tempo-libero', sports: ALL, tipologia: 'Polo' }, // come MONZHA
}
for (const [slug, e] of Object.entries(EXISTING)) {
  const pid = `(select id from products where slug = ${lit(slug)})`
  sql(`update products set category_id = (select id from categories where slug = ${lit(e.primary)}),
    attributes = attributes || ${json({ tipologia: e.tipologia, ...(e.cover ? { cover: e.cover } : {}) })} where slug = ${lit(slug)}`)
  sql(`insert into product_categories (product_id, category_id)
    select ${pid}, id from categories where slug in (${e.sports.map((s) => lit(sportSlug(s))).join(',')}) and ${pid} is not null on conflict do nothing`)
}

process.stdout.write(out.join('\n') + '\n')
console.error(`${out.length} istruzioni per ${products.length} articoli del foglio + ${Object.keys(EXISTING).length} esistenti`)
