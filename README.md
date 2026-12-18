# New Major

Piattaforma web per la **personalizzazione e vendita di divise, abbigliamento e kit da gara sportivi**: sito pubblico, catalogo, configuratore con mockup 3D live, carrello e checkout (pagamento alla consegna o bonifico), area clienti con notifiche interne e backoffice completo.

- **Frontend**: React 19 + React Router 7 + TypeScript, Tailwind CSS, Vite
- **Backend**: Supabase (PostgreSQL, Auth, Storage, Row Level Security, RPC)
- **3D**: React Three Fiber + Three.js (caricato solo nel configuratore)

Documentazione di dettaglio:

| Documento | Contenuto |
| --- | --- |
| [docs/DATABASE.md](docs/DATABASE.md) | Schema, ruoli, RLS, storage, funzioni RPC |
| [docs/CONFIGURATORE.md](docs/CONFIGURATORE.md) | Funzionamento del configuratore, aree, controllo qualità grafiche, prezzi |
| [docs/GUIDA_ADMIN.md](docs/GUIDA_ADMIN.md) | Guida rapida per l’amministratore |

---

## 1. Setup locale

Requisiti: **Node.js 20+** e un progetto **Supabase** (piano gratuito sufficiente).

```powershell
npm install
```

```powershell
Copy-Item .env.example .env
```

Compila `.env`:

| Variabile | Dove trovarla | Note |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Supabase → Project Settings → API → Project URL | |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase → Project Settings → API Keys → *Publishable key* (`sb_publishable_…`) | Chiave pubblica: la sicurezza è garantita dalle policy RLS. Per progetti con chiavi legacy si può usare `VITE_SUPABASE_ANON_KEY` |
| `VITE_SITE_URL` | URL pubblico del sito (es. `https://www.dominio.it`) | Canonical, Open Graph, sitemap |

> **Non inserire mai la `service_role` key nel frontend o nel file `.env` del sito.** Non serve a nessuna funzione della piattaforma.

```powershell
npm run dev
```

Il sito è disponibile su `http://localhost:5173`. Senza variabili Supabase l’app mostra una schermata di configurazione.

### Script disponibili

| Comando | Descrizione |
| --- | --- |
| `npm run dev` | Server di sviluppo |
| `npm run build` | Type-check + build di produzione in `dist/` |
| `npm run preview` | Anteprima della build |
| `npm run typecheck` | Solo controllo TypeScript |
| `npm run test:unit` | Test di importazione dei cartamodelli (DXF di prova con misure note) e, nelle fasi successive, di posizionamento e disposizione dei pezzi |
| `npm run test:db` | Applica le migration su un Postgres embedded (PGlite) e verifica RLS, prezzi lato server e RPC (oltre 100 controlli; i privilegi dei ruoli replicano quelli di un progetto Supabase nuovo) |
| `node scripts/catalog/import_xlsx.mjs <foglio.xlsx>` · `node scripts/catalog/apply.mjs` | Import del catalogo dal foglio Excel: il primo scrive `scripts/catalog/data/catalog.json`, il secondo genera l’SQL idempotente da applicare in un’unica transazione (vedi `docs/GUIDA_ADMIN.md`) |
| `npm run sitemap` | Genera `public/sitemap.xml` e `public/robots.txt` dai contenuti pubblicati |

## 2. Configurazione Supabase

### 2.1 Database

Esegui le migration **in ordine** (cartella `supabase/migrations`):

1. `20261119000001_schema.sql` – tabelle, enum, indici, trigger
2. `20261119000002_rls.sql` – ruoli, profili, Row Level Security
3. `20261119000003_functions.sql` – checkout, prezzi, funzioni admin, audit log
4. `20261119000004_storage.sql` – bucket e policy di Storage
5. `20261119000005_seed_base.sql` – stati ordine, tipologie capo (Smarcata, adidas, Mizuno), impostazioni con i dati aziendali, testi strutturali, pagine legali in bozza
6. `20261119000006_api_grants.sql` – privilegi espliciti per i ruoli `anon` e `authenticated` (i progetti Supabase recenti non li concedono più in automatico sulle nuove tabelle; senza questo file l’API risponde 401)
7. `20261119000007_username_signup.sql` – registrazione con nome utente ed email facoltativa; email e telefono obbligatori al momento dell’ordine
8. `20261120000008_portfolio.sql` – portfolio dei progetti realizzati (post delle squadre mostrati in home); sostituisce la sezione “qualità grafiche” della home
9. `20261124000009_dashboard_period.sql` – riepilogo della dashboard su un periodo a scelta (7 giorni … 24 mesi)
10. `20261125000010_patterns.sql` – cartamodelli dei prodotti (pezzi per taglia in mm) e bucket privato `patterns` per i file CAD
11. `20261125000011_free_elements.sql` – loghi e sponsor liberi (più elementi per capo su davanti, dietro e maniche, prezzo per elemento, posizioni in cm) e zone di stampa pubbliche della taglia di riferimento
12. `20261126000012_models_all_over_images.sql` – nuovi modelli 3D (polo, felpa con cappuccio, giacca e pantalone tuta, giubbotto), grafica all-over scelta dal cliente (prezzo per capo, sostituzioni per pezzo) e immagini prodotto associate a un colore
13. `20261127000013_supply_mode_kit_all_over.sql` – fornitura del prodotto (disponibilità immediata / print-on-demand, copiata sulle righe d’ordine) e grafica all-over limitata ai componenti del kit scelti
14. `20261127000014_print_areas_techniques_bands.sql` – tecniche di stampa con prezzo minimo/massimo (`print_techniques`), aree massime di stampa per prodotto o componente (`print_zones`), aree del cliente con tecnica, misure, testo e rotazione (prezzo in proporzione all’area, controlli dentro l’area e senza sovrapposizioni), fasce su maniche e pantaloncino, colori per sezione nell’all-over, gambe del pantaloncino nei cartamodelli, sagoma `puffer`
15. `20261207000015_catalog_sports_variant_availability.sql` – un articolo in più categorie (sport, `product_categories`), disponibilità per colore, sagome per zaini, calze, leggings e gonne
16. `20261214000016_print_zone_areas_consultation.sql` – più aree di stampa con nome sullo stesso lato (`print_zones.slot`, `label`: es. sopra e sotto la zip di uno zaino, davanti sinistro e destro di una giacca con zip), personalizzazione su consulenza (`products.customization_mode`), rifiuto lato server di grafiche, aree, all-over e fasce per gli articoli non personalizzabili o su consulenza
17. `20261215000017_volley_women_shapes.sql` – sagome `cap_sleeve` (maglia con manichine) e `short_shorts` (pantaloncino corto) della divisa volley femminile
18. `20261215000018_kit_shorts_all_over.sql` – grafica all-over consentita sui pantaloncini dei kit che hanno le due gambe nel cartamodello (solo dati)
19. `20261215000019_kit_shorts_front_zone.sql` – area di stampa del davanti dei pantaloncini dei kit spostata sulla gamba destra, lontano dal numero sulla sinistra (solo dati)
20. `20261217000020_name_number_options.sql` – nomi e numeri: misure scelte dal cliente entro l’area, carattere dei nomi e dei numeri, logo dentro i numeri (gratuito); controlli lato server e dettaglio nell’ordine
21. `20261218000021_price_list_vat_proofs.sql` – prezzi IVA esclusa con IVA calcolata dal database sul totale degli ordini (`settings.tax`, trigger `orders_totals`); composizioni dei kit (`product_option_values.kit_modes`: capo in tinta unita o escluso); regole del listino per prodotto (supplementi per taglia, ordini sotto N pezzi, promo «1 omaggio ogni N», condizioni di fornitura) con `line_pricing` e dettaglio in `order_items.pricing`; bozza grafica da approvare (stato, tabella `order_proofs`, bucket privato `order-proofs`, approvazione dal sito o registrata dall’admin)
22. `20261218000022_kit_gara_price_list.sql` – listino «Kit gara personalizzati – stampa sublimatica» sulle quattro divise (calcio, basket, volley maschile e femminile): composizioni Full/Mix/Solo maglia/Solo pantaloncino, taglie 4XS–5XL con supplementi, riordini, promo squadra, condizioni; WhatsApp, banner promo, FAQ e termini aggiornati (solo dati)

Due modi:

- **SQL Editor** (Dashboard → SQL Editor): incolla ed esegui ogni file nell’ordine indicato.
- **Supabase CLI**:

```powershell
npx supabase link --project-ref IL_TUO_PROJECT_REF
```

```powershell
npx supabase db push
```

Facoltativo: `supabase/seed_demo.sql` crea un **prodotto dimostrativo non pubblicato** (prezzi a 0) per provare subito il configuratore dal backoffice.

### 2.2 Autenticazione

Dashboard → Authentication:

- **URL Configuration** → *Site URL*: l’URL del sito; *Redirect URLs*: aggiungi `https://TUO-DOMINIO/accedi`, `https://TUO-DOMINIO/reimposta-password` e, in sviluppo, `http://localhost:5173/**`.
- **Providers → Email**: abilitato, con **“Confirm email” disattivato**. È obbligatorio: la registrazione non richiede l’email, quindi chi si registra solo con il nome utente non potrebbe confermarla e non riuscirebbe ad accedere.
- **Come funziona l’accesso**: chi si registra senza email riceve in Supabase Auth un indirizzo tecnico `nomeutente@utenti.newmajor.invalid` (dominio riservato `.invalid`: nessuna email può esservi recapitata) e accede con il nome utente. Chi indica l’email accede con l’email e può recuperare la password da solo. Email e telefono vengono comunque richiesti al primo ordine e salvati nel profilo.
- **Email di Supabase Auth (recupero password)**: il mittente predefinito di Supabase recapita solo agli indirizzi dei membri del team del progetto. Per far arrivare il link di recupero password ai clienti va configurato un SMTP proprio (Authentication → Emails → SMTP Settings); senza, il recupero va fatto dall’amministratore (vedi sotto). Per la produzione è consigliato configurare un SMTP proprio (Authentication → Emails → SMTP) per evitare i limiti del mittente predefinito.

### 2.3 Primo account amministratore

1. Registrati dal sito (`/registrati`): bastano nome utente e password.
2. In Supabase → SQL Editor esegui (sostituendo il nome utente):

```sql
update public.profiles set role = 'admin' where username = 'nomeutente';
```

3. Accedi al backoffice su `/admin` (oppure `/admin/accedi`).

Gli amministratori successivi si nominano dal backoffice: **Utenti → scheda utente → Ruolo**.

**Password dimenticata da un utente registrato senza email**: il recupero via email non è possibile. Un amministratore può impostarne una nuova da SQL Editor (comunicandola poi al cliente):

```sql
update auth.users
set encrypted_password = extensions.crypt('NuovaPasswordProvvisoria', extensions.gen_salt('bf'))
where email = 'nomeutente@utenti.newmajor.invalid';
```

## 3. Deploy

Il progetto è una SPA statica (`dist/`). Sono inclusi i rewrite per il routing client-side:

- **Vercel**: `vercel.json` (già presente). Imposta le variabili `VITE_*` nel progetto.
- **Netlify**: `netlify.toml` (già presente). Non usare `public/_redirects` con la regola `/* /index.html 200`: Cloudflare Workers legge quel file e blocca il deploy (errore 100324, ciclo infinito).
- **Cloudflare Workers**: `wrangler.jsonc` (già presente) pubblica `dist` come sito statico, con le rotte dell'app servite da `index.html`. Build command `npm run build`, deploy command `npx wrangler deploy`; il campo `name` deve coincidere con il nome del Worker nella dashboard. Le variabili `VITE_*` vanno nelle **variabili di build** (Settings → Build → Variables and secrets), perché Vite le inserisce nel codice durante la build.
- Header di sicurezza (nosniff, referrer, niente incorporamento in altri siti, permessi del browser) e cache: `vercel.json` per Vercel, `public/_headers` per Netlify e Cloudflare. I file in `/assets` hanno l'hash nel nome e restano in cache un anno; i modelli 3D in `/models` un giorno.
- Altri hosting: reindirizza tutte le rotte a `index.html`.

Ogni pagina è un file a parte con un nome che cambia a ogni build. Chi ha il sito aperto durante un nuovo rilascio, o perde la connessione, non riesce più a scaricare le pagine che non ha ancora visitato: il sito si ricarica da solo una volta (`src/lib/chunks.ts`). Se il problema si ripete entro 30 secondi, mostra una pagina d'errore in italiano con il pulsante "Ricarica la pagina" (`src/app/RouteError.tsx`). Carrello e sessione restano. Lo stesso succede in sviluppo quando `npm run dev` viene fermato o riavviato con il sito aperto.

Dopo il primo deploy esegui `npm run sitemap` (con le variabili di produzione) e ripubblica, oppure aggiungilo alla pipeline prima di `npm run build`.

## 4. Architettura del codice

```
src/
  app/              Router (rotte con code splitting) e schermata di setup
  components/ui/    Design system: Button, Form, Overlay (Modal/Drawer), Toast/Confirm, Tabs, Table, Dropzone, Display, Markdown
  components/layout Header, footer, banner cookie, layout pubblico
  features/
    auth/           AuthProvider, guardie di rotta, login/registrazione/recupero password
    catalog/        API catalogo, pagina catalogo con filtri, pagina prodotto, card
    configurator/   Hook di stato, viewer 3D, sagome capi, rendering pannelli, sezioni UI
    cart/           Carrello persistente (ospite → account), upload grafiche
    checkout/       Checkout e conferma ordine
    account/        Dashboard cliente: ordini, notifiche, profilo, indirizzi
    orders/         API ordini e componenti condivisi (avanzamento, dettaglio, bonifico)
    notifications/  API notifiche interne e contatore non lette
    content/        Home, Chi siamo, FAQ, Contatti, pagine CMS/legali, 404
    settings/       Impostazioni pubbliche (dati aziendali, pagamenti, qualità…)
    admin/          Backoffice completo
  hooks/            useQuery (cache SWR), useMeta (SEO), useDebounce/useMediaQuery
  lib/              Client Supabase, storage, prezzi, controllo qualità immagini, Markdown sicuro, formattazione, errori
  types/            Tipi del dominio e della configurazione
  styles/           Tailwind e token
supabase/
  migrations/       Schema, RLS, funzioni, storage, seed di base
  tests/            Test del database su PGlite
  seed_demo.sql     Dati dimostrativi facoltativi
scripts/            Generatore sitemap; models/ per ottimizzare i modelli 3D e generarne le sagome
docs/               Documentazione tecnica e operativa
```

## 5. Dipendenze e motivazione

| Pacchetto | Scopo |
| --- | --- |
| `react`, `react-dom` | UI |
| `react-router-dom` | Routing client-side con rotte lazy |
| `@supabase/supabase-js` | Database, autenticazione, storage |
| `three`, `@react-three/fiber` | Mockup 3D live del configuratore (chunk separato, caricato solo al bisogno) |
| `lucide-react` | Icone SVG (tree-shaking per icona) |
| `marked` | Rendering Markdown dei contenuti gestiti dall’admin |
| `dompurify` | Sanificazione HTML contro XSS dei contenuti Markdown |
| `@fontsource-variable/archivo`, `@fontsource-variable/inter` | Font self-hosted (nessuna richiesta a Google Fonts, conforme GDPR) |
| `tailwindcss`, `postcss`, `autoprefixer` | Styling (dev) |
| `typescript`, `vite`, `@vitejs/plugin-react`, `@types/*` | Build e tipi (dev) |
| `@electric-sql/pglite` | Postgres embedded per `npm run test:db` (dev) |
| `dxf-parser` | Importazione dei cartamodelli DXF (AAMA/ASTM) nel backoffice |
| `pdf-lib` | File di produzione PDF 1:1 (generato nel browser dell'admin, chunk caricato al bisogno) |
| `fontkit` | Contorni dei caratteri (WOFF2 variabili) per nomi, numeri e testi vettoriali nel PDF di produzione |
| `clipper-lib` | Abbondanza di stampa: offset dei contorni dei pezzi senza auto-intersezioni |
| `jszip` | Archivio ZIP dei file originali del cliente per l'admin |

Nessuna libreria di stato globale, form o data-fetching: sono coperti da context React, componenti propri e un hook `useQuery` minimale con cache e invalidazione.

## 6. Sicurezza

- **RLS su tutte le tabelle**: i clienti leggono solo i propri dati (profilo, indirizzi, carrello, ordini, notifiche); gli admin hanno accesso completo tramite `is_admin()`.
- **Ordini creati solo via RPC** (`place_order`): prezzi, sconti e totali sono **ricalcolati dal database**; quantità minime, taglie, opzioni e aree obbligatorie sono validate lato server.
- I file dei clienti stanno in un bucket **privato** (`customer-uploads/{user_id}/…`); il checkout rifiuta percorsi di altri utenti. Gli admin accedono tramite URL firmati temporanei.
- Trigger che impediscono a un cliente di modificare ruolo/stato del proprio profilo o il contenuto delle notifiche.
- Contenuti dell’admin in Markdown, sanificati con DOMPurify prima del rendering.
- Nessuna `service_role` key nel frontend; vincoli di lunghezza/formato su tutti i campi testuali.
- Registro attività (audit log) per catalogo, ordini, contenuti, impostazioni e ruoli.

## 7. Funzionalità implementate

**Sito pubblico**: home gestibile (hero, prodotti in evidenza, sezioni, CTA, banner annunci) · Chi siamo e pagine legali da CMS · catalogo diviso in disponibilità immediata e print-on-demand, con categorie per sport e sottocategorie (un articolo può stare in più categorie, tabella `product_categories`), ricerca, filtri (tipologia maglia, tipo, disponibilità, attributi configurabili come Tipologia e Marca), ordinamento · pagina prodotto dinamica con galleria che segue il colore scelto, disponibilità per colore, taglie adulto e bambino separate, copertina facoltativa con le foto del portfolio e il commento dei progetti in stile recensione, dati strutturati JSON-LD, prodotti correlati · per gli articoli non personalizzabili o personalizzati su consulenza (es. modello 3D non adatto all'articolo): ordine neutro con colore, taglie e quantità oppure richiesta di consulenza precompilata (prodotto, colore, taglie) dal modulo contatti; il link alla consulenza è anche sugli articoli personalizzabili online e nel passo "Aree di stampa" · FAQ con ricerca · Contattaci con richieste salvate nel database · banner cookie · SEO (title/description/OG/canonical dinamici, sitemap, robots).

**Configuratore**: tipologia capo (Smarcata, adidas, Mizuno… gestibili), colore base con profili, opzioni con sovrapprezzi, loghi/sponsor/grafiche all-over (upload o libreria), grafica all-over su tutto il capo con grafica o colore diversi per sezione, **aree di stampa del cliente** (grafiche o testi nelle aree con nome definite dall’admin, anche più d'una per lato, compresi i laterali dello zaino, aggiunta accanto/sotto, misure in cm, spostamento, centratura, rotazione, tecnica di stampa con prezzo in proporzione all’area), fasce su maniche e pantaloncino (colore o grafica), nomi e numeri con stile, misure scelte dal cliente, carattere e logo dentro i numeri (gratuito), roster per giocatore con taglie e quantità (anche incolla da Excel), kit composti con taglie per componente, mockup 3D live fronte/retro + vista 2D, **controllo qualità delle grafiche** (DPI effettivi alla dimensione di stampa, avviso sotto 300 dpi, conferma esplicita del cliente, trasparenza, formato e peso), riepilogo prezzi con sconti a scaglioni, anteprime salvate con l’ordine.

**Carrello e checkout**: carrello ospite (locale) sincronizzato nell’account al login con upload delle grafiche · modifica configurazioni · indirizzi salvati · fatturazione · pagamento alla consegna o bonifico con istruzioni (IBAN da backoffice) · riferimento ordine `NM26-00001`.

**Area clienti**: ordini con barra di avanzamento e storico, richiesta di aggiornamento (limitata a una ogni 12 ore), notifiche interne lette/non lette, dati personali, cambio password, indirizzi.

**Backoffice**: dashboard con statistiche e grafico · ordini (filtri, stato con notifica e promemoria automatico, pagamento, spese di spedizione, note interne, download dei file originali) · ordini manuali / preventivi / test con configuratore interno e prezzi liberi (articoli su misura con tecnica, misure e prezzo di stampa calcolato) · aree di stampa per prodotto e tecniche con prezzi · file di produzione per tecnica (pezzi in sublimazione, foglio DTF, schede di posizionamento), in PDF vettoriale a livelli per Illustrator o in PSD a livelli per Photoshop, completi o senza nomi e numeri, senza sponsor o con la sola grafica · prodotti (duplicazione, archivio, immagini drag & drop con ottimizzazione e sostituzione, tipologie, colori, opzioni, editor visuale delle aree, componenti kit, sconti, correlati, attributi, SEO) · categorie · tipologie capo · libreria grafiche · home e banner · pagine · FAQ · media · utenti (ruolo, attivazione) · notifiche/comunicazioni · promemoria · richieste di contatto · stati ordine configurabili · impostazioni · registro attività.

## 8. Semplificazioni e punti da completare

- **Modelli 3D**: maglia manica corta e lunga, canotta, maglia con manichine, polo, felpa con cappuccio, giacca e pantalone tuta, giubbotto con cappuccio, piumino con cappuccio, pantaloncino (anche corto), leggings, pantagonna, zaino e calza usano modelli 3D reali (`public/models/`, fonti e licenze in `public/models/CREDITS.md` e nella pagina pubblica `/crediti`, obbligatoria per la licenza CC BY). I calzettoni sono una coppia costruita da una calza scaricata, allungata fino al ginocchio e specchiata (`scripts/models/sock_pair.mjs`; viste di fronte, la stessa grafica va sullo stinco o sul polpaccio di entrambe, `pair` in `outlines.mjs`), i leggings sono tagliati a metà coscia (`cut.mjs`), il piumino raddrizzato (`roll.mjs`). Le grafiche sono proiettate da fronte e retro senza mappatura UV, solo sulla superficie visibile da quel lato (niente grafica su spallacci, fodere o interno del cappuccio, che resta in ombra); le maniche seguono l’asse del braccio di ogni modello. La canotta è la maglia ritagliata sulla dima della canotta (`node scripts/models/tank_cut.mjs public/models/jersey.glb src/features/configurator/garment/pieceModels.ts dima.json public/models/tank.glb`, con i contorni di davanti e dietro della dima in mm: toglie maniche e colletto, taglia scollo e giromanica con la stessa corrispondenza modello → cartamodello del configuratore, aggiunge lo spessore lungo i nuovi bordi e salva i pezzi del modello). Allo stesso modo la maglia con manichine del volley femminile (`node scripts/models/cap_sleeve_cut.mjs public/models/jersey.glb src/features/configurator/garment/pieceModels.ts dima.json public/models/cap_sleeve.glb`, con davanti, dietro e manichina della dima: taglia lo scollo e le maniche lungo l’orlo della manichina, riporta le UV delle maniche ritagliate su tutto il pezzo e stringe il modello in larghezza e profondità quanto la dima è più stretta della maglia) e il pantaloncino corto (`node scripts/models/shorts_cut.mjs public/models/shorts.glb dima.json public/models/short_shorts.glb`, con le due gambe della dima: accorcia le gambe in modo che cavallo e orlo cadano dove sono sulla dima e le stringe verso l’orlo fino al giro della dima; poi `outlines.mjs`). Le gambe dei due pantaloncini sono poi ricostruite con `node scripts/models/shorts_rebuild.mjs <in.glb> <out.glb>`: griglia regolare e simmetrica misurata sulle sezioni orizzontali del modello, smussata, con vita a fascia, risvolto all’orlo e UV esatte (dopo: `leg_crotch.mjs` e `outlines.mjs`). Le funzioni comuni dei tagli sono in `scripts/models/cut_lib.mjs`. Per i modelli con le gambe `node scripts/models/leg_crotch.mjs public/models/shorts.glb` misura l’altezza del cavallo nelle UV (va in `LEG_MODEL_CROTCH` di `garment/pieces.ts`): nell’anteprima 3D il cavallo del modello va sul cavallo della dima, come l’ascella delle maglie. Per aggiungere un modello:
  0. `node scripts/models/orient_normals.mjs originale.glb orientato.glb` (gira verso l'esterno le normali incoerenti dei modelli scaricati: servono per scegliere fronte/retro e per l'illuminazione);
  1. `node scripts/models/optimize.mjs originale.glb public/models/nome.glb [ratio] "titolo, autore, licenza"` (toglie texture, applica le trasformazioni, unisce le parti in un'unica mesh, semplifica con `SIMPLIFY_ERROR`, centra a altezza 1; il fronte deve guardare verso +z);
     per i capi esportati da un CAD con le UV dei pezzi (es. CLO) prima `piece_uv.mjs` (con sagoma e `src/features/configurator/garment/pieceModels.ts` come ultimi argomenti: salva i pezzi del modello, usati per portare il cartamodello sul modello con ascella e orlo allineati e disegnare le fasce sulle cuciture del modello; separa anche lo strato interno del tessuto) e poi l’ottimizzazione con `KEEP_UV=1`: il modello viene ricostruito dai pezzi del cartamodello del prodotto; per pantaloncini e pantaloni con le gambe intere `leg_uv.mjs` (giro attorno alla gamba e altezza, adattati al contorno del pezzo, con il lato esterno sulla retta del fianco del cartamodello). Dopo l’ottimizzazione `smooth_uv.mjs` rende lisce le UV dei pezzi sulla superficie (senza, le righe delle grafiche escono seghettate su orlo, spalle e maniche e ondulate sulle gambe), poi `edge_uv.mjs`. Oggi maglia (`tshirt`), canotta (`tank`), maglia con manichine (`cap_sleeve`), pantaloncino (`shorts`) e pantaloncino corto (`short_shorts`), in `PIECE_MODELS` di `garment/pieces.ts`;
     se il capo originale è ruotato o inclinato, prima `yaw_fix.mjs` (rotazione attorno alla verticale) e `tilt_fix.mjs` (inclinazione del busto, `EXTRA_ROLL` per ritocchi a vista); per i capi con guscio spesso (es. piumini da CLO), dopo l’ottimizzazione `zside_fix.mjs` evita che la superficie interna mostri la grafica del lato opposto;
  2. registrarlo in `MODELS` di `scripts/models/outlines.mjs` e rigenerare `src/features/configurator/garment/outlines.ts` (sagoma frontale e riferimenti delle maniche);
  3. aggiungerlo a `GARMENT_MODELS` (`ModelGarment.tsx`), al tipo `ModelShape` e, se serve un nuovo valore, all’enum `model_shape` con una migration; aggiornare i crediti.
  Gli script richiedono `@gltf-transform/*`, `meshoptimizer` e `gl-matrix` in una cartella di lavoro esterna (vedi l’intestazione dei file).
- **Scala delle maniche nell’anteprima 3D**: ogni modello ha un’altezza reale indicativa (taglia M) usata solo per l’anteprima; il file di produzione usa le misure esatte del cartamodello.
- **Spedizione**: costo fisso (con soglia di gratuità) oppure “da definire” alla conferma; nessun calcolo per zona o peso.
- **Immagini responsive**: ottimizzazione lato browser al caricamento (WebP, lato max 2000 px); le trasformazioni server di Supabase richiedono il piano Pro.
- **Disattivazione utente**: blocca ordini e forza il logout lato app; la revoca server-side delle sessioni Auth richiederebbe una Edge Function con service role (non inclusa).
- **File dei clienti non ordinati** (es. grafiche rimosse dal carrello) restano nello storage: si possono eliminare periodicamente dalla dashboard Supabase.
- **SEO**: SPA senza pre-rendering; i metadati sono aggiornati lato client. Per un’indicizzazione più robusta valutare un pre-rendering delle pagine pubbliche.
- **Notifiche**: aggiornate a ogni focus della pagina e ogni 60 secondi (nessun realtime/push, come richiesto).
- **Testi legali**: bozze basate sulle policy del negozio Shopify e sul funzionamento della piattaforma, da far verificare a un consulente.
- **Email aziendale**: nelle impostazioni è precompilato `newmajorsrl08270@gmail.com`, ricavato dalle policy Shopify indicate come riferimento: verificarla o rimuoverla da **Impostazioni → Dati aziendali**.
- **IBAN e intestatario** del bonifico vanno inseriti in **Impostazioni → Bonifico bancario** (finché mancano, al cliente viene indicato che le coordinate saranno comunicate alla conferma).
- **21st.dev**: il server MCP non era collegato durante lo sviluppo; i componenti sono stati realizzati internamente seguendo i pattern e-commerce/landing/dashboard di riferimento.
