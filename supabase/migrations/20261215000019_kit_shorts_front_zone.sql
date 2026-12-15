-- Pantaloncini dei kit: area di stampa del davanti sulla gamba destra di chi indossa.
--
-- L'area (11 × 11 cm, 4,5 cm a destra del centro davanti in vita) stava sulla gamba sinistra, la stessa
-- dell'area fissa "Numero pantaloncino": con il numero attivo restava libera solo una striscia di
-- 11 × 2,7 cm. Specchiata sul centro (da 15,5 a 4,5 cm a sinistra del centro, stessa quota e misura)
-- passa sull'altra gamba: verificato sulle gambe del cartamodello di ogni kit (dentro il pezzo, nessuna
-- sovrapposizione con il numero). Nessun carrello od ordine usa l'area del davanti dei pantaloncini.
-- Solo dati: riguarda i pantaloncini dei kit con le due gambe nel cartamodello e l'area nella posizione
-- originale; le altre aree restano come sono.

update public.print_zones z
   set x_cm = -(z.x_cm + z.width_cm), updated_at = now()
  from public.kit_items k
 where z.kit_item_id = k.id
   and k.model_shape in ('shorts', 'short_shorts')
   and z.zone = 'front'
   and z.x_cm = 4.5 and z.width_cm = 11
   and exists (select 1 from public.pattern_sets s join public.pattern_pieces pp on pp.pattern_set_id = s.id
                where s.kit_item_id = k.id and pp.piece = 'leg_left')
   and exists (select 1 from public.pattern_sets s join public.pattern_pieces pp on pp.pattern_set_id = s.id
                where s.kit_item_id = k.id and pp.piece = 'leg_right');
