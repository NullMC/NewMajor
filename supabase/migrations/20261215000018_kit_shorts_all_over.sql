-- Pantaloncini dei kit con le gambe nel cartamodello: grafica all-over consentita come sulle maglie.
--
-- Le gambe del cartamodello sono il riferimento dell'anteprima 3D e dei file di stampa del pantaloncino
-- (davanti e dietro ricomposti dalle gambe, src/lib/patterns/legPanel.ts): il cliente può applicare
-- anche qui la grafica all-over (anche diversa per gamba) e la sublimazione nelle aree di stampa, come
-- sulla maglia. Il prezzo della grafica all-over resta quello del kit (products.all_over_price).
-- Solo dati: riguarda i componenti pantaloncino dei kit con l'all-over attivo il cui cartamodello ha
-- entrambe le gambe; gli altri restano come sono.

update public.kit_items k
   set all_over_enabled = true
 where k.model_shape in ('shorts', 'short_shorts')
   and not k.all_over_enabled
   and exists (select 1 from public.products p where p.id = k.kit_id and p.all_over_enabled)
   and exists (select 1 from public.pattern_sets s join public.pattern_pieces pp on pp.pattern_set_id = s.id
                where s.kit_item_id = k.id and pp.piece = 'leg_left')
   and exists (select 1 from public.pattern_sets s join public.pattern_pieces pp on pp.pattern_set_id = s.id
                where s.kit_item_id = k.id and pp.piece = 'leg_right');
