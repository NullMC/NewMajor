// Test del database: applica le migration su PGlite (Postgres in WASM) con stub degli
// schemi Supabase (auth, storage) e verifica RLS, prezzi lato server e funzioni RPC.
// Uso: npm run test:db
import { PGlite } from '@electric-sql/pglite'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = process.argv[2] ?? fileURLToPath(new URL('../migrations', import.meta.url))
const db = new PGlite()
let failures = 0
const ok = (m) => console.log('  ✓', m)
const fail = (m) => { failures++; console.log('  ✗', m) }

await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  -- Come i progetti Supabase recenti: nessun privilegio automatico sulle tabelle di public
  -- (li concede la migration *_api_grants.sql).
  grant usage on schema public to anon, authenticated;
  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role', true),'') $$;
  grant execute on function auth.uid() to anon, authenticated; grant execute on function auth.role() to anon, authenticated;
  create schema storage;
  grant usage on schema storage to anon, authenticated;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$
    select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $$;
`)

for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
  try {
    await db.exec(fs.readFileSync(path.join(dir, f), 'utf8'))
    ok(`migration ${f}`)
  } catch (e) {
    fail(`migration ${f}: ${e.message}`)
    process.exit(1)
  }
}

// Helper: esegue come utente autenticato (o anon) con RLS attiva
async function as(uid, fn) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); select set_config('request.jwt.claim.role', '${uid ? 'authenticated' : 'anon'}', false);`)
  await db.exec(`set role ${uid ? 'authenticated' : 'anon'}`)
  try { return await fn() } finally { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); select set_config('request.jwt.claim.role', '', false);`) }
}
const q = async (sql, params) => (await db.query(sql, params)).rows
async function expectError(label, fn, match) {
  try { await fn(); fail(`${label}: nessun errore`) } catch (e) { (!match || e.message.includes(match)) ? ok(`${label} → ${e.message}`) : fail(`${label}: errore inatteso ${e.message}`) }
}

console.log('\nUtenti e ruoli')
const [admin] = await q(`insert into auth.users (email, raw_user_meta_data) values ('admin@test.it', '{"full_name":"Admin"}') returning id`)
const [c1] = await q(`insert into auth.users (email, raw_user_meta_data) values ('c1@test.it', '{"full_name":"Mario Rossi","phone":"3331234567"}') returning id`)
const [c2] = await q(`insert into auth.users (email) values ('c2@test.it') returning id`)
const profiles = await q(`select count(*)::int n from profiles`)
profiles[0].n === 3 ? ok('profili creati dal trigger') : fail('profili non creati')
await q(`update profiles set role = 'admin' where email = 'admin@test.it'`)
ok('bootstrap primo admin da SQL console')
await expectError('cliente non può diventare admin', () => as(c1.id, () => q(`update profiles set role='admin' where id=$1`, [c1.id])), 'forbidden_profile_change')
await as(c1.id, () => q(`update profiles set phone='3341234567' where id=$1`, [c1.id]))
ok('cliente aggiorna i propri dati')
const otherProfiles = await as(c1.id, () => q(`select id from profiles`))
otherProfiles.length === 1 ? ok('cliente vede solo il proprio profilo') : fail(`cliente vede ${otherProfiles.length} profili`)
await expectError('admin non può togliersi il ruolo', () => as(admin.id, () => q(`update profiles set role='customer' where id=$1`, [admin.id])), 'cannot_demote_self')

console.log('\nCatalogo (admin)')
const { cat, prod, variant, optVal, areaLogo, areaNum, gt } = await as(admin.id, async () => {
  const [cat] = await q(`insert into categories (name, slug) values ('Calcio', 'calcio') returning id`)
  const [prod] = await q(`insert into products (name, slug, category_id, base_price, is_published, sizes, min_quantity) values ('Maglia test', 'maglia-test', $1, 20, true, '{S,M,L}', 2) returning id`, [cat.id])
  const [variant] = await q(`insert into product_variants (product_id, name, color_hex, price_delta) values ($1, 'Nero', '#000000', 1.5) returning id`, [prod.id])
  const [opt] = await q(`insert into product_options (product_id, name, is_required) values ($1, 'Collo', true) returning id`, [prod.id])
  const [optVal] = await q(`insert into product_option_values (option_id, label, price_delta) values ($1, 'A V', 3) returning id`, [opt.id])
  const [areaLogo] = await q(`insert into customization_areas (product_id, name, area_type, price_delta) values ($1, 'Logo cuore', 'logo', 2) returning id`, [prod.id])
  const [areaNum] = await q(`insert into customization_areas (product_id, name, area_type, side, price_delta) values ($1, 'Numero retro', 'number', 'back', 1) returning id`, [prod.id])
  await q(`insert into price_tiers (product_id, min_quantity, discount_percent) values ($1, 3, 10)`, [prod.id])
  const [gt] = await q(`select id from garment_types where slug='mizuno'`)
  await q(`insert into product_garment_types (product_id, garment_type_id, price_delta) values ($1, $2, 4)`, [prod.id, gt.id])
  await q(`insert into featured_products (product_id) values ($1)`, [prod.id])
  return { cat, prod, variant, optVal, areaLogo, areaNum, gt }
})
ok('prodotto completo creato')
const anonProducts = await as(null, () => q(`select id from products`))
anonProducts.length === 1 ? ok('anonimo vede il prodotto pubblicato') : fail('anonimo non vede prodotti')
await expectError('anonimo non può creare prodotti', () => as(null, () => q(`insert into products (name, slug) values ('x','x')`)))
await expectError('cliente non può modificare prodotti', async () => {
  const r = await as(c1.id, () => q(`update products set base_price = 0 where id=$1 returning id`, [prod.id]))
  if (!r.length) throw new Error('0 righe aggiornate (RLS)')
})

console.log('\nCarrello e checkout (cliente)')
const config = {
  version: 1, garmentTypeId: gt.id, variantId: variant.id, optionValueIds: [optVal.id],
  areas: {
    [areaLogo.id]: { enabled: true, asset: { bucket: 'customer-uploads', path: `${c1.id}/graphics/a.png`, name: 'a.png', width: 2000, height: 2000, quality: 'ok' } },
    [areaNum.id]: { enabled: true },
  },
  roster: [{ id: '1', name: 'ROSSI', number: '10', size: 'M', quantity: 2 }, { id: '2', name: 'BIANCHI', number: '7', size: 'L', quantity: 1 }],
  preview: { front: `${c1.id}/previews/f.png` },
}
// unitario: 20 + 4 (mizuno) + 1.5 (variante) + 3 (opzione) + 2 (logo) + 1 (numero) = 31.5 ; qty 3 → sconto 10% → 85.05
const order = await as(c1.id, async () => {
  const [cart] = await q(`insert into carts (user_id) values ($1) returning id`, [c1.id])
  await q(`insert into cart_items (cart_id, product_id, configuration, quantity) values ($1, $2, $3, 1)`, [cart.id, prod.id, JSON.stringify(config)])
  const [o] = await q(`select * from place_order('bank_transfer', $1, null, '{"name":"Mario Rossi"}', 'nota')`, [JSON.stringify({ full_name: 'Mario Rossi', line1: 'Via Roma 1', city: 'Bari', postal_code: '70100', country: 'IT' })])
  return o
})
order?.reference?.startsWith('NM') ? ok(`ordine creato ${order.reference}`) : fail('ordine non creato')
const [ord] = await q(`select subtotal, total, payment_status, shipping_cost from orders where id=$1`, [order.order_id])
Number(ord.subtotal) === 85.05 ? ok(`prezzo ricalcolato dal DB: ${ord.subtotal}`) : fail(`subtotale atteso 85.05, ottenuto ${ord.subtotal}`)
ord.payment_status === 'awaiting_transfer' ? ok('stato pagamento: in attesa di bonifico') : fail(ord.payment_status)
ord.shipping_cost === null ? ok('spedizione da quotare (impostazione predefinita)') : fail('spedizione inattesa')
const [{ n: rosterN }] = await q(`select count(*)::int n from order_item_roster`)
rosterN === 2 ? ok('roster materializzato') : fail(`roster ${rosterN}`)
const [{ n: custN }] = await q(`select count(*)::int n from order_item_customizations`)
custN === 2 ? ok('personalizzazioni materializzate') : fail(`personalizzazioni ${custN}`)
const [{ n: cartN }] = await q(`select count(*)::int n from cart_items`)
cartN === 0 ? ok('carrello svuotato') : fail('carrello non svuotato')
const notifs = await as(c1.id, () => q(`select title from notifications`))
notifs.length === 1 ? ok(`notifica cliente: ${notifs[0].title}`) : fail('notifica cliente mancante')
const adminNotifs = await as(admin.id, () => q(`select title from notifications where user_id=$1`, [admin.id]))
adminNotifs.length === 1 ? ok('notifica admin nuovo ordine') : fail('notifica admin mancante')

await expectError('quantità minima rispettata', () => as(c1.id, async () => {
  const [cart] = await q(`select id from carts where user_id=$1`, [c1.id])
  await q(`insert into cart_items (cart_id, product_id, configuration, quantity) values ($1, $2, $3, 1)`, [cart.id, prod.id, JSON.stringify({ ...config, roster: [{ id: 'x', size: 'M', quantity: 1 }] })])
  await q(`select * from place_order('cash_on_delivery', $1)`, [JSON.stringify({ full_name: 'M', line1: 'V', city: 'B', postal_code: '70100' })])
}), 'min_quantity')
await expectError('percorso grafica di un altro utente rifiutato', () => as(c1.id, async () => {
  await q(`delete from cart_items`)
  const [cart] = await q(`select id from carts where user_id=$1`, [c1.id])
  const bad = { ...config, areas: { [areaLogo.id]: { enabled: true, asset: { bucket: 'customer-uploads', path: `${c2.id}/x.png` } } } }
  await q(`insert into cart_items (cart_id, product_id, configuration, quantity) values ($1, $2, $3, 1)`, [cart.id, prod.id, JSON.stringify(bad)])
  await q(`select * from place_order('cash_on_delivery', $1)`, [JSON.stringify({ full_name: 'M', line1: 'V', city: 'B', postal_code: '70100' })])
}), 'invalid_asset_path')
await as(c1.id, () => q(`delete from cart_items`))
await expectError('taglia non valida rifiutata', () => as(c1.id, async () => {
  const [cart] = await q(`select id from carts where user_id=$1`, [c1.id])
  await q(`insert into cart_items (cart_id, product_id, configuration, quantity) values ($1, $2, $3, 1)`, [cart.id, prod.id, JSON.stringify({ ...config, roster: [{ id: 'x', size: 'XXXL', quantity: 5 }] })])
  await q(`select * from place_order('cash_on_delivery', $1)`, [JSON.stringify({ full_name: 'M', line1: 'V', city: 'B', postal_code: '70100' })])
}), 'invalid_size')
await as(c1.id, () => q(`delete from cart_items`))

console.log('\nIsolamento dati (RLS)')
const c2orders = await as(c2.id, () => q(`select id from orders`))
c2orders.length === 0 ? ok('un altro cliente non vede l’ordine') : fail('LEAK ordini')
const c2items = await as(c2.id, () => q(`select id from order_items`))
c2items.length === 0 ? ok('un altro cliente non vede le righe ordine') : fail('LEAK righe')
await expectError('cliente non può inserire ordini direttamente', () => as(c1.id, () => q(`insert into orders (reference, status_id, payment_method, customer_name, shipping_address) select 'X', id, 'cash_on_delivery', 'x', '{}' from order_statuses limit 1`)))
const rem = await as(c1.id, () => q(`select id from admin_reminders`))
rem.length === 0 ? ok('cliente non vede i promemoria admin') : fail('LEAK reminders')
const notes = await as(c1.id, () => q(`select id from order_internal_notes`))
notes.length === 0 ? ok('cliente non vede note interne') : fail('LEAK note')
await expectError('cliente non può cambiare stato ordine', () => as(c1.id, () => q(`select admin_set_order_status($1, (select id from order_statuses where code='confirmed'))`, [order.order_id])), 'forbidden')
await expectError('cliente non può modificare il testo di una notifica', () => as(c1.id, () => q(`update notifications set title='hack'`)), 'forbidden_notification_change')
await as(c1.id, () => q(`update notifications set is_read = true`))
ok('cliente segna notifiche come lette')

console.log('\nContatti')
await as(null, () => q(`insert into contact_requests (name, email, message) values ('Ospite', 'o@test.it', 'Vorrei un preventivo')`))
ok('anonimo invia richiesta di contatto')
const anonContacts = await as(null, () => q(`select id from contact_requests`))
anonContacts.length === 0 ? ok('anonimo non legge le richieste') : fail('LEAK contatti')
await expectError('richiesta con email non valida rifiutata', () => as(null, () => q(`insert into contact_requests (name, email, message) values ('x', 'nonvalida', 'messaggio')`)))

console.log('\nBackoffice')
await as(admin.id, () => q(`select admin_set_order_status($1, (select id from order_statuses where code='production'), 'In stampa', true, true)`, [order.order_id]))
const [{ label }] = await q(`select s.label from orders o join order_statuses s on s.id=o.status_id where o.id=$1`, [order.order_id])
label === 'In produzione' ? ok('stato aggiornato') : fail(label)
const remAfter = await q(`select title from admin_reminders where order_id=$1`, [order.order_id])
remAfter.length === 2 ? ok('promemoria "contatta il cliente" generato') : fail(`promemoria ${remAfter.length}`)
const n2 = await as(c1.id, () => q(`select title from notifications order by created_at`))
n2.length === 2 ? ok(`notifica cambio stato: ${n2[1].title}`) : fail('notifica stato mancante')
await as(c1.id, () => q(`select request_order_update($1, 'novità?')`, [order.order_id]))
ok('cliente richiede aggiornamento')
await expectError('seconda richiesta troppo ravvicinata', () => as(c1.id, () => q(`select request_order_update($1, 'ancora?')`, [order.order_id])), 'update_request_too_soon')
await as(admin.id, () => q(`select admin_set_payment_status($1, 'paid')`, [order.order_id]))
const [{ payment_status }] = await q(`select payment_status from orders where id=$1`, [order.order_id])
payment_status === 'paid' ? ok('pagamento confermato manualmente') : fail(payment_status)
const [manual] = await as(admin.id, () => q(`select * from admin_create_order($1)`, [JSON.stringify({
  kind: 'quote', customer: { name: 'ASD Bisceglie' }, shipping_address: { full_name: 'ASD', line1: 'x', city: 'Bisceglie', postal_code: '76011' }, shipping_cost: 10,
  items: [{ product_name: 'Kit su misura', unit_price: 25, quantity: 4, configuration: { customAreas: [{ name: 'Logo', type: 'logo', side: 'front' }], roster: [] } }],
})]))
const [mo] = await q(`select subtotal, vat_amount, total, kind from orders where id=$1`, [manual.order_id])
Number(mo.subtotal) === 100 && Number(mo.vat_amount) === 24.2 && Number(mo.total) === 134.2 && mo.kind === 'quote'
  ? ok(`preventivo manuale ${manual.reference}: 100 + 10 spedizione + IVA 22% 24,20 = ${mo.total}`) : fail(JSON.stringify(mo))
await as(admin.id, () => q(`update orders set shipping_cost = 20, total = 0 where id = $1`, [manual.order_id]))
const [mo2] = await q(`select vat_amount, total from orders where id=$1`, [manual.order_id])
Number(mo2.vat_amount) === 26.4 && Number(mo2.total) === 146.4 ? ok('spedizione aggiornata dall’admin: IVA e totale ricalcolati dal database (146,40)') : fail(JSON.stringify(mo2))
const [dup] = await as(admin.id, () => q(`select admin_duplicate_product($1) id`, [prod.id]))
const [dupCounts] = await q(`select (select count(*) from product_variants where product_id=$1)::int v, (select count(*) from customization_areas where product_id=$1)::int a, (select count(*) from product_option_values v join product_options o on o.id=v.option_id where o.product_id=$1)::int ov, (select is_published from products where id=$1) pub`, [dup.id])
dupCounts.v === 1 && dupCounts.a === 2 && dupCounts.ov === 1 && dupCounts.pub === false ? ok('prodotto duplicato in bozza con varianti, opzioni e aree') : fail(JSON.stringify(dupCounts))
const [stats] = await as(admin.id, () => q(`select admin_dashboard_stats() s`))
stats.s.orders_total === 1 && stats.s.orders_by_day.length === 30 ? ok('statistiche dashboard') : fail(JSON.stringify(stats.s).slice(0, 200))
const [{ n: sent }] = await as(admin.id, () => q(`select admin_send_notification(null, 'discount', 'Saldi', 'Sconto del 10%') n`))
sent === 2 ? ok('comunicazione inviata a tutti i clienti attivi (2)') : fail(`inviate ${sent}`)
await expectError('cliente non può inviare comunicazioni', () => as(c1.id, () => q(`select admin_send_notification(null, 'discount', 'x', 'y')`)), 'forbidden')
const [{ n: audit }] = await q(`select count(*)::int n from audit_logs`)
audit > 0 ? ok(`registro attività: ${audit} eventi`) : fail('audit vuoto')

console.log('\nRegistrazione con nome utente (email facoltativa)')
const [u] = await q(`insert into auth.users (email, raw_user_meta_data) values ('squadra.rossi@utenti.newmajor.invalid', '{"username":"squadra.rossi","full_name":"Luca Verdi"}') returning id`)
const [up] = await q(`select username, email, phone from profiles where id=$1`, [u.id])
up.username === 'squadra.rossi' && up.email === null ? ok('profilo con nome utente e senza email (indirizzo tecnico non esposto)') : fail(JSON.stringify(up))
const [{ a: taken }] = await as(null, () => q(`select username_available('Squadra.Rossi') a`))
const [{ a: free }] = await as(null, () => q(`select username_available('nuovo_utente') a`))
const [{ a: bad }] = await as(null, () => q(`select username_available('ab') a`))
!taken && free && !bad ? ok('username_available: occupato, libero, formato non valido') : fail(`${taken} ${free} ${bad}`)
await expectError('nome utente duplicato rifiutato', () => q(`insert into auth.users (email, raw_user_meta_data) values ('altro@test.it', '{"username":"squadra.rossi"}')`), 'duplicate key')
await expectError('cliente non può cambiare nome utente', () => as(u.id, () => q(`update profiles set username='altro' where id=$1`, [u.id])), 'forbidden_profile_change')
const simpleConfig = { ...config, areas: {}, preview: {}, roster: [{ id: '1', name: 'VERDI', number: '9', size: 'M', quantity: 2 }] }
await as(u.id, async () => {
  const [cart] = await q(`insert into carts (user_id) values ($1) returning id`, [u.id])
  await q(`insert into cart_items (cart_id, product_id, configuration, quantity) values ($1, $2, $3, 1)`, [cart.id, prod.id, JSON.stringify(simpleConfig)])
})
const shipU = JSON.stringify({ full_name: 'Luca Verdi', line1: 'Via Roma 2', city: 'Bari', postal_code: '70100', country: 'IT' })
await expectError('ordine senza email rifiutato', () => as(u.id, () => q(`select * from place_order('cash_on_delivery', $1, null, '{"phone":"3401234567"}')`, [shipU])), 'email_required')
await expectError('ordine con indirizzo tecnico rifiutato', () => as(u.id, () => q(`select * from place_order('cash_on_delivery', $1, null, '{"email":"squadra.rossi@utenti.newmajor.invalid","phone":"3401234567"}')`, [shipU])), 'email_required')
await expectError('ordine senza telefono rifiutato', () => as(u.id, () => q(`select * from place_order('cash_on_delivery', $1, null, '{"email":"luca@test.it"}')`, [shipU])), 'phone_required')
const [uo] = await as(u.id, () => q(`select * from place_order('cash_on_delivery', $1, null, '{"email":"Luca@Test.it","phone":"340 123 4567"}')`, [shipU]))
const [uord] = await q(`select customer_email, customer_phone from orders where id=$1`, [uo.order_id])
uord.customer_email === 'luca@test.it' && uord.customer_phone === '340 123 4567' ? ok(`ordine con email e telefono indicati al checkout (${uo.reference})`) : fail(JSON.stringify(uord))
const [up2] = await q(`select email, phone from profiles where id=$1`, [u.id])
up2.email === 'luca@test.it' && up2.phone === '340 123 4567' ? ok('recapiti salvati nel profilo al primo ordine') : fail(JSON.stringify(up2))
await as(u.id, () => q(`update profiles set email='nuova@test.it' where id=$1`, [u.id]))
ok('cliente aggiorna la propria email di contatto')
await expectError('email non valida nel profilo rifiutata', () => as(u.id, () => q(`update profiles set email='non-valida' where id=$1`, [u.id])), 'email_required')

console.log('\nContenuti pubblici')
const pages = await as(null, () => q(`select slug from pages where kind='legal' order by sort_order`))
pages.length === 4 ? ok(`pagine legali: ${pages.map((p) => p.slug).join(', ')}`) : fail('pagine legali')
const pub = await as(null, () => q(`select key from settings order by key`))
pub.length === 8 && pub.some((r) => r.key === 'tax') ? ok('impostazioni pubbliche leggibili (anche l’aliquota IVA)') : fail(`settings ${pub.length}`)
await expectError('anonimo non modifica impostazioni', async () => {
  const r = await as(null, () => q(`update settings set value='{}' where key='company' returning key`))
  if (!r.length) throw new Error('0 righe (RLS)')
})
const [home] = await as(null, () => q(`select value from site_content where key='home.sections'`))
!('quality' in home.value) && home.value.portfolio?.title === 'Progetti realizzati' ? ok('home: sezione portfolio al posto di quella qualità') : fail(JSON.stringify(Object.keys(home.value)))
await as(admin.id, () => q(`insert into portfolio_posts (team_name, image_path, is_published) values ('Squadra A', 'portfolio/a.webp', true), ('Squadra B', 'portfolio/b.webp', false)`))
ok('admin pubblica post del portfolio')
const anonPosts = await as(null, () => q(`select team_name from portfolio_posts`))
anonPosts.length === 1 && anonPosts[0].team_name === 'Squadra A' ? ok('anonimo vede solo i post pubblicati') : fail(`portfolio anonimo: ${anonPosts.length}`)
await expectError('anonimo non crea post del portfolio', () => as(null, () => q(`insert into portfolio_posts (team_name, image_path) values ('x', 'x')`)))
await expectError('cliente non crea post del portfolio', () => as(c1.id, () => q(`insert into portfolio_posts (team_name, image_path) values ('x', 'x')`)))
await expectError('link al post solo https', () => as(admin.id, () => q(`insert into portfolio_posts (team_name, image_path, post_url) values ('x', 'x', 'javascript:alert(1)')`)), 'check')
const [{ unit }] = await as(null, () => q(`select compute_unit_price($1, $2) unit`, [prod.id, JSON.stringify(config)]))
Number(unit) === 31.5 ? ok('compute_unit_price coerente con il client (31.50)') : fail(unit)

console.log('\nDashboard: riepilogo per periodo')
{
  const period = async (days) => (await as(admin.id, () => q(`select admin_dashboard_period($1) v`, [days])))[0].v
  const [{ n: allOrders }] = await q(`select count(*)::int n from orders where kind = 'order'`)
  const p30 = await period(30)
  p30.orders === allOrders && p30.bucket === 'day' && p30.series.length === 30
    ? ok(`30 giorni: ${p30.orders} ordini, serie giornaliera di 30 punti`) : fail(JSON.stringify({ orders: p30.orders, allOrders, bucket: p30.bucket, n: p30.series.length }))
  p30.series.reduce((a, s) => a + s.count, 0) === p30.orders ? ok('la serie somma al totale del periodo') : fail('serie incoerente')
  // un ordine spostato a 100 giorni fa esce dai 30 giorni ma rientra nei 6 mesi
  await q(`update orders set created_at = now() - interval '100 days' where id = $1`, [order.order_id])
  const [p30b, p180, p365] = [await period(30), await period(180), await period(365)]
  p30b.orders === allOrders - 1 && p180.orders === allOrders ? ok('il periodo filtra per data di creazione') : fail(JSON.stringify({ p30: p30b.orders, p180: p180.orders, allOrders }))
  p180.bucket === 'week' && p365.bucket === 'month' && p365.series.length >= 12 ? ok('unità del grafico: settimane fino a 6 mesi, mesi oltre') : fail(`${p180.bucket}/${p365.bucket}/${p365.series.length}`)
  await q(`update orders set created_at = now() where id = $1`, [order.order_id])
  await expectError('periodo fuori intervallo rifiutato', () => as(admin.id, () => q(`select admin_dashboard_period(0)`)), 'invalid_period')
  await expectError('cliente non legge il riepilogo', () => as(c1.id, () => q(`select admin_dashboard_period(30)`)))
}

console.log('\nCartamodelli')
{
  const outline = JSON.stringify([[0, 0], [500, 0], [500, 700], [0, 700]])
  const [set] = await as(admin.id, () => q(`insert into pattern_sets (product_id, reference_size) values ($1, 'M') returning id`, [prod.id]))
  await as(admin.id, () => q(`insert into pattern_pieces (pattern_set_id, size, piece, name, outline, anchor) values ($1, 'M', 'front', 'Davanti', $2, '{"x":250,"y":680}')`, [set.id, outline]))
  ok('admin crea cartamodello e pezzo')
  await expectError('un solo cartamodello per prodotto', () => as(admin.id, () => q(`insert into pattern_sets (product_id) values ($1)`, [prod.id])), 'pattern_sets_unique')
  await expectError('contorno con meno di 3 punti rifiutato', () => as(admin.id, () => q(`insert into pattern_pieces (pattern_set_id, size, piece, name, outline) values ($1, 'M', 'back', 'Dietro', '[[0,0],[1,1]]')`, [set.id])), 'check')
  const cust = await as(c1.id, () => q(`select id from pattern_pieces`))
  cust.length === 0 ? ok('cliente non legge i cartamodelli') : fail('LEAK cartamodelli al cliente')
  await expectError('anonimo non legge i cartamodelli', () => as(null, () => q(`select id from pattern_sets`)))
}

console.log('\nLoghi e sponsor liberi')
{
  const zones = (await as(null, () => q(`select product_print_zones($1) z`, [prod.id])))[0].z
  zones.length === 1 && zones[0].zone === 'front' && zones[0].size === 'M' ? ok('zone di stampa pubbliche: solo i pezzi della taglia di riferimento') : fail(JSON.stringify(zones))
  const el = (kind, zone, path, widthCm = 10) => ({ id: kind + zone, kind, zone, asset: { bucket: 'customer-uploads', path, name: 'a.png' }, xCm: 0, yCm: 8, widthCm, rotation: 0 })
  const cfg = (elements) => ({ ...config, roster: [{ id: '1', size: 'M', quantity: 1 }, { id: '2', size: 'L', quantity: 1 }], elements })
  const two = [el('logo', 'front', `${c1.id}/graphics/l.png`), el('sponsor', 'sleeve_left', `${c1.id}/graphics/s.png`)]
  const place = (c) => as(c1.id, async () => {
    await q(`delete from cart_items`)
    const [cart] = await q(`select id from carts where user_id=$1`, [c1.id])
    await q(`insert into cart_items (cart_id, product_id, configuration, quantity) values ($1, $2, $3, 1)`, [cart.id, prod.id, JSON.stringify(c)])
    return (await q(`select * from place_order('cash_on_delivery', $1)`, [JSON.stringify({ full_name: 'M', line1: 'V', city: 'B', postal_code: '70100' })]))[0]
  })
  await expectError('elementi rifiutati se il prodotto non li consente', () => place(cfg(two)), 'elements_not_allowed')
  await q(`update products set free_elements_max = 2, free_logo_price = 2, free_sponsor_price = 3.5 where id = $1`, [prod.id])
  const [{ unit }] = await as(null, () => q(`select compute_unit_price($1, $2) unit`, [prod.id, JSON.stringify(cfg(two))]))
  Number(unit) === 37 ? ok('prezzo: 31,50 + logo 2,00 + sponsor 3,50 = 37,00') : fail(`unit ${unit}`)
  await expectError('troppi elementi', () => place(cfg([...two, el('logo', 'back', `${c1.id}/graphics/x.png`)])), 'too_many_elements')
  await expectError('larghezza fuori dai limiti', () => place(cfg([el('logo', 'front', `${c1.id}/graphics/l.png`, 80)])), 'invalid_element')
  await q(`update products set free_zones = '{front,back}' where id = $1`, [prod.id])
  await expectError('zona non consentita', () => place(cfg(two)), 'invalid_element')
  await q(`update products set free_zones = '{front,back,sleeve_left,sleeve_right}' where id = $1`, [prod.id])
  await expectError('file di un altro utente rifiutato', () => place(cfg([el('logo', 'front', `${c2.id}/graphics/l.png`)])), 'invalid_asset_path')
  const o = await place(cfg(two))
  const rows = await q(`select area_name, area_type, side, asset_meta from order_item_customizations c join order_items i on i.id = c.order_item_id where i.order_id = $1 and (c.asset_meta->>'free')::boolean order by area_name`, [o.order_id])
  rows.length === 2 && rows[0].area_name === 'Logo 1' && rows[0].side === 'front' && rows[1].asset_meta.zone === 'sleeve_left' && rows[1].side === null && Number(rows[0].asset_meta.widthCm) === 10
    ? ok(`ordine ${o.reference}: elementi salvati con zona e misure in cm`) : fail(JSON.stringify(rows))
  const [{ subtotal }] = await q(`select subtotal from orders where id = $1`, [o.order_id])
  Number(subtotal) === 74 ? ok('totale ricalcolato dal DB con gli elementi (2 × 37,00)') : fail(`subtotal ${subtotal}`)
  await q(`update products set free_elements_max = 0, free_logo_price = 0, free_sponsor_price = 0 where id = $1`, [prod.id])
}

console.log('\nGrafica all-over, nuovi modelli e immagini per colore')
{
  const asset = (p) => ({ bucket: 'customer-uploads', path: `${p}`, name: 'g.png' })
  const cfg = (allOver) => ({ ...config, roster: [{ id: '1', size: 'M', quantity: 1 }, { id: '2', size: 'L', quantity: 1 }], allOver })
  const place = (c, product = prod.id) => as(c1.id, async () => {
    await q(`delete from cart_items`)
    const [cart] = await q(`select id from carts where user_id=$1`, [c1.id])
    await q(`insert into cart_items (cart_id, product_id, configuration, quantity) values ($1, $2, $3, 1)`, [cart.id, product, JSON.stringify(c)])
    return (await q(`select * from place_order('cash_on_delivery', $1)`, [JSON.stringify({ full_name: 'M', line1: 'V', city: 'B', postal_code: '70100' })]))[0]
  })
  const one = [{ asset: asset(`${c1.id}/graphics/all.png`), overrides: { back: asset(`${c1.id}/graphics/back.png`), sleeve_left: asset(`${c1.id}/graphics/sl.png`) } }]
  await expectError('all-over rifiutato se il prodotto non lo consente', () => place(cfg(one)), 'all_over_not_allowed')
  await q(`update products set all_over_enabled = true, all_over_price = 6 where id = $1`, [prod.id])
  const [{ unit }] = await as(null, () => q(`select compute_unit_price($1, $2) unit`, [prod.id, JSON.stringify(cfg(one))]))
  Number(unit) === 37.5 ? ok('prezzo: 31,50 + all-over 6,00 = 37,50') : fail(`unit ${unit}`)
  await expectError('sostituzione su un pezzo inesistente', () => place(cfg([{ asset: asset(`${c1.id}/graphics/all.png`), overrides: { collar: asset(`${c1.id}/graphics/x.png`) } }])), 'invalid_all_over')
  await expectError('due grafiche all-over sullo stesso capo', () => place(cfg([...one, ...one])), 'invalid_all_over')
  await expectError('componente indicato su un capo singolo', () => place(cfg([{ ...one[0], kitItemId: '00000000-0000-0000-0000-000000000000' }])), 'invalid_all_over')
  await expectError('file all-over di un altro utente', () => place(cfg([{ asset: asset(`${c2.id}/graphics/all.png`) }])), 'invalid_asset_path')
  await expectError('sostituzione con file di un altro utente', () => place(cfg([{ asset: asset(`${c1.id}/graphics/all.png`), overrides: { front: asset(`${c2.id}/x.png`) } }])), 'invalid_asset_path')
  const o = await place(cfg(one))
  const rows = await q(`select area_name, area_type, side, asset_path, asset_meta from order_item_customizations c join order_items i on i.id = c.order_item_id where i.order_id = $1 and c.area_type = 'all_over' order by area_name`, [o.order_id])
  rows.length === 3 && rows[0].area_name === 'Grafica all-over' && rows[0].side === null
    && rows[1].area_name === 'Grafica all-over · dietro' && rows[1].side === 'back' && rows[1].asset_path.endsWith('back.png')
    && rows[2].asset_meta.zone === 'sleeve_left' && rows[2].asset_meta.allOver === true
    ? ok(`ordine ${o.reference}: grafica all-over e sostituzioni salvate per pezzo`) : fail(JSON.stringify(rows))
  const [{ subtotal }] = await q(`select subtotal from orders where id = $1`, [o.order_id])
  Number(subtotal) === 75 ? ok('totale ricalcolato dal DB con l’all-over (2 × 37,50)') : fail(`subtotal ${subtotal}`)
  await q(`update products set all_over_enabled = false, all_over_price = 0 where id = $1`, [prod.id])

  // kit: una grafica per componente, componente obbligatorio e del kit
  const { kit, kitItem } = await as(admin.id, async () => {
    const [kit] = await q(`insert into products (name, slug, product_type, base_price, is_published, all_over_enabled, all_over_price) values ('Kit test', 'kit-test', 'kit', 30, true, true, 4) returning id`)
    const [kitItem] = await q(`insert into kit_items (kit_id, label, model_shape, sizes) values ($1, 'Pantalone tuta', 'track_pants', '{M}') returning id`, [kit.id])
    return { kit, kitItem }
  })
  ok('nuovi modelli 3D: componente "track_pants" accettato')
  const kitCfg = (allOver) => ({ version: 1, optionValueIds: [], areas: {}, roster: [{ id: '1', sizes: { [kitItem.id]: 'M' }, quantity: 1 }], allOver })
  await expectError('kit: all-over senza componente', () => place(kitCfg([{ asset: asset(`${c1.id}/graphics/k.png`) }]), kit.id), 'invalid_all_over')
  const ko = await place(kitCfg([{ kitItemId: kitItem.id, asset: asset(`${c1.id}/graphics/k.png`) }]), kit.id)
  const [krow] = await q(`select area_name from order_item_customizations c join order_items i on i.id = c.order_item_id where i.order_id = $1 and c.area_type = 'all_over'`, [ko.order_id])
  krow?.area_name === 'Grafica all-over · Pantalone tuta' ? ok('kit: grafica all-over per componente, con il nome del componente') : fail(JSON.stringify(krow))
  await q(`update kit_items set all_over_enabled = false where id = $1`, [kitItem.id])
  await expectError('kit: all-over su un componente non abilitato', () => place(kitCfg([{ kitItemId: kitItem.id, asset: asset(`${c1.id}/graphics/k.png`) }]), kit.id), 'invalid_all_over')
  await q(`update kit_items set all_over_enabled = true where id = $1`, [kitItem.id])
  await as(c1.id, () => q(`delete from cart_items`))

  // immagini per colore
  const [img] = await as(admin.id, () => q(`insert into product_images (product_id, storage_path, variant_id) values ($1, 'products/nero.webp', $2) returning id`, [prod.id, variant.id]))
  const pubImg = await as(null, () => q(`select variant_id from product_images where id = $1`, [img.id]))
  pubImg[0]?.variant_id === variant.id ? ok('immagine associata a un colore, leggibile dal pubblico') : fail(JSON.stringify(pubImg))
  const [otherVariant] = await as(admin.id, () => q(`insert into product_variants (product_id, name, color_hex) values ($1, 'Rosso', '#C62828') returning id`, [kit.id]))
  await expectError('immagine con il colore di un altro prodotto rifiutata', () => as(admin.id, () => q(`insert into product_images (product_id, storage_path, variant_id) values ($1, 'x.webp', $2)`, [prod.id, otherVariant.id])), 'image_variant_mismatch')
  await as(admin.id, () => q(`delete from product_variants where id = $1`, [variant.id]))
  const [afterDel] = await q(`select variant_id from product_images where id = $1`, [img.id])
  afterDel.variant_id === null ? ok('colore eliminato: l’immagine torna valida per tutti i colori') : fail(JSON.stringify(afterDel))
}

console.log('\nFornitura: disponibilità immediata / print-on-demand')
{
  const place = (c) => as(c1.id, async () => {
    await q(`delete from cart_items`)
    const [cart] = await q(`select id from carts where user_id=$1`, [c1.id])
    await q(`insert into cart_items (cart_id, product_id, configuration, quantity) values ($1, $2, $3, 1)`, [cart.id, prod.id, JSON.stringify(c)])
    return (await q(`select * from place_order('cash_on_delivery', $1)`, [JSON.stringify({ full_name: 'M', line1: 'V', city: 'B', postal_code: '70100' })]))[0]
  })
  const cfg = { ...config, variantId: null, roster: [{ id: '1', size: 'M', quantity: 1 }, { id: '2', size: 'L', quantity: 1 }] }
  const [{ supply_mode: def }] = await q(`select supply_mode from products where id = $1`, [prod.id])
  def === 'immediate' ? ok('prodotto in disponibilità immediata per impostazione predefinita') : fail(def)
  await as(admin.id, () => q(`update products set supply_mode = 'on_demand' where id = $1`, [prod.id]))
  const anon = await as(null, () => q(`select supply_mode from products where id = $1`, [prod.id]))
  anon[0]?.supply_mode === 'on_demand' ? ok('fornitura leggibile dal pubblico (sezioni del catalogo)') : fail(JSON.stringify(anon))
  const o = await place(cfg)
  const [it] = await q(`select supply_mode from order_items where order_id = $1`, [o.order_id])
  it.supply_mode === 'on_demand' ? ok('riga d’ordine marcata print-on-demand (da ordinare al fornitore)') : fail(JSON.stringify(it))
  const [dup2] = await as(admin.id, () => q(`select admin_duplicate_product($1) id`, [prod.id]))
  const [d2] = await q(`select supply_mode from products where id = $1`, [dup2.id])
  d2.supply_mode === 'on_demand' ? ok('la duplicazione copia la fornitura') : fail(JSON.stringify(d2))
  await as(admin.id, () => q(`update products set supply_mode = 'immediate' where id = $1`, [prod.id]))
  const [it2] = await q(`select supply_mode from order_items where order_id = $1`, [o.order_id])
  it2.supply_mode === 'on_demand' ? ok('la riga conserva la fornitura del momento dell’ordine') : fail(JSON.stringify(it2))
  await as(c1.id, () => q(`delete from cart_items`))
}

console.log('\nAree di stampa, tecniche, fasce e colori per sezione')
{
  const techs = await as(null, () => q(`select code, min_price, max_price, all_over_only from print_techniques order by sort_order`))
  techs.length === 4 && Number(techs[0].min_price) === 1.5 && Number(techs[0].max_price) === 5 && techs[3].all_over_only
    ? ok('tecniche: serigrafia, DTF, ricamo (1,50–5,00 €) e sublimazione solo all-over') : fail(JSON.stringify(techs))
  const { p2 } = await as(admin.id, async () => {
    const [p2] = await q(`insert into products (name, slug, base_price, is_published) values ('Felpa aree', 'felpa-aree', 10, true) returning id`)
    await q(`insert into print_zones (product_id, zone, x_cm, y_cm, width_cm, height_cm, max_items, techniques) values ($1, 'front', -15, 5, 30, 20, 2, '{screen,dtf,sublimation}')`, [p2.id])
    await q(`insert into print_zones (product_id, zone, x_cm, y_cm, width_cm, height_cm, max_items, allow_text, techniques) values ($1, 'sleeve_left', -5, 3, 10, 10, 1, false, '{embroidery}')`, [p2.id])
    return { p2 }
  })
  ok('admin definisce le zone di stampa (area massima, numero, categorie, tecniche)')
  const pubZones = await as(null, () => q(`select zone from print_zones where product_id = $1`, [p2.id]))
  pubZones.length === 2 ? ok('zone di stampa leggibili dal pubblico') : fail(JSON.stringify(pubZones))

  const g = (over) => ({ id: 'g' + Math.random(), kind: 'graphic', zone: 'front', technique: 'dtf', asset: { bucket: 'customer-uploads', path: `${c1.id}/graphics/g.png`, name: 'g.png' }, xCm: -7, yCm: 10, widthCm: 10, heightCm: 10, rotation: 0, ...over })
  const t = (over) => ({ id: 't' + Math.random(), kind: 'text', zone: 'front', technique: 'screen', text: 'ROSSI', font: 'block', color: '#FFFFFF', xCm: 4, yCm: 20, widthCm: 20, heightCm: 5, rotation: 0, ...over })
  const cfg = (elements, extra = {}) => ({ version: 1, optionValueIds: [], areas: {}, roster: [], elements, ...extra })
  const price = async (c) => Number((await as(null, () => q(`select compute_unit_price($1, $2) u`, [p2.id, JSON.stringify(c)])))[0].u)
  const place = (c) => as(c1.id, async () => {
    await q(`delete from cart_items`)
    const [cart] = await q(`select id from carts where user_id=$1`, [c1.id])
    await q(`insert into cart_items (cart_id, product_id, configuration, quantity) values ($1, $2, $3, 1)`, [cart.id, p2.id, JSON.stringify(c)])
    return (await q(`select * from place_order('cash_on_delivery', $1)`, [JSON.stringify({ full_name: 'M', line1: 'V', city: 'B', postal_code: '70100' })]))[0]
  })

  // 10×10 = 100 cm² su 30×20 = 600 cm²: 1,50 + 100/600 × 3,50 = 2,08
  ;(await price(cfg([g()]))) === 12.08 ? ok('prezzo in base all’area: 10 + 1,50 + (100/600) × 3,50 = 12,08') : fail(String(await price(cfg([g()]))))
  ;(await price(cfg([g({ widthCm: 30, heightCm: 20, xCm: 0, yCm: 15 })]))) === 15 ? ok('area massima piena: prezzo massimo (5,00)') : fail('max')
  await expectError('area fuori dall’area massima', () => place(cfg([g({ xCm: 12 })])), 'element_outside_zone')
  await expectError('aree sovrapposte', () => place(cfg([g(), g({ xCm: -3 })])), 'elements_overlap')
  await expectError('tecnica non ammessa nella zona', () => place(cfg([g({ technique: 'embroidery' })])), 'technique_not_allowed')
  await expectError('sublimazione senza all-over', () => place(cfg([g({ technique: 'sublimation' })])), 'technique_not_allowed')
  await expectError('testo dove sono ammesse solo grafiche', () => place(cfg([t({ zone: 'sleeve_left', technique: 'embroidery', xCm: 0, yCm: 8, widthCm: 8, heightCm: 2 })])), 'category_not_allowed')
  await expectError('troppe aree nella zona', () => place(cfg([g({ xCm: -10, widthCm: 8, heightCm: 8 }), g({ xCm: 0, widthCm: 8, heightCm: 8 }), g({ xCm: 10, widthCm: 8, heightCm: 8 })])), 'too_many_in_zone')
  await expectError('testo vuoto rifiutato', () => place(cfg([t({ text: '  ' })])), 'invalid_element')
  await expectError('zona non prevista', () => place(cfg([g({ zone: 'back' })])), 'zone_not_allowed')
  // ruotata di 90°: l'ingombro diventa 5 × 20 e sta nell'area (y 5–25)
  const rot = t({ xCm: 0, yCm: 15, widthCm: 20, heightCm: 5, rotation: 90 })
  const o = await place(cfg([g({ xCm: -10, yCm: 10, widthCm: 8, heightCm: 8 }), rot]))
  const rows = await q(`select area_name, area_type, asset_meta from order_item_customizations c join order_items i on i.id = c.order_item_id where i.order_id = $1 order by area_name`, [o.order_id])
  rows.length === 2 && rows[0].area_name === 'Grafica 1' && rows[0].asset_meta.technique === 'dtf' && rows[1].area_type === 'text' && rows[1].asset_meta.text === 'ROSSI' && Number(rows[1].asset_meta.price) === 2.08
    ? ok(`ordine ${o.reference}: grafica DTF e testo serigrafato (ruotato) salvati con tecnica, misure e prezzo`) : fail(JSON.stringify(rows))

  // fasce
  await expectError('fascia non attiva sul prodotto', () => place(cfg([], { bands: [{ mode: 'color', color: '#C62828' }] })), 'invalid_band')
  await as(admin.id, () => q(`update products set band_enabled = true, band_price = 1.5 where id = $1`, [p2.id]))
  ;(await price(cfg([], { bands: [{ mode: 'color', color: '#C62828' }] }))) === 11.5 ? ok('fascia colorata: +1,50 €') : fail('band price')
  await expectError('fascia con colore non valido', () => place(cfg([], { bands: [{ mode: 'color', color: 'rosso' }] })), 'invalid_band')
  await expectError('fascia con grafica di un altro utente', () => place(cfg([], { bands: [{ mode: 'graphic', asset: { bucket: 'customer-uploads', path: `${c2.id}/x.png` } }] })), 'invalid_asset_path')
  const ob = await place(cfg([], { bands: [{ mode: 'graphic', asset: { bucket: 'customer-uploads', path: `${c1.id}/graphics/band.png` } }] }))
  const [band] = await q(`select area_name, asset_meta from order_item_customizations c join order_items i on i.id = c.order_item_id where i.order_id = $1`, [ob.order_id])
  band?.asset_meta.band === true && band.asset_meta.mode === 'graphic' ? ok('fascia stampata salvata con l’ordine') : fail(JSON.stringify(band))

  // colori per sezione nell'all-over e sublimazione con all-over attivo
  await as(admin.id, () => q(`update products set all_over_enabled = true where id = $1`, [p2.id]))
  const ao = (colors) => [{ asset: { bucket: 'customer-uploads', path: `${c1.id}/graphics/all.png` }, colors }]
  await expectError('colore per sezione non valido', () => place(cfg([], { allOver: ao({ collar: '#000000' }) })), 'invalid_all_over')
  const oc = await place(cfg([g({ technique: 'sublimation' })], { allOver: ao({ sleeve_left: '#1E4FD8', front: '#C62828' }) }))
  const colorRows = await q(`select area_name, asset_meta from order_item_customizations c join order_items i on i.id = c.order_item_id where i.order_id = $1 and (c.asset_meta->>'color') is not null order by area_name`, [oc.order_id])
  colorRows.length === 2 && colorRows[0].area_name === 'Colore · davanti' && colorRows[1].asset_meta.color === '#1E4FD8'
    ? ok('colori per sezione salvati (davanti, manica sinistra); sublimazione ammessa con all-over') : fail(JSON.stringify(colorRows))

  // duplicazione e pezzi gamba
  const [dup3] = await as(admin.id, () => q(`select admin_duplicate_product($1) id`, [p2.id]))
  const [{ n: dz }] = await q(`select count(*)::int n from print_zones where product_id = $1`, [dup3.id])
  dz === 2 ? ok('la duplicazione copia le zone di stampa') : fail(`zone copiate ${dz}`)
  const [set] = await as(admin.id, () => q(`insert into pattern_sets (product_id, reference_size) values ($1, 'M') returning id`, [p2.id]))
  await as(admin.id, () => q(`insert into pattern_pieces (pattern_set_id, size, piece, name, outline) values ($1, 'M', 'leg_left', 'Gamba sinistra', '[[0,0],[500,0],[500,500]]')`, [set.id]))
  ok('pezzo "gamba" del pantaloncino accettato')
  await as(c1.id, () => q(`delete from cart_items`))
}

console.log('\nCategorie multiple e disponibilità per colore')
{
  const { p, volley, basket } = await as(admin.id, async () => {
    const [volley] = await q(`insert into categories (name, slug) values ('Volley', 'volley') returning id`)
    const [basket] = await q(`insert into categories (name, slug) values ('Basket', 'basket') returning id`)
    const [p] = await q(`insert into products (name, slug, category_id, base_price, is_published) values ('Felpa sport', 'felpa-sport', $1, 15, true) returning id`, [volley.id])
    await q(`insert into product_categories (product_id, category_id) values ($1, $2)`, [p.id, basket.id])
    await q(`insert into product_variants (product_id, name, color_hex, availability) values ($1, 'Viola', '#772287', 'on_request')`, [p.id])
    return { p, volley, basket }
  })
  const cats = await as(null, () => q(`select category_id from product_categories where product_id = $1`, [p.id]))
  cats.length === 2 ? ok('la categoria principale entra da sola tra le categorie; l’anonimo le vede') : fail(`categorie ${cats.length}`)
  const inBasket = await as(null, () => q(`select p.id from products p join product_categories pc on pc.product_id = p.id where pc.category_id = $1`, [basket.id]))
  inBasket.length === 1 ? ok('articolo trovato anche nella seconda categoria') : fail('filtro categoria secondaria')
  await expectError('cliente non può cambiare le categorie', () => as(c1.id, () => q(`insert into product_categories (product_id, category_id) values ($1, $2)`, [prod.id, volley.id])))
  const [v] = await as(null, () => q(`select availability from product_variants where product_id = $1`, [p.id]))
  v?.availability === 'on_request' ? ok('colore su richiesta') : fail(JSON.stringify(v))
  const [dup] = await as(admin.id, () => q(`select admin_duplicate_product($1) id`, [p.id]))
  const [{ n: dc }] = await q(`select count(*)::int n from product_categories where product_id = $1`, [dup.id])
  const [dv] = await q(`select availability from product_variants where product_id = $1`, [dup.id])
  dc === 2 && dv.availability === 'on_request' ? ok('la duplicazione copia categorie e disponibilità dei colori') : fail(`duplicato: ${dc} categorie, ${dv?.availability}`)
  await as(admin.id, () => q(`update products set is_published = false where id = $1`, [p.id]))
  const hidden = await as(null, () => q(`select 1 from product_categories where product_id = $1`, [p.id]))
  hidden.length === 0 ? ok('categorie di un articolo non pubblicato nascoste') : fail('categorie visibili')
}

console.log('\nPiù aree per lato e personalizzazione su consulenza')
{
  const { p3 } = await as(admin.id, async () => {
    const [p3] = await q(`insert into products (name, slug, base_price, is_published, model_shape) values ('Zaino aree', 'zaino-aree', 20, true, 'backpack') returning id`)
    await q(`insert into print_zones (product_id, zone, slot, label, x_cm, y_cm, width_cm, height_cm, max_items, techniques) values
      ($1, 'front', 'top', 'Frontale superiore', -14, 4, 28, 25, 2, '{screen,dtf}'),
      ($1, 'front', 'bottom', 'Frontale inferiore', -14, 33, 28, 11, 1, '{dtf}'),
      ($1, 'sleeve_left', 'top', 'Laterale destro superiore', -8, 6, 16, 23, 1, '{dtf}')`, [p3.id])
    return { p3 }
  })
  ok('admin definisce più aree con nome sullo stesso lato')
  await expectError('due aree con la stessa chiave sullo stesso lato', () => as(admin.id, () => q(`insert into print_zones (product_id, zone, slot, x_cm, y_cm, width_cm, height_cm, techniques) values ($1, 'front', 'top', 0, 0, 1, 1, '{dtf}')`, [p3.id])), 'duplicate key')
  await expectError('chiave dell’area non valida', () => as(admin.id, () => q(`insert into print_zones (product_id, zone, slot, x_cm, y_cm, width_cm, height_cm, techniques) values ($1, 'back', 'Area Alta', 0, 0, 1, 1, '{dtf}')`, [p3.id])), 'check constraint')

  const g = (over) => ({ id: 'g' + Math.random(), kind: 'graphic', zone: 'front', slot: 'top', technique: 'dtf', asset: { bucket: 'customer-uploads', path: `${c1.id}/graphics/g.png`, name: 'g.png' }, xCm: -7, yCm: 10, widthCm: 10, heightCm: 10, rotation: 0, ...over })
  const cfg = (elements, extra = {}) => ({ version: 1, optionValueIds: [], areas: {}, roster: [], elements, ...extra })
  const price = async (c) => Number((await as(null, () => q(`select compute_unit_price($1, $2) u`, [p3.id, JSON.stringify(c)])))[0].u)
  const place = (c) => as(c1.id, async () => {
    await q(`delete from cart_items`)
    const [cart] = await q(`select id from carts where user_id=$1`, [c1.id])
    await q(`insert into cart_items (cart_id, product_id, configuration, quantity) values ($1, $2, $3, 1)`, [cart.id, p3.id, JSON.stringify(c)])
    return (await q(`select * from place_order('cash_on_delivery', $1)`, [JSON.stringify({ full_name: 'M', line1: 'V', city: 'B', postal_code: '70100' })]))[0]
  })

  // 10×10 su 28×25 = 700 cm²: 1,50 + 100/700 × 3,50 = 2,00; su 28×11 = 308 cm²: 1,50 + 100/308 × 3,50 = 2,64
  ;(await price(cfg([g()]))) === 22 ? ok('prezzo sull’area superiore: 20 + 2,00') : fail(String(await price(cfg([g()]))))
  ;(await price(cfg([g({ slot: 'bottom', yCm: 38.5 })]))) === 22.64 ? ok('prezzo sull’area inferiore (più piccola): 20 + 2,64') : fail(String(await price(cfg([g({ slot: 'bottom', yCm: 38.5 })]))))
  await expectError('area senza chiave dove il lato ha solo aree con nome', () => place(cfg([g({ slot: undefined })])), 'zone_not_allowed')
  await expectError('grafica dell’area inferiore posizionata in quella superiore', () => place(cfg([g({ slot: 'bottom' })])), 'element_outside_zone')
  await expectError('tecnica ammessa solo nell’altra area', () => place(cfg([g({ slot: 'bottom', yCm: 38.5, technique: 'screen' })])), 'technique_not_allowed')
  await expectError('numero massimo per area', () => place(cfg([g({ slot: 'bottom', xCm: -8, yCm: 38.5, widthCm: 8, heightCm: 8 }), g({ slot: 'bottom', xCm: 6, yCm: 38.5, widthCm: 8, heightCm: 8 })])), 'too_many_in_zone')
  await expectError('chiave dell’area non testuale', () => place(cfg([g({ slot: 3 })])), 'invalid_element')
  const o = await place(cfg([g(), g({ slot: 'bottom', yCm: 38.5 }), g({ zone: 'sleeve_left', xCm: 0, yCm: 15, widthCm: 8, heightCm: 8 })]))
  const rows = await q(`select asset_meta from order_item_customizations c join order_items i on i.id = c.order_item_id where i.order_id = $1 order by area_name`, [o.order_id])
  const labels = rows.map((r) => `${r.asset_meta.zone}/${r.asset_meta.slot}/${r.asset_meta.zoneLabel}/${r.asset_meta.shape}`).sort().join(', ')
  labels === 'front/bottom/Frontale inferiore/backpack, front/top/Frontale superiore/backpack, sleeve_left/top/Laterale destro superiore/backpack'
    ? ok(`ordine ${o.reference}: tre aree (frontale superiore e inferiore, laterale) salvate con chiave e nome dell’area`) : fail(labels)

  // consulenza: niente personalizzazioni online, ordine neutro ammesso
  await as(admin.id, () => q(`update products set customization_mode = 'consultation' where id = $1`, [p3.id]))
  await expectError('articolo su consulenza: grafiche rifiutate', () => place(cfg([g()])), 'customization_not_allowed')
  await expectError('articolo su consulenza: fasce rifiutate', () => place(cfg([], { bands: [{ mode: 'color', color: '#C62828' }] })), 'customization_not_allowed')
  const neutral = await place(cfg([], { areas: { x: { enabled: false } } }))
  neutral?.order_id ? ok('articolo su consulenza: ordine neutro (solo colore, taglie e quantità) accettato') : fail('ordine neutro')
  await as(admin.id, () => q(`update products set customization_mode = 'online', is_configurable = false where id = $1`, [p3.id]))
  await expectError('articolo non personalizzabile: grafiche rifiutate', () => place(cfg([g()])), 'customization_not_allowed')
  await expectError('modalità di personalizzazione non valida', () => as(admin.id, () => q(`update products set customization_mode = 'offline' where id = $1`, [p3.id])), 'check constraint')
  await as(admin.id, () => q(`update products set customization_mode = 'consultation', is_configurable = true where id = $1`, [p3.id]))

  const [dup] = await as(admin.id, () => q(`select admin_duplicate_product($1) id`, [p3.id]))
  const dz = await q(`select zone, slot, label from print_zones where product_id = $1 order by zone, slot`, [dup.id])
  const [dm] = await q(`select customization_mode from products where id = $1`, [dup.id])
  dz.length === 3 && dz[0].slot === 'bottom' && dz[1].label === 'Frontale superiore' && dm.customization_mode === 'consultation'
    ? ok('la duplicazione copia aree con nome e modalità di personalizzazione') : fail(JSON.stringify({ dz, dm }))
  await as(c1.id, () => q(`delete from cart_items`))
}

console.log('\nNomi e numeri: misure, caratteri e logo nel numero')
{
  const { p4, nameA, numA, logoA } = await as(admin.id, async () => {
    const [p4] = await q(`insert into products (name, slug, base_price, is_published, sizes) values ('Maglia numeri', 'maglia-numeri', 30, true, '{M}') returning id`)
    const [nameA] = await q(`insert into customization_areas (product_id, name, area_type, side, print_width_cm, print_height_cm) values ($1, 'Nome retro', 'text', 'back', 28, 6) returning id`, [p4.id])
    const [numA] = await q(`insert into customization_areas (product_id, name, area_type, side, print_width_cm, print_height_cm) values ($1, 'Numero retro', 'number', 'back', 22, 25) returning id`, [p4.id])
    const [logoA] = await q(`insert into customization_areas (product_id, name, area_type, side, print_width_cm, print_height_cm) values ($1, 'Stemma', 'logo', 'front', 8, 8) returning id`, [p4.id])
    return { p4, nameA, numA, logoA }
  })
  const logo = { bucket: 'customer-uploads', path: `${c1.id}/graphics/stemma.svg`, name: 'stemma.svg', mime: 'image/svg+xml' }
  const cfg = (areas, extra = {}) => ({ version: 1, optionValueIds: [], areas, roster: [{ id: 'r', name: 'Rossi', number: '10', size: 'M', quantity: 1 }], ...extra })
  const on = (x = {}) => ({ enabled: true, ...x })
  const price = async (c) => Number((await as(null, () => q(`select compute_unit_price($1, $2) u`, [p4.id, JSON.stringify(c)])))[0].u)
  const place = (c) => as(c1.id, async () => {
    await q(`delete from cart_items`)
    const [cart] = await q(`select id from carts where user_id=$1`, [c1.id])
    await q(`insert into cart_items (cart_id, product_id, configuration, quantity) values ($1, $2, $3, 1)`, [cart.id, p4.id, JSON.stringify(c)])
    return (await q(`select * from place_order('cash_on_delivery', $1)`, [JSON.stringify({ full_name: 'M', line1: 'V', city: 'B', postal_code: '70100' })]))[0]
  })

  await expectError('numero più alto dell’area', () => place(cfg({ [numA.id]: on({ heightCm: 30 }) })), 'invalid_text_size')
  await expectError('nome sotto 1 cm', () => place(cfg({ [nameA.id]: on({ widthCm: 0.5 }) })), 'invalid_text_size')
  await expectError('misure su un’area logo', () => place(cfg({ [logoA.id]: on({ widthCm: 5, asset: logo }) })), 'invalid_text_size')
  await expectError('misura non numerica', () => place(cfg({ [numA.id]: on({ heightCm: '20' }) })), 'invalid_text_size')
  await expectError('carattere non disponibile', () => place(cfg({ [numA.id]: on() }, { textStyle: { color: '#FFFFFF', outline: null, font: 'comic' } })), 'invalid_text_style')
  await expectError('logo nei numeri senza numeri attivi', () => place(cfg({ [nameA.id]: on() }, { numberLogo: logo })), 'invalid_number_logo')
  await expectError('logo nei numeri senza file', () => place(cfg({ [numA.id]: on() }, { numberLogo: { name: 'x' } })), 'invalid_number_logo')
  await expectError('logo nei numeri di un altro utente', () => place(cfg({ [numA.id]: on() }, { numberLogo: { ...logo, path: `${c2.id}/graphics/x.svg` } })), 'invalid_asset_path')

  const style = { color: '#0E0E10', outline: null, font: 'condensed', numberFont: 'wide' }
  const good = cfg({ [nameA.id]: on({ widthCm: 24, heightCm: 5 }), [numA.id]: on({ widthCm: 22, heightCm: 20 }) }, { textStyle: style, numberLogo: logo })
  ;(await price(good)) === (await price(cfg({ [nameA.id]: on(), [numA.id]: on() })))
    ? ok('il logo nei numeri e le misure non cambiano il prezzo') : fail(`${await price(good)}`)
  const o = await place(good)
  const rows = await q(`select area_name, area_type, asset_path, asset_meta from order_item_customizations c join order_items i on i.id = c.order_item_id where i.order_id = $1 order by area_name`, [o.order_id])
  const by = (n) => rows.find((r) => r.area_name === n)
  const num = by('Numero retro'), nm = by('Nome retro'), lg = by('Logo nei numeri')
  num?.asset_meta.heightCm === 20 && num.asset_meta.widthCm === 22 && num.asset_meta.font === 'wide' && num.asset_meta.numberLogo === true
    && nm?.asset_meta.heightCm === 5 && nm.asset_meta.font === 'condensed' && nm.asset_meta.numberLogo === undefined
    && lg?.area_type === 'logo' && lg.asset_path === logo.path && lg.asset_meta.numberLogo === true
    ? ok(`ordine ${o.reference}: misure e caratteri di nome e numero, logo nei numeri con il suo file`) : fail(JSON.stringify(rows))
  const o2 = await place(cfg({ [numA.id]: on() }))
  const [plain] = await q(`select asset_meta from order_item_customizations c join order_items i on i.id = c.order_item_id where i.order_id = $1`, [o2.order_id])
  Number(plain?.asset_meta.heightCm) === 25 && Number(plain.asset_meta.widthCm) === 22 && plain.asset_meta.font === undefined
    ? ok('senza scelta: misure dell’area nel dettaglio, numero pulito') : fail(JSON.stringify(plain))

  await as(admin.id, () => q(`update products set customization_mode = 'consultation' where id = $1`, [p4.id]))
  await expectError('articolo su consulenza: logo nei numeri rifiutato', () => place(cfg({}, { numberLogo: logo })), 'customization_not_allowed')
  await as(c1.id, () => q(`delete from cart_items`))
}

console.log('\nListino kit gara: IVA, composizioni, supplementi, promo e bozze grafiche')
{
  const { kit, top, short, full, mix, soloTop, soloShort, zoneTop } = await as(admin.id, async () => {
    const [kit] = await q(`insert into products (name, slug, product_type, base_price, is_published, all_over_enabled, all_over_price, size_surcharges, small_order_qty, small_order_surcharge, promo_free_every)
      values ('Divisa test', 'divisa-test', 'kit', 10, true, true, 0, '{"3XL":3,"4XL":3,"5XL":3}', 5, 5, 30) returning id`)
    const [top] = await q(`insert into kit_items (kit_id, label, model_shape, sizes, sort_order) values ($1, 'Maglia', 'tshirt', '{S,M,L,3XL,5XL}', 0) returning id`, [kit.id])
    const [short] = await q(`insert into kit_items (kit_id, label, model_shape, sizes, sort_order) values ($1, 'Pantaloncino', 'shorts', '{S,M,L,3XL}', 1) returning id`, [kit.id])
    const [zoneTop] = await q(`insert into print_zones (product_id, kit_item_id, zone, x_cm, y_cm, width_cm, height_cm, max_items, techniques) values ($1, $2, 'front', -15, 5, 30, 40, 20, '{sublimation}') returning id`, [kit.id, top.id])
    await q(`insert into print_zones (product_id, kit_item_id, zone, x_cm, y_cm, width_cm, height_cm, max_items, techniques) values ($1, $2, 'front', -12, 3, 11, 11, 20, '{sublimation}')`, [kit.id, short.id])
    const [opt] = await q(`insert into product_options (product_id, name, is_required) values ($1, 'Composizione', true) returning id`, [kit.id])
    const val = async (label, delta, modes) => (await q(`insert into product_option_values (option_id, label, price_delta, kit_modes) values ($1, $2, $3, $4) returning id`, [opt.id, label, delta, JSON.stringify(modes)]))[0].id
    return {
      kit, top, short, zoneTop,
      full: await val('Completo Full', 13, {}),
      mix: await val('Completo Mix', 8, { [short.id]: 'plain' }),
      soloTop: await val('Solo maglia', 5, { [short.id]: 'off' }),
      soloShort: await val('Solo pantaloncino', 0, { [top.id]: 'off' }),
    }
  })
  await expectError('composizione con un valore diverso da plain/off rifiutata', () => as(admin.id, () => q(`update product_option_values set kit_modes = $1 where id = $2`, [JSON.stringify({ [top.id]: 'boh' }), full])))
  const roster = (n, sizes, extra = {}) => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, number: String(i + 1), sizes: sizes(i), quantity: 1, ...extra }))
  const both = (a = 'M', b = 'M') => () => ({ [top.id]: a, [short.id]: b })
  const kcfg = (val, rows, extra = {}) => ({ version: 1, optionValueIds: [val], areas: {}, roster: rows, ...extra })
  const qty = (c) => c.roster.reduce((s, r) => s + r.quantity, 0)
  const lp = async (c) => (await as(null, () => q(`select line_pricing($1, $2, $3) p`, [kit.id, JSON.stringify(c), qty(c)])))[0].p
  const place = (c, method = 'cash_on_delivery') => as(c1.id, async () => {
    await q(`delete from cart_items`)
    const [cart] = await q(`select id from carts where user_id=$1`, [c1.id])
    await q(`insert into cart_items (cart_id, product_id, configuration, quantity) values ($1, $2, $3, 1)`, [cart.id, kit.id, JSON.stringify(c)])
    return (await q(`select * from place_order($1, $2)`, [method, JSON.stringify({ full_name: 'M', line1: 'V', city: 'B', postal_code: '70100' })]))[0]
  })

  const p10 = await lp(kcfg(full, roster(10, both())))
  Number(p10.unit) === 23 && Number(p10.total) === 230 && Number(p10.smallOrderSurcharge) === 0 && p10.promoFree === 0
    ? ok('Completo Full: 23 € a completo, 10 completi = 230 €') : fail(JSON.stringify(p10))
  const mixP = await lp(kcfg(mix, roster(6, both())))
  const topP = await lp(kcfg(soloTop, roster(6, () => ({ [top.id]: 'M' }))))
  const shortP = await lp(kcfg(soloShort, roster(6, () => ({ [short.id]: 'M' }))))
  Number(mixP.unit) === 18 && Number(topP.unit) === 15 && Number(shortP.unit) === 10
    ? ok('Completo Mix 18 €, solo maglia 15 €, solo pantaloncino 10 €') : fail(`${mixP.unit} ${topP.unit} ${shortP.unit}`)
  const big = await lp(kcfg(full, roster(6, (i) => (i === 0 ? { [top.id]: '3XL', [short.id]: '3XL' } : i === 1 ? { [top.id]: '5XL', [short.id]: 'L' } : { [top.id]: 'M', [short.id]: 'M' }))))
  Number(big.sizeSurcharge) === 6 && big.sizeSurchargeQty === 2 && Number(big.total) === 144
    ? ok('taglie 3XL–5XL: +3 € una volta per completo (2 completi → +6, totale 144)') : fail(JSON.stringify(big))
  const offSize = await lp(kcfg(soloShort, roster(6, (i) => ({ [short.id]: i === 0 ? '3XL' : 'M' }))))
  Number(offSize.sizeSurcharge) === 3 ? ok('solo pantaloncino 3XL: supplemento sul pantaloncino') : fail(JSON.stringify(offSize))
  const small = await lp(kcfg(full, roster(4, both())))
  Number(small.smallOrderSurcharge) === 20 && Number(small.total) === 112
    ? ok('integrazione da 4 completi: +5 € a pezzo (4 × 28 = 112)') : fail(JSON.stringify(small))
  const five = await lp(kcfg(full, roster(5, both())))
  Number(five.smallOrderSurcharge) === 0 && Number(five.total) === 115 ? ok('da 5 pezzi: prezzo di listino') : fail(JSON.stringify(five))
  const p30 = await lp(kcfg(full, roster(30, both())))
  const p60 = await lp(kcfg(mix, roster(61, both())))
  const t30 = await lp(kcfg(soloTop, roster(30, () => ({ [top.id]: 'M' }))))
  p30.promoFree === 1 && Number(p30.total) === 667 && p60.promoFree === 2 && Number(p60.total) === 18 * 59 && t30.promoFree === 0 && Number(t30.total) === 450
    ? ok('promo squadra: 30 completi → 1 omaggio (667 €), 61 Mix → 2 omaggi, solo maglie nessun omaggio') : fail(`${JSON.stringify(p30)} ${JSON.stringify(p60)} ${JSON.stringify(t30)}`)

  // composizioni: capi esclusi o in tinta unita non si personalizzano; taglie solo dei capi presenti
  const el = (kitItemId) => ({ id: 'e1', kind: 'logo', zone: 'front', kitItemId, xCm: 0, yCm: 3, widthCm: 6, heightCm: 6, rotation: 0, technique: 'sublimation', asset: { bucket: 'customer-uploads', path: `${c1.id}/graphics/l.png`, name: 'l.png', width: 2000, height: 2000 } })
  await expectError('Completo Mix: grafica sul pantaloncino in tinta unita', () => place(kcfg(mix, roster(5, both()), { elements: [el(short.id)] })), 'kit_item_not_included')
  await expectError('Solo maglia: all-over sul pantaloncino escluso', () => place(kcfg(soloTop, roster(5, () => ({ [top.id]: 'M' })), { allOver: [{ kitItemId: short.id, asset: { bucket: 'customer-uploads', path: `${c1.id}/graphics/a.png`, name: 'a.png' } }] })), 'kit_item_not_included')
  await expectError('Solo maglia: taglia del pantaloncino escluso nel roster', () => place(kcfg(soloTop, roster(5, both()))), 'invalid_size')
  await expectError('Completo: taglia del pantaloncino mancante', () => place(kcfg(full, roster(5, () => ({ [top.id]: 'M' })))), 'invalid_size')
  await expectError('taglia non prevista dal componente', () => place(kcfg(full, roster(5, both('M', '5XL')))), 'invalid_size')

  // ordine: prezzo e IVA dal database, dettaglio del prezzo e composizione nello snapshot
  const o = await place(kcfg(mix, roster(4, (i) => (i === 0 ? { [top.id]: '3XL', [short.id]: '3XL' } : { [top.id]: 'M', [short.id]: 'M' }))), 'bank_transfer')
  const [ko] = await q(`select subtotal, vat_rate, vat_amount, total, s.code from orders o join order_statuses s on s.id = o.status_id where o.id = $1`, [o.order_id])
  const [ki] = await q(`select unit_price, line_total, pricing, product_snapshot from order_items where order_id = $1`, [o.order_id])
  // 4 × 18 + 3 (3XL) + 4 × 5 (sotto 5 pezzi) = 95 ; IVA 22% = 20,90
  Number(ko.subtotal) === 95 && Number(ko.vat_rate) === 22 && Number(ko.vat_amount) === 20.9 && Number(ko.total) === 115.9
    ? ok(`ordine ${o.reference}: imponibile 95, IVA 22% 20,90, totale 115,90`) : fail(JSON.stringify(ko))
  Number(ki.pricing?.sizeSurcharge) === 3 && Number(ki.pricing?.smallOrderSurcharge) === 20 && ki.product_snapshot?.kit_modes?.[short.id] === 'plain' && ki.product_snapshot?.kit_items?.length === 2
    ? ok('dettaglio prezzo e composizione salvati nella riga ordine') : fail(JSON.stringify(ki))
  ko.code === 'pending_confirmation' ? ok('ordine in attesa di conferma') : fail(ko.code)

  // bozza grafica
  await db.exec(`grant select, insert, update, delete on storage.objects to authenticated`)
  await expectError('cliente non può caricare bozze', () => as(c1.id, () => q(`select admin_add_proof($1, $2, 'b.pdf', 'application/pdf')`, [o.order_id, `${c1.id}/${o.order_id}/b.pdf`])), 'forbidden')
  await expectError('bozza in una cartella sbagliata', () => as(admin.id, () => q(`select admin_add_proof($1, $2, 'b.pdf', 'application/pdf')`, [o.order_id, `${c2.id}/${o.order_id}/b.pdf`])), 'invalid_asset_path')
  const path1 = `${c1.id}/${o.order_id}/b1.pdf`
  await as(admin.id, () => q(`insert into storage.objects (bucket_id, name) values ('order-proofs', $1)`, [path1]))
  const [{ admin_add_proof: proof1 }] = await as(admin.id, () => q(`select admin_add_proof($1, $2, 'bozza.pdf', 'application/pdf', 'Controlla nomi e numeri')`, [o.order_id, path1]))
  const [st1] = await q(`select s.code from orders o join order_statuses s on s.id = o.status_id where o.id = $1`, [o.order_id])
  st1.code === 'artwork_approval' ? ok('bozza caricata: ordine in "Bozza grafica da approvare"') : fail(st1.code)
  const seen = await as(c1.id, () => q(`select name from storage.objects where bucket_id = 'order-proofs'`))
  const notSeen = await as(c2.id, () => q(`select name from storage.objects where bucket_id = 'order-proofs'`))
  const proofsC2 = await as(c2.id, () => q(`select id from order_proofs`))
  seen.length === 1 && notSeen.length === 0 && proofsC2.length === 0 ? ok('bozza leggibile solo dal cliente dell’ordine (file e scheda)') : fail(`${seen.length} ${notSeen.length} ${proofsC2.length}`)
  await expectError('cliente non può caricare file nelle bozze', () => as(c1.id, () => q(`insert into storage.objects (bucket_id, name) values ('order-proofs', $1)`, [`${c1.id}/${o.order_id}/x.pdf`])))
  await expectError('un altro cliente non risponde alla bozza', () => as(c2.id, () => q(`select respond_to_proof($1, true)`, [proof1])), 'not_found')
  await expectError('modifiche senza nota', () => as(c1.id, () => q(`select respond_to_proof($1, false, '  ')`, [proof1])), 'proof_note_required')
  await as(c1.id, () => q(`select respond_to_proof($1, false, 'Il 10 è BIANCHI')`, [proof1]))
  const [pr1] = await q(`select status, customer_note, decided_via from order_proofs where id = $1`, [proof1])
  const adminN = await q(`select title from notifications where user_id = $1 and title like 'Modifiche alla bozza%'`, [admin.id])
  pr1.status === 'changes_requested' && pr1.decided_via === 'site' && adminN.length === 1 ? ok('cliente chiede modifiche: admin avvisato') : fail(JSON.stringify(pr1))
  await expectError('bozza già decisa', () => as(c1.id, () => q(`select respond_to_proof($1, true)`, [proof1])), 'proof_not_pending')
  const path2 = `${c1.id}/${o.order_id}/b2.png`
  const [{ admin_add_proof: proof2 }] = await as(admin.id, () => q(`select admin_add_proof($1, $2, 'bozza2.png', 'image/png')`, [o.order_id, path2]))
  await as(c1.id, () => q(`select respond_to_proof($1, true)`, [proof2]))
  const [st2] = await q(`select s.code from orders o join order_statuses s on s.id = o.status_id where o.id = $1`, [o.order_id])
  const custN = await as(c1.id, () => q(`select title from notifications where link like $1`, [`%${o.order_id}%`]))
  st2.code === 'confirmed' && custN.length >= 2 ? ok('cliente approva: ordine confermato, notifiche nello storico') : fail(`${st2.code} ${custN.length}`)

  // approvazione ricevuta fuori dal sito (WhatsApp, email)
  const o2 = await place(kcfg(full, roster(5, both())))
  await expectError('cliente non registra approvazioni fuori dal sito', () => as(c1.id, () => q(`select admin_record_proof_decision($1, true)`, [o2.order_id])), 'forbidden')
  await as(admin.id, () => q(`select admin_record_proof_decision($1, true, 'Approvata su WhatsApp')`, [o2.order_id]))
  const [st3] = await q(`select s.code, (select count(*)::int from order_proofs p where p.order_id = o.id and p.status = 'approved' and p.decided_via = 'admin') n from orders o join order_statuses s on s.id = o.status_id where o.id = $1`, [o2.order_id])
  st3.code === 'confirmed' && st3.n === 1 ? ok('approvazione fuori dal sito registrata dall’admin: ordine confermato') : fail(JSON.stringify(st3))

  // configurazioni senza composizione (kit esistenti) ancora valide
  const [oldKit] = await as(admin.id, () => q(`insert into products (name, slug, product_type, base_price, is_published) values ('Kit vecchio', 'kit-vecchio', 'kit', 20, true) returning id`))
  const [oldItem] = await as(admin.id, () => q(`insert into kit_items (kit_id, label, model_shape, sizes) values ($1, 'Maglia', 'tshirt', '{M}') returning id`, [oldKit.id]))
  const [oldTotal] = await as(null, () => q(`select compute_line_total($1, $2, 3) t`, [oldKit.id, JSON.stringify({ version: 1, optionValueIds: [], areas: {}, roster: [{ id: 'a', sizes: { [oldItem.id]: 'M' }, quantity: 3 }] })]))
  Number(oldTotal.t) === 60 ? ok('kit senza regole del listino: prezzo invariato (3 × 20)') : fail(JSON.stringify(oldTotal))
  void zoneTop
  await as(c1.id, () => q(`delete from cart_items`))
}

console.log('\nSeed dimostrativo')
await db.exec(fs.readFileSync(path.join(dir, '..', 'seed_demo.sql'), 'utf8'))
const [demo] = await q(`select p.is_published, (select count(*)::int from customization_areas a where a.product_id = p.id) areas from products p where slug = 'prodotto-dimostrativo'`)
demo && !demo.is_published && demo.areas === 5 ? ok('seed_demo.sql: prodotto di prova non pubblicato con 5 aree') : fail(JSON.stringify(demo))

console.log(failures ? `\n${failures} TEST FALLITI` : '\nTutti i test superati')
process.exit(failures ? 1 : 0)
