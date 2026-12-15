-- Divisa volley femminile: sagome dei modelli 3D costruiti sulle sue dime.
--
-- cap_sleeve: maglia con manichine (scollo a V davanti, rotondo dietro), la maglia ritagliata sulla
-- dima con scripts/models/cap_sleeve_cut.mjs; short_shorts: pantaloncino corto aderente, il
-- pantaloncino accorciato alla lunghezza della dima con scripts/models/shorts_cut.mjs.
-- Migration additiva: nessun dato esistente cambia.

alter type public.model_shape add value if not exists 'cap_sleeve';
alter type public.model_shape add value if not exists 'short_shorts';
