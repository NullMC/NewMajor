-- Listino "Kit gara personalizzati – stampa sublimatica" (NEW MAJOR SRL), solo dati.
--
-- Vale per DIVISA CALCIO, DIVISA BASKET, DIVISA VOLLEY MASCHILE e DIVISA VOLLEY FEMMINILE (per slug;
-- gli altri kit restano come sono). Prezzi IVA esclusa:
--   Solo T-shirt tecnica personalizzata 15,00 € · Solo pantaloncino 10,00 € ·
--   Completo Full (T-shirt + pantaloncino sublimati) 23,00 € · Completo Mix (T-shirt sublimatica +
--   pantaloncino tinta unita) 18,00 €.
--   Taglie 4XS–2XL incluse; 3XL, 4XL, 5XL + 3,00 € a pezzo su tutte le opzioni.
--   Integrazioni e riordini: da 5 pezzi prezzo di listino, da 1 a 4 pezzi + 5,00 € a pezzo.
--   Promo squadra: ogni 30 completi acquistati, 1 completo in omaggio.
--   Pagamento: saldo alla conferma d'ordine (dopo approvazione grafica); consegna entro 15 giorni
--   lavorativi dalla conferma.
-- Contenuti (FAQ, banner, home, termini) aggiornati solo dove il testo è ancora quello di partenza.
-- Le regole di prezzo e la composizione dei kit sono nella migration 21.

-- 1. Le quattro divise: prezzo base 10 € (= solo pantaloncino) e opzione "Composizione"
do $$
declare
  p        record;
  v_top    uuid;
  v_label  text;
  v_short  uuid;
  v_opt    uuid;
begin
  for p in select id from public.products
           where slug in ('divisa-calcio', 'divisa-basket', 'divisa-volley-maschile', 'divisa-volley-femminile')
             and deleted_at is null and product_type = 'kit'
  loop
    select id, label into v_top, v_label from public.kit_items
     where kit_id = p.id and model_shape in ('tshirt', 'tank', 'cap_sleeve') order by sort_order limit 1;
    select id into v_short from public.kit_items
     where kit_id = p.id and model_shape in ('shorts', 'short_shorts') order by sort_order limit 1;
    continue when v_top is null or v_short is null;

    update public.products
       set base_price = 10,
           size_surcharges = '{"3XL": 3, "4XL": 3, "5XL": 3}'::jsonb,
           small_order_qty = 5,
           small_order_surcharge = 5,
           promo_free_every = 30,
           supply_terms = E'Pagamento: saldo alla conferma d''ordine (dopo approvazione grafica).\nConsegna: entro 15 giorni lavorativi dalla conferma.',
           -- "grafiche, numeri, nomi e sponsor illimitati": il massimo consentito dal sistema
           free_elements_max = 30,
           updated_at = now()
     where id = p.id;

    update public.kit_items
       set sizes = array['4XS', '3XS', '2XS', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL']
     where kit_id = p.id;

    -- stampa sublimatica (inclusa nel prezzo) su tutte le aree di stampa, fino a 20 elementi per area
    update public.print_zones
       set techniques = array['sublimation'], max_items = 20, updated_at = now()
     where kit_item_id in (v_top, v_short);

    if not exists (select 1 from public.product_options where product_id = p.id and name = 'Composizione') then
      insert into public.product_options (product_id, name, help_text, is_required, is_multiple, sort_order)
      values (p.id, 'Composizione', 'Prezzi a pezzo IVA esclusa, stampa sublimatica inclusa.', true, false, 0)
      returning id into v_opt;
      insert into public.product_option_values (option_id, label, price_delta, sort_order, is_active, kit_modes) values
        (v_opt, 'Completo Full', 13, 0, true, '{}'::jsonb),
        (v_opt, 'Completo Mix', 8, 1, true, jsonb_build_object(v_short::text, 'plain')),
        (v_opt, 'Solo ' || lower(v_label), 5, 2, true, jsonb_build_object(v_short::text, 'off')),
        (v_opt, 'Solo pantaloncino', 0, 3, true, jsonb_build_object(v_top::text, 'off'));
    end if;
  end loop;
end $$;

-- 2. Dati aziendali: ragione sociale e WhatsApp del listino
update public.settings
   set value = value || '{"name": "NEW MAJOR SRL", "whatsapp": "+39 375 647 4412"}'::jsonb, updated_at = now()
 where key = 'company';

-- 3. Banner del sito: promo squadra
update public.site_content
   set value = jsonb_build_object('enabled', true, 'link', coalesce(value->>'link', ''),
                                  'text', 'Promo squadra: ogni 30 completi acquistati, 1 completo è in omaggio!'),
       updated_at = now()
 where key = 'site.banner' and coalesce(value->>'text', '') = '';

-- 4. Home, "Come funziona": il passo dell'ordine cita la bozza grafica
update public.site_content
   set value = jsonb_set(value, '{process,steps,2,text}', '"Approva la bozza grafica e paga con bonifico o alla consegna."'::jsonb),
       updated_at = now()
 where key = 'home.sections'
   and value #>> '{process,steps,2,text}' = 'Paga alla consegna o con bonifico bancario.';

-- 5. FAQ: pagamenti aggiornata, nuove domande sul listino
update public.faqs
   set answer = 'Puoi scegliere tra pagamento alla consegna e bonifico bancario. Con il bonifico il saldo si versa alla conferma dell''ordine, dopo l''approvazione della bozza grafica: le coordinate e la causale compaiono nel dettaglio dell''ordine.',
       updated_at = now()
 where question = 'Quali metodi di pagamento sono disponibili?'
   and answer = 'Puoi scegliere tra pagamento alla consegna e bonifico bancario. In caso di bonifico, le coordinate e le istruzioni sono riportate nel dettaglio dell''ordine dopo la conferma.';

insert into public.faqs (question, answer, category, sort_order, is_active)
select v.q, v.a, v.c, v.s, true
  from (values
    ('Quanto costano i kit gara personalizzati?',
     'Listino kit gara con stampa sublimatica, prezzi a pezzo IVA esclusa: Solo T-shirt tecnica personalizzata 15,00 €; Solo pantaloncino tecnico personalizzato 10,00 €; Completo Full personalizzato (T-shirt + pantaloncino sublimati) 23,00 €; Completo Mix (T-shirt sublimatica + pantaloncino tinta unita) 18,00 €. Sulla T-shirt grafiche, numeri, nomi e sponsor sono illimitati; il pantaloncino ha la stampa integrale coordinata con grafiche, loghi e numeri.',
     'Kit gara', 50),
    ('I prezzi includono l''IVA?',
     'No: i prezzi del sito sono IVA esclusa. L''IVA viene aggiunta nel totale dell''ordine, che vedi nel carrello e al checkout.',
     'Pagamenti', 55),
    ('Quali taglie sono disponibili per i kit gara?',
     'Dalla 4XS alla 2XL le taglie sono incluse nel prezzo. Le taglie 3XL, 4XL e 5XL hanno un supplemento di 3,00 € + IVA a pezzo, su tutte le opzioni.',
     'Kit gara', 60),
    ('Posso integrare o riordinare dei kit?',
     'Sì. Per integrazioni e riordini da 5 pezzi in su si applica lo stesso prezzo di listino; da 1 a 4 pezzi si aggiunge un supplemento di 5,00 € + IVA a pezzo.',
     'Kit gara', 70),
    ('Come funziona la promo squadra?',
     'Ogni 30 completi acquistati, 1 completo è in omaggio. L''omaggio è calcolato automaticamente sulla riga d''ordine dei completi (Full o Mix).',
     'Kit gara', 80),
    ('Come approvo la bozza grafica?',
     'Dopo l''ordine prepariamo la bozza grafica: la trovi nel dettaglio dell''ordine, nella tua area personale, dove puoi approvarla o chiedere modifiche. Puoi approvarla anche rispondendo al messaggio WhatsApp o email con cui te la inviamo. Con l''approvazione l''ordine è confermato.',
     'Ordini', 90),
    ('Quando si paga e in quanto tempo arrivano i kit?',
     'Il saldo si versa alla conferma dell''ordine, dopo l''approvazione della bozza grafica. I kit gara vengono consegnati entro 15 giorni lavorativi dalla conferma.',
     'Kit gara', 100)
  ) as v(q, a, c, s)
 where not exists (select 1 from public.faqs f where f.question = v.q);

-- 6. Termini e condizioni: prezzi IVA esclusa, bozza grafica, saldo alla conferma, consegna
update public.pages
   set content = replace(content,
         'I prezzi sono indicati in euro. Il totale dell''ordine viene ricalcolato dal sistema al momento dell''invio.',
         'I prezzi sono indicati in euro, **IVA esclusa**: l''IVA è calcolata con l''aliquota vigente e aggiunta nel totale dell''ordine. Il totale dell''ordine viene ricalcolato dal sistema al momento dell''invio.'),
       updated_at = now()
 where slug = 'termini-e-condizioni'
   and position('I prezzi sono indicati in euro. Il totale dell''ordine viene ricalcolato dal sistema al momento dell''invio.' in content) > 0;

update public.pages
   set content = replace(content,
         'Il contratto si intende concluso con la conferma da parte di New Major, che avviene dopo la verifica della configurazione e delle grafiche.',
         'Prima della produzione New Major invia al cliente la bozza grafica, che il cliente approva dal dettaglio dell''ordine oppure rispondendo al messaggio (WhatsApp o email) con cui l''ha ricevuta. Il contratto si intende concluso con la conferma da parte di New Major, che avviene dopo la verifica della configurazione e l''approvazione della bozza grafica. Per i kit gara personalizzati la consegna avviene entro 15 giorni lavorativi dalla conferma.'),
       updated_at = now()
 where slug = 'termini-e-condizioni'
   and position('Il contratto si intende concluso con la conferma da parte di New Major, che avviene dopo la verifica della configurazione e delle grafiche.' in content) > 0;

update public.pages
   set content = replace(content,
         'In caso di bonifico, le coordinate e la causale sono indicate nel dettaglio dell''ordine; l''ordine viene lavorato secondo quanto comunicato nella conferma.',
         'In caso di bonifico, il saldo si versa alla conferma dell''ordine, dopo l''approvazione della bozza grafica: le coordinate e la causale sono indicate nel dettaglio dell''ordine.'),
       updated_at = now()
 where slug = 'termini-e-condizioni'
   and position('In caso di bonifico, le coordinate e la causale sono indicate nel dettaglio dell''ordine; l''ordine viene lavorato secondo quanto comunicato nella conferma.' in content) > 0;
