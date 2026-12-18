# Configuratore prodotti e kit

Rotta: `/prodotti/:slug/personalizza` (modifica di una riga del carrello: `?riga=<id>`).
Codice: `src/features/configurator`.

## Flusso del cliente

1. **Tipologia di capo** – le tipologie associate al prodotto (Smarcata, adidas, Mizuno…), con eventuale sovrapprezzo.
2. **Colore base** – varianti con colore principale e colore dei profili (collo, maniche, orli).
3. **Opzioni** – valori singoli o multipli, obbligatori o facoltativi. Nei kit un’opzione può cambiare la **composizione** (vedi *Listino e composizioni dei kit*): le scelte mostrano il prezzo finale + IVA e i capi compresi.
4. **Loghi, sponsor e grafiche** – per ogni area: upload del file o scelta dalla libreria, scala nell’area, controllo qualità.
5. **Grafica all-over** (articoli abilitati) – grafica su tutto il capo: un **modello pronto** (vedi sotto) oppure la grafica del cliente; per ogni sezione (davanti, dietro, maniche, gambe) un altro modello, un’altra grafica o un colore pieno.
6. **Aree di stampa** – nelle zone definite dall’admin: grafiche o testi aggiunti accanto o sotto, misure in cm, posizione, centratura, rotazione, tecnica e prezzo per area.
7. **Fasce e righe** (se attive) – nessuna, **righe** (vedi sotto), fascia in colore o fascia con grafica. La fascia classica è longitudinale, larga quanto impostato dall’admin, dal colletto lungo spalla e manica o lungo il lato esterno della gamba. Sulla canotta, senza maniche, fasce e righe corrono solo lungo la spalla, dal colletto al giromanica (passo «Fasce sulle spalle»).
8. **Nomi, numeri, taglie e quantità** – attivazione delle aree testo/numero con altezza e larghezza scelte dal cliente (vedi sotto), una riga per capo (nome, numero, taglia o taglie per componente kit, quantità), importazione da elenco incollato, anteprima del giocatore selezionato sul mockup; stile (colore, contorno, carattere dei nomi e dei numeri, logo nei numeri).
8b. **Riepilogo taglie** – sotto le righe, pezzi e numeri di maglia per taglia (per componente nei kit), come la distinta del modulo d’ordine, con i supplementi delle taglie.
9. **Riepilogo** – dettaglio del prezzo IVA esclusa (supplementi taglie, ordini piccoli, omaggi della promo, sconti quantità), totale con IVA, quanti completi mancano al prossimo omaggio, condizioni di fornitura, indicazioni per la produzione → aggiunta al carrello.

Il cliente può configurare **senza account**: le grafiche restano nel browser (IndexedDB) e vengono caricate nel suo spazio privato al login, insieme al carrello.

## Nomi e numeri

Codice: `src/lib/textFit.ts`, usato da anteprima 2D, anteprima 3D ricostruita dai pezzi e file di produzione. Il PDF di produzione disegna gli stessi nomi, numeri e testi come tracciati vettoriali (`src/lib/production/vectorText.ts`: contorni dei caratteri variabili letti con `fontkit` dai file WOFF2 dell’anteprima, stessa misura, compressione e posizione del logo di `textFit.ts`); i PSD per Photoshop li disegnano in pixel con `textFit.ts`.

- **Misure**: per ogni area nome o numero attiva il cliente sceglie **altezza** e **larghezza** in cm, da 1 cm a quelle di stampa dell’area (predefinite: quelle dell’area). Le maiuscole e le cifre sono alte esattamente l’altezza scelta, uguali per tutti i giocatori; la larghezza è la massima: un nome o un numero più largo viene stretto in orizzontale (fino al 55%, poi rimpicciolito), uno più corto resta com’è, centrato nell’area. Il contorno, se c’è, sta dentro le misure.
- **Caratteri** (`textStyle.font` per i nomi, `textStyle.numberFont` per i numeri; gli stessi per i testi delle aree di stampa): *Sport* (Archivo), *Stretto* (Archivo condensed), *Largo* (Archivo expanded), *Classico* (Inter).
- **Logo nei numeri** (`configuration.numberLogo`, gratuito): numero pulito oppure lo stesso logo ripetuto in basso dentro ogni cifra, su tutti i numeri del capo o del kit (maglia e pantaloncino). Il cliente sceglie un logo già caricato nella configurazione o ne carica uno (controllo qualità alla misura del logo nel numero più alto). Il logo è centrato sul tratto in fondo a ogni cifra (la pancia dello 0, la base dell’1 e del 2, il gambo del 7), alla base, grande quanto entra nel tratto con un piccolo margine e uguale in tutte le cifre del numero; è ritagliato sul numero, quindi non ne esce mai.
- Nell’ordine le righe dei nomi e dei numeri riportano misure, carattere e logo; il logo ha una riga *Logo nei numeri* con il file (ZIP dei file del cliente). Il server controlla misure, caratteri e logo (migration 20).

## Modelli all-over pronti

Codice: `src/lib/patterns/templates.ts`, interfaccia in `sections/PatternPicker.tsx`.

- 12 motivi geometrici e astratti: gessato, bande verticali, strisce orizzontali, tagli diagonali, puntinato sfumato, pennellate, schegge, onde, zig-zag, mimetico, rombi, linee dinamiche.
- Il cliente sceglie **fondo, colore del motivo e colore dei dettagli** (o una tavolozza rapida, partendo dai colori del capo), la **dimensione** del motivo (50–200%) e, per i motivi casuali, una **variante**.
- Il motivo è generato in **millimetri reali** con origine nel riferimento del pezzo (centro collo, sommità della manica, centro vita): righe e motivi hanno la stessa misura su davanti, dietro, maniche e su tutte le taglie, e davanti e dietro si allineano sull’asse.
- **Cuciture**: su davanti, dietro e maniche la quota del motivo è allineata all’**ascella** (dove giromanica, fianco e cucitura della manica si incontrano, trovata in automatico sul contorno): il dietro resta attorno al suo centro collo, davanti e maniche si spostano di conseguenza. Così, una volta cucito il capo, righe e motivi si incontrano alla stessa quota lungo i fianchi e sotto il braccio anche se lo scollo davanti è più basso di quello dietro (`src/lib/patterns/seams.ts`). Nell’anteprima 3D ogni pezzo del cartamodello è portato sul pezzo del modello con ascella e orlo sulla cucitura nei punti corrispondenti, lineare lungo il fianco: le righe restano dritte e combaciano sulle cuciture.
- Nella configurazione è una grafica all-over con il campo `template` (`{ id, colors, scale, seed }`). Quando la riga va nel carrello il modello viene salvato anche come **file SVG** nello spazio del cliente: l’admin lo trova tra le grafiche dell’ordine, e le funzioni SQL lo validano come qualsiasi altra grafica.
- Il **file di produzione ridisegna il motivo in vettoriale** su ogni pezzo (nessuna perdita di risoluzione, nessun file da scaricare); così fanno anche l’anteprima 3D e le anteprime salvate.

## Righe su maniche e pantaloncini

Codice: `src/lib/patterns/bands.ts` (`stripeShapes`), interfaccia in `sections/BandSection.tsx`.

- **Righe longitudinali**: da 1 a 5 righe dello stesso colore, larghezza e distanza a scelta, centrate sulla cucitura della spalla e sulla sommità della manica (capi superiori) o sul lato esterno della gamba (pantaloni): sul pezzo della gamba la retta dalla metà della vita alla metà dell’orlo, dritta anche dove il cavallo allarga il pezzo, e nell’anteprima 3D cade sul fianco del modello. Sul davanti e sul dietro c’è la metà del gruppo verso il pezzo; la riga a cavallo della cucitura prosegue nell’abbondanza.
- **Righe sul fondo**: da 1 a 4 righe (un colore ciascuna, dall’orlo verso l’alto) parallele all’orlo della manica o della gamba, con distanza dall’orlo: fascia sul polsino, doppio filetto, tricolore. Non ci sono sulla canotta (nessuna manica): lì restano le sole righe lungo la spalla e le combinazioni senza fondo.
- Combinazioni pronte: tre righe sottili, due righe, riga larga, fascia sul fondo, doppio filetto, tricolore, righe e fondo.
- Nella configurazione la fascia resta `mode: 'color'` (colore = prima riga) con il campo `stripes: { long?, hem? }`: prezzo (`band_price`) e controlli SQL sono quelli della fascia.

## Mockup 3D

- Le sagome sono definite in `garment/shapes.ts` (maglia manica corta, manica lunga, canotta, maglia con manichine, pantaloncino) con scollo diverso tra fronte e retro. La sagoma della maglia con manichine (volley femminile) è il contorno delle sue dime in scala, così la corrispondenza tra pezzi e sagoma resta esatta anche sull’orlo curvo.
- Canotta in 3D: `public/models/tank.glb` è la maglia (`jersey.glb`) senza maniche e colletto, ritagliata su scollo e giromanica della dima della canotta con `scripts/models/tank_cut.mjs` (comando nel README); fianchi, spalle e fondo restano quelli del modello.
- Pantaloncini in 3D: le gambe di `public/models/shorts.glb` e `short_shorts.glb` sono una griglia regolare e simmetrica ricostruita sulle sezioni del modello scaricato (`scripts/models/shorts_rebuild.mjs`: gamba destra specchiata e mediata con la sinistra, superficie smussata, gambe staccate all’interno coscia, vita a fascia elastica e risvolto all’orlo, UV esatte per giro e altezza). Dopo una ricostruzione si rimisurano `LEG_MODEL_CROTCH` (`leg_crotch.mjs`) e le sagome (`outlines.mjs`).
- Volley femminile in 3D: `public/models/cap_sleeve.glb` è la maglia senza colletto, con lo scollo a V (davanti) e rotondo (dietro) e le manichine ritagliati sulla dima e stretta in larghezza (`scripts/models/cap_sleeve_cut.mjs`); `public/models/short_shorts.glb` è il pantaloncino accorciato e stretto verso l’orlo sulla dima (`scripts/models/shorts_cut.mjs`). Sagome `cap_sleeve` e `short_shorts` (migration 17).
- Pantaloncini con le gambe del cartamodello (`src/lib/patterns/legPanel.ts`): il davanti e il dietro sono ricomposti dalle due gambe della taglia di riferimento come si vedono a capo cucito e steso (di ogni gamba la metà tra il fianco e il centro, unite sul centro in vita, aperte sotto il cavallo; riferimento al centro davanti o dietro in vita). È il pezzo reale su cui l’editor di posizionamento, le schede del PDF, i controlli e le aree fisse dell’admin misurano in cm, come il davanti e il dietro delle maglie; in produzione gli elementi vanno sulle gambe alla stessa distanza dal loro riferimento. La sagoma della vista 2D ha proporzioni diverse (vita del cartamodello più larga per l’elastico, cavallo più basso): la corrispondenza porta vita, cavallo e orlo dell’una su quelli dell’altra e su ogni riga la posizione in proporzione tra il centro (o l’interno coscia) e il fianco. Nell’anteprima 3D ricostruita dai pezzi il cavallo del modello (`LEG_MODEL_CROTCH`, misurato con `scripts/models/leg_crotch.mjs`) va sul cavallo della gamba del cartamodello, con vita e orlo allineati.
- `garment/panel.ts` disegna i pannelli fronte e retro su canvas (colore, all-over, profili, loghi, sponsor, nomi, numeri, guide delle aree).
- `garment/GarmentViewer.tsx` genera due superfici con profondità calcolata dalla distanza dal bordo e le texturizza con i pannelli. Nessun modello da scaricare: il chunk 3D (~250 KB gzip) è caricato solo nel configuratore.
- Vista 2D alternativa (e automatica se il dispositivo non supporta WebGL).
- Le anteprime PNG fronte/retro senza guide vengono salvate con la riga del carrello e dell’ordine.

Le **coordinate delle aree** sono in percentuale del pannello: coincidono tra editor admin, mockup 3D, vista 2D e anteprime.

## Controllo qualità delle grafiche

Implementato in `src/lib/imageQuality.ts`.

- **Formati**: PNG, JPG, WebP, SVG. Peso massimo configurabile (predefinito 50 MB).
- **DPI effettivi** = pixel dell’immagine ÷ dimensione di stampa dell’area (in pollici). Per loghi/sponsor l’immagine viene adattata all’area (*contain*) e la scala scelta dal cliente aumenta i DPI; per le grafiche all-over l’immagine riempie l’area (*cover*).
- **Soglie** (Impostazioni → Controllo qualità): ≥ 300 dpi adeguata · tra 150 e 300 qualità limitata · < 150 insufficiente.
- Per ogni area il cliente vede i **pixel minimi consigliati** (es. 8×8 cm a 300 dpi → 945×945 px).
- I DPI dichiarati nei metadati (PNG `pHYs`, JPEG JFIF/EXIF) sono letti solo a titolo informativo: contano i pixel reali.
- **Trasparenza**: avviso se un logo/sponsor non ha sfondo trasparente (JPG o PNG pieno).
- **SVG**: considerati vettoriali, qualità ottimale.
- Con qualità limitata o insufficiente il cliente deve **confermare esplicitamente** prima di aggiungere al carrello; l’esito (DPI, qualità, conferma) viene salvato nell’ordine ed è visibile all’admin accanto al file originale scaricabile.

Un avviso permanente nella sezione grafiche ricorda che le grafiche devono avere almeno 300 dpi, altrimenti il prodotto risulterà di bassa qualità.

## Listino e composizioni dei kit

Codice: `src/lib/kitModes.ts`, `src/lib/pricing.ts` (`computePrice`, `vatBreakdown`), `src/lib/sizeSummary.ts`; server: `public.line_pricing`, `public.config_kit_modes` (migration 21).

- **Prezzi IVA esclusa** su tutto il sito: il carrello e il checkout mostrano imponibile, IVA e totale stimati; all’ordine il database calcola `vat_amount` e `total` (articoli + spedizione + IVA) con l’aliquota di `settings.tax`.
- **Composizione** (`product_option_values.kit_modes`, `{ "<kit_item_id>": "plain" | "off" }`): un capo `off` sparisce da anteprima, fasi, taglie e aree; un capo `plain` resta nel colore base, senza aree, aree di stampa, all-over e fasce. Cambiando composizione il configuratore toglie le personalizzazioni e le taglie che non valgono più; il server rifiuta comunque elementi sui capi `off`/`plain` (`kit_item_not_included`) e chiede le taglie solo dei capi presenti. Nel PDF di produzione i capi `off` e `plain` non si stampano (avviso «in tinta unita»).
- **Regole del listino** (prodotto): `size_surcharges` (es. 3XL/4XL/5XL +3 €, una volta per capo o completo, il più alto tra i capi presenti), `small_order_qty` + `small_order_surcharge` (sotto N pezzi per riga, a pezzo), `promo_free_every` (1 omaggio ogni N, solo composizioni senza capi esclusi, al prezzo unitario), `supply_terms` (testo). `computePrice` restituisce le stesse voci di `line_pricing` (`extras`, `promo`); i test unitari e del database verificano gli stessi casi.
- **Pagina prodotto**: box *Listino* con le composizioni e il prezzo + IVA, taglie incluse e supplementi, integrazioni e riordini, promo, condizioni di fornitura e link WhatsApp.

## Configurazione salvata

`src/types/config.ts` – riprodotta integralmente in `cart_items.configuration` e `order_items.configuration`:

```jsonc
{
  "version": 1,
  "garmentTypeId": "…", "variantId": "…", "optionValueIds": ["…"],
  "areas": { "<area_id>": { "enabled": true, "scale": 0.8, "asset": { "bucket": "customer-uploads", "path": "<user>/graphics/….png", "width": 2400, "height": 2400, "effectiveDpi": 381, "quality": "ok" } } },
  "roster": [{ "id": "…", "name": "ROSSI", "number": "10", "size": "M", "quantity": 1 }],
  "textStyle": { "color": "#FFFFFF", "outline": null, "font": "block" },
  "preview": { "front": "<user>/previews/….png", "back": "…" },
  "customDescription": "indicazioni per la produzione"
}
```

Al checkout il database materializza aree e roster in `order_item_customizations` e `order_item_roster`, salva il dettaglio del prezzo in `order_items.pricing` e nello snapshot i componenti del kit con la composizione scelta (per il riepilogo taglie).

## Configurazione da parte dell’admin

Scheda prodotto → schede **Tipologie, colori, opzioni**, **Aree personalizzazione** (editor visuale trascinabile + campi), **Componenti kit**, **Sconti quantità**. Nessuna modifica al codice è necessaria per creare nuovi prodotti, kit, opzioni, aree o regole di prezzo.
