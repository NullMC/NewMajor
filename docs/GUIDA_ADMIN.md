# Guida rapida per l’amministratore

Accesso: **/admin** con nome utente (o email) e password di un account amministratore.

Gli amministratori non usano l’area cliente: accedendo dal sito, dall’icona nell’intestazione o da un link dell’area personale vengono portati direttamente alla pagina corrispondente del backoffice. Nome, email, telefono e password si modificano da **Il mio account** (menu laterale o nome in alto a destra). Se il ruolo di un account cambia mentre è collegato, il sito se ne accorge al ritorno sulla scheda.

## Primi passi

1. **Impostazioni → Dati aziendali**: verifica i dati (sede, P. IVA, REA, telefoni). Controlla l’email precompilata.
2. **Impostazioni → Bonifico bancario**: inserisci intestatario e IBAN (mostrati al cliente dopo l’ordine con bonifico).
3. **Impostazioni → Spedizione**: “da definire alla conferma” oppure costo fisso (con soglia di gratuità).
4. **Sistema → Pagine**: rivedi “Chi siamo” e le pagine legali (bozze da far verificare a un consulente).
5. **Categorie** e **Tipologie capo**: crea la struttura del catalogo.
6. **Prodotti → Nuovo prodotto**: crea il primo prodotto (vedi sotto) e pubblicalo.
7. **Home e banner**: testi della home, immagine hero facoltativa, prodotti in evidenza.

## Creare un prodotto personalizzabile

1. **Generale**: nome, slug, categoria, tipo (capo singolo o kit), prezzo base, quantità minima, disponibilità, **fornitura**, **modello 3D**, taglie, descrizioni, SEO. Salva. **Fornitura**: *Disponibilità immediata* (articolo a magazzino) oppure *Print-on-demand* (non stoccato: si ordina al fornitore quando arriva l’ordine). Il catalogo è diviso in queste due sezioni (schede *Tutto · Disponibilità immediata · Print-on-demand* in cima al catalogo, categorie e filtri valgono dentro ciascuna); gli articoli print-on-demand mostrano un badge e la nota “Articolo non stoccato: viene ordinato al fornitore al momento dell’ordine”. Negli ordini le loro righe sono segnate **“Print-on-demand · da ordinare al fornitore”** (la fornitura viene fissata al momento dell’ordine). Modelli 3D disponibili: **maglia manica corta e lunga, polo, felpa con cappuccio, giacca tuta, pantalone tuta, giubbotto con cappuccio, piumino con cappuccio, pantaloncino, leggings, pantagonna, zaino, calza** (capi 3D reali su cui colori, grafiche, nomi e numeri vengono proiettati) e **canotta** (sagoma generata). Le aree di personalizzazione si posizionano sull’anteprima 2D, che ha la stessa sagoma del modello 3D. Se cambi il modello di un prodotto esistente, ricontrolla la posizione delle aree. Una tuta si crea come **kit** con i componenti *Giacca tuta* e *Pantalone tuta*. I crediti dei modelli sono nella pagina pubblica **/crediti** (link nel footer): non rimuoverla, la licenza dei modelli la richiede.
2. **Immagini**: trascina le foto; la prima è la principale (stella per cambiarla), frecce per l’ordine, testo alternativo per accessibilità/SEO. *Sostituisci* elimina automaticamente il file precedente. Le stesse foto si gestiscono anche da **Contenuti → Media**. Sotto ogni foto puoi scegliere un **colore** (o *Tutti i colori*): nella pagina prodotto, quando il cliente sceglie un colore, compaiono prima le foto di quel colore e poi quelle valide per tutti; se un colore non ha foto dedicate resta la galleria completa. Nel catalogo la principale fa da copertina e, passando il mouse sulla scheda, si sfogliano le prime 5; nella pagina prodotto si cambiano con frecce e miniature e si ingrandiscono tenendo premuto.
3. **Tipologie, colori, opzioni**: spunta le tipologie disponibili (sovrapprezzo specifico facoltativo), aggiungi i colori (principale + profili) e le opzioni con i relativi valori e sovrapprezzi. Nei **kit**, sotto ogni valore d’opzione scegli per ogni componente **Incluso**, **Tinta unita (senza stampe)** o **Escluso**: così un’opzione obbligatoria *Composizione* offre ad esempio Completo Full, Completo Mix (pantaloncino in tinta unita), Solo maglia, Solo pantaloncino. Il prezzo di ogni scelta è prezzo base + sovrapprezzo (IVA esclusa).
4. **Aree personalizzazione**: aree fisse (logo cuore, sponsor, all-over, nome retro, numero…). Per lasciare al cliente la scelta di posizione, misura e tecnica usa la scheda **Aree di stampa** (vedi sotto). Indica sempre la **dimensione di stampa in cm**: serve a calcolare i DPI effettivi delle grafiche dei clienti. Per le aree **nome** e **numero** è la misura massima: il cliente sceglie altezza (delle lettere o delle cifre) e larghezza entro questi valori, il carattere dei nomi e dei numeri e se ripetere il proprio logo in basso dentro ogni cifra dei numeri (gratuito, su tutti i numeri del kit). Per numeri a due cifre alti 25 cm serve una larghezza di almeno 30 cm circa, altrimenti vengono stretti. Posiziona le aree trascinandole nell’anteprima.
5. **Componenti kit** (solo kit): maglia, pantaloncino, calzettoni… con taglie e modello 3D. Nelle aree puoi indicare a quale componente si riferiscono.
6. **Listino e sconti**: *Regole del listino* – supplementi per taglia (es. `3XL=3, 4XL=3, 5XL=3`, una volta per completo), ordini piccoli (es. sotto 5 pezzi +5 € a pezzo, per integrazioni e riordini), promo «1 in omaggio ogni N» (solo composizioni complete) e condizioni di fornitura mostrate al cliente; poi gli sconti a scaglioni (es. da 15 pezzi −5%). Tutti i prezzi sono **IVA esclusa**.
7. **Correlati**: prodotti suggeriti in fondo alla pagina.
**Articoli non personalizzabili** (interruttore *Personalizzabile* spento): il cliente può ordinarli neutri scegliendo taglie e quantità, oppure premere **Richiedi una consulenza**. Il modulo contatti si apre con l’articolo, il colore e una griglia taglie/quantità; prodotto, colore e taglie arrivano in testa al messaggio in **Richieste di contatto**.
8. Torna su **Generale** e attiva **Pubblicato**. Con **Anteprima** vedi la pagina come il cliente (anche in bozza).

Per creare un prodotto simile usa **Duplica** nell’elenco prodotti (copia tutto tranne le immagini, in bozza).

## Catalogo per sport, colori e copertina portfolio

- **Categorie per sport**: le categorie principali sono gli sport (Calcio, Volley, Basket, Palestra, Tempo libero, Tennis, Padel); *Divise calcio* è una sottocategoria di Calcio. Un articolo può stare in più sport: in **Generale** la *Categoria principale* decide il percorso mostrato nella scheda, e sotto, in **Categorie in cui compare**, si accendono le altre (si salvano subito). Nel catalogo l’articolo compare in ogni categoria scelta. Le categorie disattivate restano nel backoffice ma non compaiono tra i filtri del sito.
- **Tipologia e Marca**: sono attributi filtrabili (Impostazioni → Catalogo → filtri). In **Generale → Attributi filtrabili** si indica il valore dell’articolo (es. Tipologia *Felpa*, Marca *ROLY*); nel catalogo diventano due filtri.
- **Disponibilità per colore**: in **Tipologie, colori, opzioni** ogni colore ha *Disponibilità del colore* (vuota = come l’articolo). Nella pagina prodotto un colore *Su richiesta* ha un pallino grigio e la dicitura accanto al nome. La disponibilità dell’articolo resta quella mostrata nel catalogo.
- **Taglie bambino**: le taglie che finiscono con “anni” (es. *4 anni*, *3/4 anni*) compaiono in una riga *Taglie bambino* separata da quelle adulto.
- **Copertina portfolio**: in **Generale** l’interruttore *Usa le foto del portfolio come copertina* (oggi attivo su DIVISA CALCIO) sostituisce la copertina con le foto dei progetti pubblicati in **Contenuti → Portfolio**. Nella scheda del catalogo, passando il mouse, compare il commento del progetto in stile recensione; su telefono le foto scorrono da sole con il commento visibile. Nella pagina prodotto ogni foto ha il commento sotto (al clic si legge per intero), seguita dalle foto dell’articolo. Il commento è il testo *Didascalia* del progetto, con squadra e titolo: per cambiarlo si modifica il progetto. Senza progetti pubblicati restano le foto dell’articolo.

### Importare il catalogo dal foglio Excel

Il foglio *ARTICOLI PER WEB.xlsx* (un articolo per blocco di righe: nome, categorie, colori con foto e disponibilità, taglie, tecniche, descrizione, marca e prezzo) si importa con due script ripetibili, eseguiti da uno sviluppatore:

1. `node scripts/catalog/import_xlsx.mjs <foglio.xlsx>` legge il foglio e scrive `scripts/catalog/data/catalog.json` (correzioni dei refusi dei colori e delle righe spostate sono nello script).
2. Le foto (link del foglio) vanno scaricate, convertite in webp e caricate nello storage con un account amministratore in `catalog/<slug>/<colore>.webp`: la corrispondenza link → percorso è in `scripts/catalog/data/images.json`, letto da `apply.mjs`. Per foto nuove va aggiornato anche questo elenco.
3. `node scripts/catalog/apply.mjs > catalog.sql` genera l’SQL che crea o aggiorna gli articoli per slug (categorie, colori, foto, aree di stampa standard per sagoma, tecniche); si applica in un’unica transazione. Rieseguendolo, colori, foto, categorie e aree di stampa degli articoli importati vengono riscritti: le modifiche fatte a mano su questi dati vanno riportate nel foglio.

Le aree di stampa importate sono misure standard per sagoma (es. petto 35×57,5 cm sulle maglie): controllale in **Aree di stampa**. Gli articoli con la colonna *Personalizzabile* vuota sono personalizzabili con serigrafia, DTF e ricamo; quelli in sublimazione hanno anche la grafica all-over.

## Aree di stampa, tecniche e fasce

Prodotto → scheda **Aree di stampa** (il “configuratore personale” per creare articoli su misura). Nei kit scegli prima il componente.

- **Zone**: davanti, dietro, manica sinistra e destra (sul pantaloncino davanti e dietro si misurano dal centro vita, sul davanti o sul dietro ricomposto dalle due gambe del cartamodello). Per ogni zona attivi l’**area massima di stampa**: il rettangolo oro sul pezzo del cartamodello (o, senza cartamodello, sulla sagoma del capo) che trascini e ridimensioni dall’angolo, oppure scrivi in cm (lato sinistro dal centro, lato superiore dal riferimento, larghezza, altezza). **Tutto il pezzo** la estende all’intero busto, dal petto all’orlo e tra i giromanica, a 2 cm dalle cuciture: è la scelta consigliata, così il cliente può personalizzare il capo come vuole. Le aree fisse (nome e numero, loghi) restano visibili in grigio: quando il cliente le attiva, quello spazio è riservato e le sue aree usano lo spazio libero rimanente. Indica quante aree può inserire il cliente, se può mettere **grafiche**, **testi** o entrambi e le **tecniche** ammesse.
- **Il cliente** aggiunge le aree (grafiche o testi) e sceglie la **disposizione** della zona: *Libera* (posizioni e misure sue), oppure lo spazio diviso in **parti uguali** *Affiancate*, *In colonna* o a *Griglia* (es. 4 sponsor = 4 quarti), con ogni grafica che occupa la sua parte mantenendo le proporzioni. Sul davanti può mettere un logo in un clic **lato cuore**, al **centro petto** o sul **lato opposto** (anche più loghi affiancati). Per ogni area sceglie tecnica, larghezza e altezza in cm (le grafiche mantengono le proporzioni, si possono sbloccare), posizione, centratura e rotazione. Le aree devono stare nell’area massima e non sovrapporsi: lo controllano sia il configuratore sia il database.
- **Tecniche** (Impostazioni → *Tecniche di stampa*): Serigrafia, Stampa DTF e Ricamo vanno da 1,50 € a 5,00 € per area; il prezzo di un’area è il minimo più la parte di area massima occupata × (massimo − minimo), calcolato in automatico. La **Sublimazione** è proposta solo sugli articoli con grafica all-over e ha prezzi a 0 finché non li imposti. Puoi rinominare, cambiare i prezzi o disattivare una tecnica.
- **Fasce**: nella stessa scheda attivi le fasce longitudinali, con larghezza in cm ed eventuale prezzo per capo. Sui capi superiori partono dal colletto, dove davanti e dietro si uniscono sulla cucitura della spalla, seguono la spalla e scendono lungo la sommità della manica fino al polsino (sul cartamodello: metà larghezza lungo la spalla del davanti e del dietro, larghezza intera al centro della manica). Su pantaloncini e pantaloni corrono lungo il lato esterno di ogni gamba, dalla vita all’orlo. Il cliente sceglie nessuna, colore diverso o grafica stampata; nel file di produzione le fasce sono stampate sui pezzi.
- **Grafica all-over**: si attiva in fondo alla scheda (vedi sotto); il cliente può scegliere per ogni sezione (davanti, dietro, maniche, gambe) la grafica del capo, una grafica diversa o un colore pieno.

I loghi e sponsor “liberi” della versione precedente non sono più proposti: le aree di stampa li sostituiscono. I carrelli che li contengono restano validi.

## Cartamodelli e file di produzione

Il file di stampa usa i **cartamodelli reali** del capo. Senza cartamodello il prodotto si vende come prima: il PDF contiene solo il foglio DTF e le schede di posizionamento (misure in cm), non i pezzi da sublimare.

**Dime del kit da calcio**: Maglia e Pantaloncino dei tre kit calcio usano le dime fornite (MAGLIA.svg e PANTALONCINO.svg, taglia **M**). Finché non arrivano le altre taglie, il PDF usa la dima M per tutte e lo segnala (“taglia XL senza dima, usata la dima M”). Il pantaloncino ha due pezzi **Gamba sinistra** e **Gamba destra** (davanti e dietro uniti): quale sia la sinistra è stato dedotto dalla forma del cavallo, **da verificare con la prima stampa di prova**. Per sostituire una dima reimporta il file dalla scheda Cartamodelli.

**1. Esportare dal CAD** (Gerber, Lectra, CLO, Optitex…): formato **DXF AAMA o ASTM**, con la linea di taglio sullo **strato 1** e, per ogni pezzo, i testi “Piece Name:”, “Size:” e “Quantity:”. In alternativa un **SVG in scala reale** (dimensioni del documento in mm o cm) con una forma chiusa per pezzo. Le tabelle di sviluppo taglie (grade rules) non vengono interpretate: esporta tutte le taglie già sviluppate (un file con tutte o un file per taglia).

**2. Importare**: prodotto → scheda **Cartamodelli** → *Importa cartamodello*. Controlla per ogni pezzo nome, **tipo** (davanti, dietro, manica sinistra/destra, gamba sinistra/destra, collo, polsino, altro), **taglia** e **quantità**; una manica tagliata in coppia può diventare automaticamente sinistra + destra (specchiata). Le misure mostrate sono quelle lette dal file: verificale. Il file originale resta scaricabile (privato, solo admin).

**3. Punti di riferimento**: su ogni pezzo il punto oro è il riferimento da cui si misurano le grafiche: **centro collo** per davanti e dietro, **sommità della testa** per le maniche; sulle **gambe** del pantaloncino il punto trascinabile è il **centro davanti in vita** e nei campi imposti anche il **centro dietro in vita**. Viene proposto in automatico; aprendo il pezzo puoi trascinarlo o scriverne le coordinate, e indicare l’angolo del drittofilo. Imposta la **taglia di riferimento** (quella mostrata al cliente nel configuratore). I controlli in alto segnalano taglie senza pezzi, davanti/dietro mancanti o una sola manica.

**Anteprima 3D ricostruita dai pezzi**: per la maglia (modello 3D *maglia manica corta*) e il pantaloncino (gambe sinistra e destra), quando il prodotto ha il cartamodello, il capo in 3D è composto dai pezzi del cartamodello (davanti, dietro, maniche) disegnati esattamente come nel file di produzione: grafiche all-over, colori di sezione, fasce, nomi, numeri e aree di stampa compaiono dove verranno stampati e cuciti. Sul pantaloncino vita, cavallo e orlo delle gambe del cartamodello cadono su quelli del modello 3D. Le aree fisse disegnate sulla sagoma del pantaloncino (es. *Numero pantaloncino*) vanno sulle gambe nello stesso punto del capo, in proporzione tra centro e fianco e tra vita, cavallo e orlo. Senza cartamodello resta l’anteprima proiettata.

**4. Aree sul pezzo reale**: con il cartamodello il cliente vede le sue aree di stampa sul pezzo reale; le misure sono in **centimetri reali dal punto di riferimento** e restano identiche su tutte le taglie. Il configuratore avvisa le aree a meno di 1,5 cm dalla cucitura e controlla i DPI alla larghezza di stampa.

**Grafica all-over**: è disattivata di default; attivala solo sugli articoli che la prevedono (ad esempio le magliette dei kit da calcio). Nella scheda **Aree di stampa** attiva *Consenti grafica all-over* e indica il prezzo per capo (per i kit si applica a ogni componente che la usa; 0 = inclusa). Nei **kit** scegli anche i componenti su cui è consentita: negli altri il passo non compare. Nei kit con il cartamodello delle gambe è attiva anche sul *Pantaloncino* (gamba sinistra e destra possono avere una grafica o un colore diversi). Il cliente carica una grafica che copre tutto il capo e, se vuole, una grafica o un colore diversi per davanti, dietro, maniche o gambe (le maniche solo se il cartamodello le ha); loghi, sponsor, nomi e numeri restano sopra. Con il cartamodello la risoluzione è controllata sulla misura reale dei pezzi della taglia di riferimento e nel PDF la grafica riempie ogni pezzo con l’abbondanza; collo e polsini restano nel colore dei profili. Nell’ordine trovi una riga *Grafica all-over*, una per ogni sostituzione e una per ogni colore di sezione, con i file nello ZIP.

**5. Dall’ordine** (dettaglio ordine, per ogni articolo):
- **Anteprima prodotto**: un’immagine unica con fronte, retro e maniche (se hanno grafiche).
- **File del cliente (ZIP)**: tutti i file originali con nomi chiari e un `riepilogo.txt` con zona, tecnica, misure e posizione in cm di ogni elemento.
- **File di produzione (PDF)**: indica larghezza utile del rotolo, abbondanza, distanza tra i pezzi, lunghezza massima per pagina e se specchiare le pagine per la carta transfer (puoi farle ricordare). Il PDF contiene un foglio di riepilogo (roster, colori, metri di rotolo stimati, avvisi) e, in scala 1:1, i pezzi di **ogni giocatore nella sua taglia** con colore di fondo, grafiche all-over, loghi, sponsor, nome e numero, **abbondanza**, **linea di taglio sul colore spot “CutContour”** ed etichetta sotto ogni pezzo (sul tessuto di scarto). Nomi, numeri e testi sono **tracciati vettoriali** (i contorni del carattere, con contorno e logo nei numeri scelti dal cliente), identici all’anteprima (nel dettaglio dell’ordine e nel riepilogo dello ZIP trovi altezza, larghezza massima e carattere di ogni area; il file del logo è nella riga *Logo nei numeri*); le immagini del cliente restano alla loro risoluzione originale. Le posizioni di nomi, numeri e loghi delle aree fisse sono ricavate sulla taglia di riferimento e riportate in cm sulle altre; colletti e polsini prendono il colore dei profili. Il file è diviso per tecnica:
  - **sublimazione** (e grafiche all-over, colori di sezione, fasce): stampata sui pezzi come sopra;
  - **DTF**: foglio a parte con i transfer in scala 1:1, una copia per capo, non specchiati (la rotazione si applica in pressa);
  - **serigrafia e ricamo** (e posizione dei transfer): una **scheda di posizionamento** A4 per zona, con il disegno del pezzo, le aree numerate e la tabella di tecnica, misure, posizione dal riferimento e rotazione.
  Il riepilogo elenca le aree per tecnica con misure e prezzo a capo.
- **Versione da scaricare** (per PDF e Photoshop): *Completa*; *Loghi e sponsor, senza nomi e numeri*; *Senza nomi, numeri e sponsor* (restano loghi, grafiche e testi); *Solo grafica all-over e dettagli* (fondo, grafica all-over, colori delle sezioni, fasce e righe scelte dal cliente). Tutte le versioni hanno la base del capo; il nome del file dice quale versione è (es. `_senza-nomi-numeri`).
- **Lavorare il PDF in Illustrator**: ogni elemento è un oggetto a sé (fondo e grafiche all-over, fasce, ogni logo, sponsor e grafica del cliente come immagine alla risoluzione originale, nomi e numeri come tracciati, linea di taglio, etichette) ed è in un **livello PDF** (Fondo, Grafica all-over, Fasce e righe, Loghi e grafiche, Sponsor, Nomi, Numeri, Linea di taglio, Etichette, Transfer DTF), che Acrobat e i RIP mostrano e permettono di spegnere. Illustrator, aprendo un PDF non creato da Illustrator, mette tutto in un solo livello ma lascia gli oggetti separati e modificabili: seleziona e sposta i singoli elementi, oppure stacca i gruppi con *Separa*.
- **File per Photoshop (ZIP)**: Photoshop apre i PDF come immagine unica, quindi per Photoshop scarica il formato *Photoshop (PSD a livelli)*: uno ZIP con un file PSD per ogni pezzo (taglia e verso; i pezzi uguali tra giocatori sono un file solo) alla risoluzione scelta (100, 150 o 200 dpi) con l’abbondanza, e un `LEGGIMI.txt`. Livelli dall’alto: *Linea di taglio*, gruppo *Giocatori (nomi e numeri)* con un sottogruppo per giocatore (acceso solo il primo: accendi quello da stampare), gruppi *Sponsor* e *Loghi e grafiche* con un livello per elemento, *Fasce e righe*, *Grafica all-over*, *Fondo*. Nel PSD tutto è in pixel (anche nomi e numeri); per la stampa a misura reale resta il riferimento il PDF.

**Prima di andare in produzione — stampa di prova** (da fare con il primo cartamodello reale):
1. Genera il PDF di un ordine di prova con una sola taglia e aprilo al **100%** (non “adatta alla pagina”): misura con il righello del visualizzatore larghezza e altezza di un pezzo e confrontale con il cartamodello.
2. Controlla che logo e numero siano alla distanza attesa dal collo (es. 10 cm) su due taglie diverse. Per il pantaloncino verifica che un’area sul davanti sinistro finisca sulla **gamba sinistra**.
3. Invia il PDF al RIP: verifica che riconosca la linea “CutContour” e se applica già la specchiatura (in quel caso lasciala disattivata qui).
4. Stampa e taglia **un solo pezzo**, sovrapponilo al cartamodello fisico e controlla taglio, abbondanza e posizione delle grafiche.
5. Solo dopo questa verifica usa i PDF per gli ordini reali.

## Dashboard

In alto a destra scegli il periodo del riepilogo: 7 giorni, 30 giorni, 3, 6, 12 o 24 mesi (la scelta resta memorizzata nel browser). Il periodo vale per numero e valore degli ordini (esclusi gli annullati), per il grafico (per giorno fino a 30 giorni, per settimana fino a 6 mesi, per mese oltre) e per “Ordini per stato”. Gli altri contatori (ordini in corso, bonifici, promemoria, richieste, clienti, prodotti) mostrano sempre la situazione attuale.

## Gestire gli ordini

- **Ordini**: filtri per stato, pagamento, tipo, date e ricerca (riferimento, nome, email, telefono).
- Nel dettaglio trovi anteprime, personalizzazioni con **download del file originale** (per le aree di stampa anche zona, tecnica, misure, posizione in cm, testo e prezzo, con un riepilogo per tecnica), i download per la produzione (vedi *Cartamodelli e file di produzione*), qualità delle grafiche (e se il cliente ha accettato una qualità bassa), roster con nomi/numeri/taglie, indirizzi, note.
- **Bozza grafica**: carica la bozza (PDF, PNG, JPG o WebP) con un messaggio facoltativo: l’ordine passa a *Bozza grafica da approvare* e il cliente la vede nel suo dettaglio ordine, dove la approva (l’ordine diventa *Confermato*) o chiede modifiche (ricevi una notifica con la sua nota; carica la nuova bozza). Se il cliente risponde su **WhatsApp o email**, usa *Approvata dal cliente fuori dal sito* (conferma l’ordine anche senza bozza caricata) o *Modifiche chieste fuori dal sito*. Con il bonifico le coordinate compaiono al cliente solo da *Confermato* in poi (saldo alla conferma d’ordine).
- **Aggiorna stato**: scegli lo stato (la barra di avanzamento del cliente si aggiorna), aggiungi un messaggio facoltativo; puoi notificare il cliente e creare un promemoria per contattarlo.
- **Pagamento**: “Conferma pagamento ricevuto” quando arriva il bonifico (o all’incasso alla consegna).
- **Spedizione**: inserisci il costo se era “da definire”: IVA e totale si ricalcolano.
- **Totali**: imponibile articoli, spedizione, IVA e totale IVA inclusa; ogni riga riporta supplementi, omaggi della promo e il **riepilogo taglie** (pezzi e numeri per taglia, per componente), presente anche nel `riepilogo.txt` dello ZIP dei file del cliente.
- **Note interne**: visibili solo allo staff.
- **Messaggio al cliente**: notifica interna collegata all’ordine.

## Ordini manuali, preventivi e test

**Ordini → Ordine / preventivo manuale**: collega un utente registrato (o inserisci i dati), aggiungi prodotti dal catalogo tramite il **configuratore interno** (anche prodotti non pubblicati) o **articoli su misura** con file e note (per ogni personalizzazione puoi indicare tecnica, misure, posizione, rotazione e area massima di riferimento: il prezzo della stampa è calcolato con le tecniche e sommato al prezzo del capo), applica prezzi personalizzati, scegli tipo (preventivo, ordine, test), pagamento, stato iniziale e spedizione.

## Promemoria

Creati automaticamente per ogni nuovo ordine, cambio stato (se richiesto) e richiesta di aggiornamento del cliente. Spunta per completarli; puoi crearne di manuali collegati a un riferimento ordine. I promemoria aperti sono nella dashboard.

## Notifiche e comunicazioni

**Notifiche → Invia**: comunicazioni interne (avvisi, sconti, saldi, suggerimenti, avvertenze, messaggi) a tutti i clienti o a utenti selezionati, con link facoltativo. Nessuna email o push: il cliente le vede nell’area personale. **Le mie notifiche** raccoglie nuovi ordini e richieste di aggiornamento.

## Contenuti

- **Home e banner**: banner annunci in cima al sito, hero, sezioni, prodotti in evidenza. Una sezione senza titolo non viene mostrata. Senza immagine hero, la home mostra la foto predefinita dell’esposizione (`public/hero/showroom.webp`) sulla destra, sfumata verso sinistra nello sfondo scuro (su mobile sotto i testi); caricando un’immagine da **Immagine hero**, questa la sostituisce con la stessa sfumatura. Per un risultato nitido usa una foto di almeno 1600 px di larghezza. L’ultima parola dei titoli della home è resa in corsivo; i punti di “Personalizzazione” scorrono a tutta larghezza, “Come funziona” avanza con lo scroll. Con almeno 3 prodotti in evidenza, la home li mostra in un carosello coverflow a giro continuo: il prodotto attivo al centro (nome e prezzo sotto), gli altri ai lati in prospettiva; scorre da solo finché il visitatore non lo tocca e si trascina, si scorre o si usa con le frecce. Prima dei box finali c’è l’**avviso qualità grafiche**: spiega che grafiche piccole o generate con l’AI senza cura possono dare stampe sgranate, mostra un confronto trascinabile tra stampa da file piccolo e da file curato e invita a richiedere una consulenza (il modulo contatti si apre con l’oggetto già compilato). Titolo, testo e punti si modificano in **Home e banner → Avviso qualità grafiche**; lasciando vuoto il titolo l’avviso sparisce. Le soglie DPI di **Impostazioni → Controllo qualità grafiche** non compaiono in home: il configuratore le usa per avvisare il cliente dopo il caricamento di una grafica.
- **Portfolio**: i progetti realizzati, cioè i post in cui le squadre mostrano divise e kit. Per ogni post: squadra, immagine (obbligatorie), titolo, didascalia, link al post originale, piattaforma e data (facoltativi). Usa solo immagini che la squadra ha autorizzato a ripubblicare. I post pubblicati compaiono in home nell’ordine dell’elenco (frecce per spostarli), come polaroid a ventaglio; il post al centro si apre come la pagina di un diario. La sezione compare solo con almeno un post pubblicato e un titolo (da **Home e banner → Sezione portfolio**).
- **FAQ**: domande ordinabili, attivabili e raggruppabili per categoria.
- **Media**: le foto dei prodotti, raggruppate per prodotto (filtri: pubblicati, tutti, senza foto). Aprendo un prodotto puoi caricare foto, cambiarne l’ordine, scegliere la principale (copertina in catalogo), scrivere il testo alternativo, sostituirle o eliminarle: è lo stesso elenco della scheda **Immagini** del prodotto.
- **Libreria grafiche**: loghi, sponsor e pattern selezionabili dai clienti (file originali ad alta risoluzione).

## Utenti

Ricerca (nome utente, nome, email, telefono), scheda con ordini e indirizzi, cambio ruolo (cliente/amministratore), disattivazione account (l’utente viene disconnesso e non può ordinare).

I clienti si registrano con nome utente e password; email e telefono sono facoltativi in registrazione ma obbligatori per inviare un ordine. Chi si è registrato senza email non può recuperare la password da solo: vedi il README (sezione *Primo account amministratore*) per reimpostarla da SQL Editor.

## Impostazioni e sistema

- **Pagine** (Chi siamo e pagine legali): testo in Markdown (`## Titolo`, `**grassetto**`, `- elenco`, `[link](/catalogo)`), con anteprima. Le pagine di sistema (Chi siamo e legali) non si eliminano ma si possono mettere in bozza.
- **Stati ordine**: etichette, descrizioni per il cliente, percentuale di avanzamento, ordine, stato iniziale/finale/annullato.
- **IVA**: aliquota applicata al totale dei nuovi ordini (i prezzi del catalogo sono IVA esclusa).
- **Dati aziendali**: anche il numero **WhatsApp**, mostrato nel footer, nella pagina Contatti e nel listino delle schede prodotto.
- **Controllo qualità grafiche**: soglie DPI e dimensione massima dei file.
- **Filtri del catalogo**: attributi extra (es. Sport) il cui valore si imposta nella scheda prodotto.
- **Banner cookie**: testo e link alla cookie policy.
- **Registro attività**: chi ha modificato cosa e quando.
