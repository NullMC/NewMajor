-- Listino kit gara: IVA, opzioni dei kit (composizione), regole di prezzo, bozza grafica da approvare.
--
-- 1. IVA: i prezzi del catalogo sono IVA esclusa. settings.tax.rate (22) è l'aliquota; ogni ordine salva
--    vat_rate e vat_amount e il trigger orders_totals calcola total = subtotal + spedizione + IVA
--    (vale per place_order, ordini manuali e spedizione aggiornata dall'admin). Gli ordini già esistenti
--    restano con IVA 0 e totale invariato.
-- 2. Opzioni dei kit: product_option_values.kit_modes indica per ogni componente del kit 'plain' (tinta
--    unita, senza stampe) o 'off' (escluso). La configurazione non può personalizzare quei componenti; il
--    roster ha le taglie solo dei componenti presenti (e devono essere tra quelle del componente).
-- 3. Regole di prezzo per prodotto: supplementi per taglia (size_surcharges, una volta per capo o completo,
--    il più alto tra i capi presenti), supplemento a pezzo sotto una quantità (small_order_qty /
--    small_order_surcharge), promo "1 omaggio ogni N" (promo_free_every, solo per i completi: nessun
--    componente escluso) e condizioni di fornitura (supply_terms). line_pricing restituisce il dettaglio,
--    salvato in order_items.pricing; compute_line_total ne restituisce il totale.
-- 4. Bozza grafica: stato "Bozza grafica da approvare", tabella order_proofs e bucket privato order-proofs.
--    L'admin carica la bozza (admin_add_proof) o registra un'approvazione ricevuta fuori dal sito
--    (admin_record_proof_decision); il cliente approva o chiede modifiche (respond_to_proof). L'approvazione
--    conferma l'ordine.

-- 1. IVA -------------------------------------------------------------------------------------------
insert into public.settings (key, value, is_public) values ('tax', '{"rate": 22}', true)
on conflict (key) do nothing;

alter table public.orders
  add column vat_rate numeric(5,2) check (vat_rate >= 0 and vat_rate < 100),
  add column vat_amount numeric(12,2) not null default 0;
update public.orders set vat_rate = 0 where vat_rate is null;
alter table public.orders alter column vat_rate set not null;

create or replace function public.orders_totals()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.vat_rate is null then
    new.vat_rate := coalesce((select (value->>'rate')::numeric from settings where key = 'tax'), 0);
  end if;
  new.vat_amount := round((coalesce(new.subtotal, 0) + coalesce(new.shipping_cost, 0)) * new.vat_rate / 100, 2);
  new.total := coalesce(new.subtotal, 0) + coalesce(new.shipping_cost, 0) + new.vat_amount;
  return new;
end $$;
create trigger orders_totals before insert or update of subtotal, shipping_cost, vat_rate, total, vat_amount on public.orders
  for each row execute function public.orders_totals();

alter table public.order_items add column pricing jsonb;

-- 2-3. Opzioni dei kit e regole di prezzo ---------------------------------------------------------------
alter table public.product_option_values
  add column kit_modes jsonb not null default '{}'::jsonb
    check (jsonb_typeof(kit_modes) = 'object' and not jsonb_path_exists(kit_modes, '$.* ? (@ != "plain" && @ != "off")'));

alter table public.products
  add column size_surcharges jsonb not null default '{}'::jsonb
    check (jsonb_typeof(size_surcharges) = 'object'
           and not jsonb_path_exists(size_surcharges, '$.* ? (@.type() != "number" || @ < 0 || @ > 1000)')),
  add column small_order_qty integer check (small_order_qty between 2 and 1000),
  add column small_order_surcharge numeric(10,2) not null default 0 check (small_order_surcharge between 0 and 1000),
  add column promo_free_every integer check (promo_free_every between 2 and 1000),
  add column supply_terms text check (char_length(supply_terms) <= 1000);

-- Componenti del kit esclusi o in tinta unita secondo le opzioni scelte: { kitItemId: 'off' | 'plain' }
create or replace function public.config_kit_modes(p_product uuid, p_config jsonb)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(s.k, s.m), '{}'::jsonb)
  from (
    select m.key as k, case when bool_or(m.value = 'off') then 'off' else 'plain' end as m
    from product_option_values v
    join product_options o on o.id = v.option_id
    cross join lateral jsonb_each_text(v.kit_modes) m
    where o.product_id = p_product and v.is_active
      and jsonb_typeof(p_config->'optionValueIds') = 'array'
      and v.id::text in (select x from jsonb_array_elements_text(p_config->'optionValueIds') x)
    group by m.key
  ) s;
$$;
grant execute on function public.config_kit_modes(uuid, jsonb) to anon, authenticated;

-- Dettaglio del prezzo di una riga: unità, supplementi, omaggi, sconto e totale
create or replace function public.line_pricing(p_product uuid, p_config jsonb, p_quantity integer)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_p      products%rowtype;
  v_unit   numeric(12,2) := public.compute_unit_price(p_product, p_config);
  v_modes  jsonb := public.config_kit_modes(p_product, p_config);
  v_disc   numeric(5,2);
  v_size   numeric(12,2) := 0;
  v_size_n integer := 0;
  v_small  numeric(12,2) := 0;
  v_free   integer := 0;
  v_promo  numeric(12,2) := 0;
  v_row    numeric(10,2);
  v_q      integer;
  r        record;
begin
  select * into v_p from products where id = p_product;
  select coalesce(max(discount_percent), 0) into v_disc
  from price_tiers where product_id = p_product and min_quantity <= p_quantity;

  -- Supplementi per taglia: una volta per unità (capo o completo), il più alto tra i capi presenti
  if v_p.size_surcharges <> '{}'::jsonb and jsonb_typeof(p_config->'roster') = 'array' then
    for r in select e from jsonb_array_elements(p_config->'roster') e loop
      v_q := greatest(coalesce((r.e->>'quantity')::int, 1), 1);
      if v_p.product_type = 'kit' then
        select coalesce(max((v_p.size_surcharges->>(r.e->'sizes'->>k.id::text))::numeric), 0) into v_row
        from kit_items k
        where k.kit_id = p_product and coalesce(v_modes->>k.id::text, '') <> 'off'
          and jsonb_typeof(r.e->'sizes') = 'object';
      else
        v_row := coalesce((v_p.size_surcharges->>(r.e->>'size'))::numeric, 0);
      end if;
      if coalesce(v_row, 0) > 0 then
        v_size := v_size + v_row * v_q;
        v_size_n := v_size_n + v_q;
      end if;
    end loop;
  end if;

  -- Ordini piccoli (integrazioni e riordini): supplemento a pezzo sotto la quantità indicata
  if v_p.small_order_qty is not null and p_quantity < v_p.small_order_qty and v_p.small_order_surcharge > 0 then
    v_small := v_p.small_order_surcharge * p_quantity;
  end if;

  -- Promo "1 ogni N": solo per i completi (nessun componente escluso), al prezzo unitario
  if v_p.promo_free_every is not null
     and not exists (select 1 from jsonb_each_text(v_modes) m where m.value = 'off') then
    v_free := p_quantity / v_p.promo_free_every;
    v_promo := v_free * v_unit;
  end if;

  return jsonb_build_object(
    'unit', v_unit, 'quantity', p_quantity,
    'sizeSurcharge', v_size, 'sizeSurchargeQty', v_size_n,
    'smallOrderSurcharge', v_small,
    'promoFree', v_free, 'promoDiscount', v_promo,
    'discountPercent', v_disc,
    'total', round((v_unit * p_quantity + v_size + v_small - v_promo) * (1 - v_disc / 100), 2));
end $$;
grant execute on function public.line_pricing(uuid, jsonb, integer) to anon, authenticated;

create or replace function public.compute_line_total(p_product uuid, p_config jsonb, p_quantity integer)
returns numeric language sql stable security definer set search_path = public as $$
  select (public.line_pricing(p_product, p_config, p_quantity)->>'total')::numeric;
$$;
grant execute on function public.compute_line_total(uuid, jsonb, integer) to anon, authenticated;


-- Validazione (dalla migration 20) con le opzioni dei kit e le taglie dei componenti
create or replace function public.validate_configuration(p_product uuid, p_config jsonb, p_quantity integer)
returns void language plpgsql stable security definer set search_path = public as $$
declare
  v_p products%rowtype;
  v_gt uuid := nullif(p_config->>'garmentTypeId', '')::uuid;
  v_n integer := 0;
  v_kits uuid[];
  v_els jsonb := case when jsonb_typeof(p_config->'elements') = 'array' then p_config->'elements' else '[]'::jsonb end;
  v_modes jsonb := public.config_kit_modes(p_product, p_config);
  r record;
begin
  select * into v_p from products where id = p_product;
  if not found then raise exception 'product_not_found'; end if;

  -- Articoli non personalizzabili online (non configurabili o con personalizzazione su consulenza):
  -- solo colore, taglie e quantità
  if not v_p.is_configurable or v_p.customization_mode = 'consultation' then
    if jsonb_array_length(v_els) > 0
       or exists (
         select 1 from jsonb_each(case when jsonb_typeof(p_config->'areas') = 'object' then p_config->'areas' else '{}'::jsonb end) a
         where jsonb_typeof(a.value) = 'object' and coalesce(a.value->>'enabled', '') = 'true')
       or (jsonb_typeof(p_config->'allOver') = 'array' and jsonb_array_length(p_config->'allOver') > 0)
       or (jsonb_typeof(p_config->'bands') = 'array' and jsonb_array_length(p_config->'bands') > 0)
       or jsonb_typeof(p_config->'numberLogo') = 'object' then
      raise exception 'customization_not_allowed:%', v_p.name;
    end if;
  end if;

  if p_quantity < v_p.min_quantity then
    raise exception 'min_quantity:%:%', v_p.name, v_p.min_quantity;
  end if;

  if exists (select 1 from product_garment_types where product_id = p_product) then
    if v_gt is null or not exists (
      select 1 from product_garment_types where product_id = p_product and garment_type_id = v_gt
    ) then
      raise exception 'garment_type_required:%', v_p.name;
    end if;
  end if;

  if exists (select 1 from product_variants where product_id = p_product and is_active)
     and not exists (
       select 1 from product_variants
       where product_id = p_product and is_active and id = nullif(p_config->>'variantId','')::uuid
     ) then
    raise exception 'variant_required:%', v_p.name;
  end if;

  for r in select o.id, o.name from product_options o where o.product_id = p_product and o.is_required loop
    if not exists (
      select 1 from product_option_values v
      where v.option_id = r.id and v.is_active
        and jsonb_typeof(p_config->'optionValueIds') = 'array'
        and v.id in (select x::uuid from jsonb_array_elements_text(p_config->'optionValueIds') x)
    ) then
      raise exception 'option_required:%', r.name;
    end if;
  end loop;

  for r in select a.id, a.name from customization_areas a
           where a.product_id = p_product and a.is_active and a.is_required
             and v_p.is_configurable and v_p.customization_mode = 'online' loop
    if not coalesce((p_config->'areas'->(r.id::text)->>'enabled')::boolean, false) then
      raise exception 'area_required:%', r.name;
    end if;
  end loop;

  if v_p.product_type = 'simple' and cardinality(v_p.sizes) > 0
     and jsonb_typeof(p_config->'roster') = 'array' then
    if exists (
      select 1 from jsonb_array_elements(p_config->'roster') e
      where not (coalesce(e->>'size', '') = any (v_p.sizes))
    ) then
      raise exception 'invalid_size:%', v_p.name;
    end if;
  end if;

  select coalesce(array_agg(id), '{}') into v_kits from kit_items where kit_id = p_product;

  -- Kit: taglie del roster per i componenti presenti (tra quelle del componente), nessuna per gli esclusi
  if v_p.product_type = 'kit' and jsonb_typeof(p_config->'roster') = 'array' then
    if exists (
      select 1 from jsonb_array_elements(p_config->'roster') e cross join kit_items k
      where k.kit_id = p_product and (
           (coalesce(v_modes->>k.id::text, '') = 'off' and coalesce(e->'sizes'->>k.id::text, '') <> '')
        or (coalesce(v_modes->>k.id::text, '') <> 'off' and cardinality(k.sizes) > 0
            and not (coalesce(e->'sizes'->>k.id::text, '') = any (k.sizes))))
    ) then
      raise exception 'invalid_size:%', v_p.name;
    end if;
  end if;

  -- Componenti esclusi o in tinta unita (opzioni del kit): nessuna personalizzazione
  if v_modes <> '{}'::jsonb and (
       exists (select 1 from jsonb_array_elements(v_els) e where coalesce(v_modes->>(e->>'kitItemId'), '') <> '')
    or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_config->'allOver') = 'array' then p_config->'allOver' else '[]'::jsonb end) a
               where coalesce(v_modes->>(a->>'kitItemId'), '') <> '')
    or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_config->'bands') = 'array' then p_config->'bands' else '[]'::jsonb end) b
               where coalesce(v_modes->>(b->>'kitItemId'), '') <> '')
    or exists (
      select 1
      from jsonb_each(case when jsonb_typeof(p_config->'areas') = 'object' then p_config->'areas' else '{}'::jsonb end) e
      join customization_areas a on a.id::text = e.key and a.product_id = p_product
      where jsonb_typeof(e.value) = 'object' and coalesce(e.value->>'enabled', '') = 'true'
        and a.kit_item_id is not null and coalesce(v_modes->>(a.kit_item_id::text), '') <> '')
  ) then
    raise exception 'kit_item_not_included';
  end if;

  -- Loghi e sponsor liberi delle versioni precedenti (senza tecnica): regole di prima
  if p_config ? 'elements' and jsonb_typeof(p_config->'elements') <> 'array' then
    raise exception 'invalid_element';
  end if;
  select count(*) into v_n from jsonb_array_elements(v_els) e where coalesce(e->>'technique', '') = '';
  if v_n > 0 then
    if v_p.free_elements_max = 0 then raise exception 'elements_not_allowed:%', v_p.name; end if;
    if v_n > v_p.free_elements_max then raise exception 'too_many_elements:%:%', v_p.name, v_p.free_elements_max; end if;
    if exists (
      select 1 from jsonb_array_elements(v_els) e
      where coalesce(e->>'technique', '') = '' and (
         jsonb_typeof(e) <> 'object'
         or coalesce(e->>'kind', '') not in ('logo', 'sponsor')
         or not (coalesce(e->>'zone', '') = any (v_p.free_zones))
         or jsonb_typeof(e->'asset') <> 'object'
         or coalesce(e->'asset'->>'path', '') = ''
         or jsonb_typeof(e->'widthCm') <> 'number'
         or jsonb_typeof(e->'xCm') <> 'number'
         or jsonb_typeof(e->'yCm') <> 'number'
         or (e->>'widthCm')::numeric < v_p.free_min_width_cm
         or (e->>'widthCm')::numeric > v_p.free_max_width_cm
         or abs((e->>'xCm')::numeric) > 200
         or abs((e->>'yCm')::numeric) > 200)
    ) then
      raise exception 'invalid_element';
    end if;
  end if;

  -- Aree di stampa (con tecnica): forma dei dati
  if exists (
    select 1 from jsonb_array_elements(v_els) e
    where coalesce(e->>'technique', '') <> '' and (
         coalesce(e->>'kind', '') not in ('graphic', 'text', 'logo', 'sponsor')
         or coalesce(e->>'zone', '') not in ('front', 'back', 'sleeve_left', 'sleeve_right')
         or (e ? 'slot' and (jsonb_typeof(e->'slot') <> 'string' or char_length(e->>'slot') > 40))
         or jsonb_typeof(e->'widthCm') <> 'number' or jsonb_typeof(e->'heightCm') <> 'number'
         or jsonb_typeof(e->'xCm') <> 'number' or jsonb_typeof(e->'yCm') <> 'number'
         or (e->>'widthCm')::numeric <= 0 or (e->>'heightCm')::numeric <= 0
         or (v_p.product_type = 'kit' and not (coalesce(e->>'kitItemId', '') <> '' and (e->>'kitItemId') = any (v_kits::text[])))
         or (v_p.product_type <> 'kit' and coalesce(e->>'kitItemId', '') <> '')
         or (e->>'kind' = 'text' and (char_length(trim(coalesce(e->>'text', ''))) not between 1 and 40))
         or (e->>'kind' <> 'text' and (jsonb_typeof(e->'asset') <> 'object' or coalesce(e->'asset'->>'path', '') = '')))
  ) then
    raise exception 'invalid_element';
  end if;

  -- zona, categoria, tecnica e numero massimo di aree
  for r in
    select e.value as el, z.*, t.code as t_code, t.is_active as t_active, t.all_over_only
    from jsonb_array_elements(v_els) e
    left join print_zones z on z.product_id = p_product and z.zone = e.value->>'zone' and z.slot = coalesce(e.value->>'slot', '')
      and z.kit_item_id is not distinct from nullif(e.value->>'kitItemId', '')::uuid
    left join print_techniques t on t.code = e.value->>'technique'
    where coalesce(e.value->>'technique', '') <> ''
  loop
    if r.id is null then raise exception 'zone_not_allowed:%', r.el->>'zone'; end if;
    if r.t_code is null or not r.t_active or not (r.t_code = any (r.techniques)) then
      raise exception 'technique_not_allowed:%', r.el->>'technique';
    end if;
    if r.all_over_only and not (v_p.all_over_enabled and (
         nullif(r.el->>'kitItemId', '') is null
         or exists (select 1 from kit_items k where k.id::text = r.el->>'kitItemId' and k.all_over_enabled))) then
      raise exception 'technique_not_allowed:%', r.el->>'technique';
    end if;
    if (r.el->>'kind' = 'text' and not r.allow_text) or (r.el->>'kind' <> 'text' and not r.allow_graphic) then
      raise exception 'category_not_allowed:%', r.el->>'zone';
    end if;
    -- dentro l'area massima (ingombro del rettangolo ruotato, tolleranza 0,05 cm)
    if not public.print_box_inside(r.el, r.x_cm, r.y_cm, r.width_cm, r.height_cm) then
      raise exception 'element_outside_zone:%', r.el->>'zone';
    end if;
  end loop;

  for r in
    select z.zone, z.max_items from jsonb_array_elements(v_els) e
    join print_zones z on z.product_id = p_product and z.zone = e->>'zone' and z.slot = coalesce(e->>'slot', '')
      and z.kit_item_id is not distinct from nullif(e->>'kitItemId', '')::uuid
    where coalesce(e->>'technique', '') <> ''
    group by z.id, z.zone, z.max_items having count(*) > z.max_items
  loop
    raise exception 'too_many_in_zone:%:%', r.zone, r.max_items;
  end loop;

  -- nessuna sovrapposizione tra aree della stessa zona
  if exists (
    select 1
    from jsonb_array_elements(v_els) with ordinality a(e, i)
    join jsonb_array_elements(v_els) with ordinality b(e, j) on a.i < b.j
    where coalesce(a.e->>'technique', '') <> '' and coalesce(b.e->>'technique', '') <> ''
      and a.e->>'zone' = b.e->>'zone' and coalesce(a.e->>'kitItemId', '') = coalesce(b.e->>'kitItemId', '')
      and public.print_boxes_overlap(a.e, b.e)
  ) then
    raise exception 'elements_overlap';
  end if;

  -- Grafica all-over
  if p_config ? 'allOver' and jsonb_typeof(p_config->'allOver') <> 'array' then
    raise exception 'invalid_all_over';
  end if;
  if jsonb_typeof(p_config->'allOver') = 'array' and jsonb_array_length(p_config->'allOver') > 0 then
    if not v_p.all_over_enabled then raise exception 'all_over_not_allowed:%', v_p.name; end if;
    if exists (
      select 1 from jsonb_array_elements(p_config->'allOver') e
      where jsonb_typeof(e) <> 'object'
         or jsonb_typeof(e->'asset') <> 'object'
         or coalesce(e->'asset'->>'path', '') = ''
         or (v_p.product_type = 'kit' and not (coalesce(e->>'kitItemId', '') <> ''
               and (e->>'kitItemId') = any (array(select id::text from kit_items where kit_id = p_product and all_over_enabled))))
         or (v_p.product_type <> 'kit' and coalesce(e->>'kitItemId', '') <> '')
         or (e ? 'overrides' and jsonb_typeof(e->'overrides') <> 'object')
         or exists (
           select 1 from jsonb_each(case when jsonb_typeof(e->'overrides') = 'object' then e->'overrides' else '{}'::jsonb end) o
           where o.key not in ('front', 'back', 'sleeve_left', 'sleeve_right', 'leg_left', 'leg_right')
              or jsonb_typeof(o.value) <> 'object'
              or coalesce(o.value->>'path', '') = ''
         )
         or (e ? 'colors' and jsonb_typeof(e->'colors') <> 'object')
         or exists (
           select 1 from jsonb_each_text(case when jsonb_typeof(e->'colors') = 'object' then e->'colors' else '{}'::jsonb end) c
           where c.key not in ('front', 'back', 'sleeve_left', 'sleeve_right', 'leg_left', 'leg_right')
              or c.value !~ '^#[0-9A-Fa-f]{6}$'
         )
    ) then
      raise exception 'invalid_all_over';
    end if;
    if (select count(distinct coalesce(e->>'kitItemId', '')) from jsonb_array_elements(p_config->'allOver') e)
       <> jsonb_array_length(p_config->'allOver') then
      raise exception 'invalid_all_over';
    end if;
  end if;

  -- Fasce
  if p_config ? 'bands' and jsonb_typeof(p_config->'bands') <> 'array' then
    raise exception 'invalid_band';
  end if;
  if jsonb_typeof(p_config->'bands') = 'array' and jsonb_array_length(p_config->'bands') > 0 then
    if exists (
      select 1 from jsonb_array_elements(p_config->'bands') b
      where jsonb_typeof(b) <> 'object'
         or coalesce(b->>'mode', '') not in ('color', 'graphic')
         or (b->>'mode' = 'color' and coalesce(b->>'color', '') !~ '^#[0-9A-Fa-f]{6}$')
         or (b->>'mode' = 'graphic' and (jsonb_typeof(b->'asset') <> 'object' or coalesce(b->'asset'->>'path', '') = ''))
         or (v_p.product_type = 'kit' and not exists (
               select 1 from kit_items k where k.kit_id = p_product and k.band_enabled and k.id::text = coalesce(b->>'kitItemId', '')))
         or (v_p.product_type <> 'kit' and (coalesce(b->>'kitItemId', '') <> '' or not v_p.band_enabled))
    ) then
      raise exception 'invalid_band';
    end if;
    if (select count(distinct coalesce(b->>'kitItemId', '')) from jsonb_array_elements(p_config->'bands') b)
       <> jsonb_array_length(p_config->'bands') then
      raise exception 'invalid_band';
    end if;
  end if;

  -- Nomi e numeri: misure scelte dal cliente (cm), solo per le aree nome/numero, da 1 cm a quelle di
  -- stampa dell'area (tolleranza 0,05 cm)
  if exists (
    select 1
    from jsonb_each(case when jsonb_typeof(p_config->'areas') = 'object' then p_config->'areas' else '{}'::jsonb end) e
    join customization_areas a on a.id::text = e.key and a.product_id = p_product
    where jsonb_typeof(e.value) = 'object' and (
         (e.value ? 'widthCm' and (a.area_type not in ('text', 'number') or jsonb_typeof(e.value->'widthCm') <> 'number'
            or (e.value->>'widthCm')::numeric < 1 or (e.value->>'widthCm')::numeric > a.print_width_cm + 0.05))
      or (e.value ? 'heightCm' and (a.area_type not in ('text', 'number') or jsonb_typeof(e.value->'heightCm') <> 'number'
            or (e.value->>'heightCm')::numeric < 1 or (e.value->>'heightCm')::numeric > a.print_height_cm + 0.05)))
  ) then
    raise exception 'invalid_text_size';
  end if;

  -- Caratteri di nomi, numeri e testi
  if p_config ? 'textStyle' and jsonb_typeof(p_config->'textStyle') <> 'object' then
    raise exception 'invalid_text_style';
  end if;
  if jsonb_typeof(p_config->'textStyle') = 'object' and (
       coalesce(p_config->'textStyle'->>'font', 'block') not in ('block', 'condensed', 'wide', 'classic')
    or coalesce(p_config->'textStyle'->>'numberFont', 'block') not in ('block', 'condensed', 'wide', 'classic')) then
    raise exception 'invalid_text_style';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_els) e
    where e ? 'font' and coalesce(e->>'font', '') not in ('block', 'condensed', 'wide', 'classic')
  ) then
    raise exception 'invalid_element';
  end if;

  -- Logo nei numeri (gratuito): un file, con almeno un'area numero attiva
  if p_config ? 'numberLogo' and jsonb_typeof(p_config->'numberLogo') not in ('object', 'null') then
    raise exception 'invalid_number_logo';
  end if;
  if jsonb_typeof(p_config->'numberLogo') = 'object' then
    if coalesce(p_config->'numberLogo'->>'path', '') = '' or not exists (
      select 1 from customization_areas a
      where a.product_id = p_product and a.is_active and a.area_type = 'number'
        and jsonb_typeof(p_config->'areas'->(a.id::text)) = 'object'
        and coalesce(p_config->'areas'->(a.id::text)->>'enabled', '') = 'true'
    ) then
      raise exception 'invalid_number_logo';
    end if;
  end if;
end $$;

-- Checkout: dettaglio del prezzo per riga, IVA dal trigger, testo sulla bozza grafica
create or replace function public.place_order(
  p_payment_method  payment_method,
  p_shipping_address jsonb,
  p_billing_address  jsonb default null,
  p_customer         jsonb default '{}'::jsonb,
  p_notes            text default null
) returns table (order_id uuid, reference text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_uid       uuid := auth.uid();
  v_profile   profiles%rowtype;
  v_cart      uuid;
  v_order     uuid;
  v_ref       text;
  v_status    uuid;
  v_subtotal  numeric(12,2) := 0;
  v_shipping  numeric(12,2);
  v_ship_cfg  jsonb;
  v_item      record;
  v_qty       integer;
  v_unit      numeric(12,2);
  v_line      numeric(12,2);
  v_pricing   jsonb;
  v_oi        uuid;
  v_name      text;
  v_email     text;
  v_phone     text;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;

  select * into v_profile from profiles where id = v_uid;
  if not found or not v_profile.is_active then raise exception 'account_disabled'; end if;

  if coalesce(trim(p_shipping_address->>'full_name'), '') = ''
     or coalesce(trim(p_shipping_address->>'line1'), '') = ''
     or coalesce(trim(p_shipping_address->>'city'), '') = ''
     or coalesce(trim(p_shipping_address->>'postal_code'), '') = '' then
    raise exception 'invalid_shipping_address';
  end if;

  select id into v_cart from carts where user_id = v_uid;
  if v_cart is null or not exists (select 1 from cart_items where cart_id = v_cart) then
    raise exception 'empty_cart';
  end if;

  select id into v_status from order_statuses
  where is_active and is_initial order by sort_order limit 1;
  if v_status is null then
    select id into v_status from order_statuses
    where is_active and not is_cancelled order by sort_order limit 1;
  end if;
  if v_status is null then raise exception 'no_order_status_configured'; end if;

  v_name := coalesce(nullif(trim(p_customer->>'name'), ''), v_profile.full_name, p_shipping_address->>'full_name');
  -- Email e telefono sono obbligatori per ordinare (la registrazione non li richiede).
  v_email := lower(coalesce(nullif(trim(p_customer->>'email'), ''), v_profile.email));
  v_phone := left(coalesce(nullif(trim(p_customer->>'phone'), ''), v_profile.phone), 40);
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or public.is_username_email(v_email) then
    raise exception 'email_required';
  end if;
  if v_phone is null or length(regexp_replace(v_phone, '\D', '', 'g')) < 6 then
    raise exception 'phone_required';
  end if;
  -- I recapiti indicati al primo ordine vengono salvati nel profilo
  update profiles set email = coalesce(email, v_email), phone = coalesce(phone, v_phone) where id = v_uid;

  v_ref := public.next_order_reference();

  insert into orders (
    reference, user_id, kind, status_id, payment_method, payment_status,
    customer_name, customer_email, customer_phone,
    shipping_address, billing_address, customer_notes, created_by
  ) values (
    v_ref, v_uid, 'order', v_status, p_payment_method,
    case when p_payment_method = 'bank_transfer' then 'awaiting_transfer'::payment_status else 'pending'::payment_status end,
    left(v_name, 160),
    left(v_email, 254),
    v_phone,
    p_shipping_address, p_billing_address, left(p_notes, 2000), v_uid
  ) returning id into v_order;

  for v_item in
    select ci.id, ci.product_id, ci.configuration, ci.quantity,
           p.name, p.slug, p.is_published, p.deleted_at, p.availability, p.product_type, p.base_price
    from cart_items ci join products p on p.id = ci.product_id
    where ci.cart_id = v_cart
    order by ci.created_at
  loop
    if not v_item.is_published or v_item.deleted_at is not null then
      raise exception 'product_unavailable:%', v_item.name;
    end if;
    if v_item.availability = 'out_of_stock' then
      raise exception 'product_out_of_stock:%', v_item.name;
    end if;

    v_qty := public.config_quantity(v_item.configuration, v_item.quantity);
    perform public.validate_configuration(v_item.product_id, v_item.configuration, v_qty);
    v_pricing := public.line_pricing(v_item.product_id, v_item.configuration, v_qty);
    v_unit := (v_pricing->>'unit')::numeric;
    v_line := (v_pricing->>'total')::numeric;

    insert into order_items (order_id, product_id, product_name, product_snapshot, configuration, quantity, unit_price, line_total, pricing)
    values (
      v_order, v_item.product_id, v_item.name,
      jsonb_build_object(
        'slug', v_item.slug, 'product_type', v_item.product_type, 'base_price', v_item.base_price,
        -- componenti del kit (etichette per il riepilogo taglie) e composizione scelta
        'kit_items', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'label', k.label) order by k.sort_order)
                                 from kit_items k where k.kit_id = v_item.product_id), '[]'::jsonb),
        'kit_modes', public.config_kit_modes(v_item.product_id, v_item.configuration)),
      v_item.configuration, v_qty, v_unit, v_line, v_pricing
    ) returning id into v_oi;

    perform public.materialize_order_item(v_oi, v_item.product_id, v_item.configuration, v_uid, true);
    v_subtotal := v_subtotal + v_line;
  end loop;

  -- Spedizione: configurabile da backoffice (settings.shipping)
  select value into v_ship_cfg from settings where key = 'shipping';
  if v_ship_cfg->>'mode' = 'flat' then
    v_shipping := coalesce((v_ship_cfg->>'amount')::numeric, 0);
    if (v_ship_cfg->>'free_over') is not null and v_subtotal >= (v_ship_cfg->>'free_over')::numeric then
      v_shipping := 0;
    end if;
  else
    v_shipping := null; -- da quotare e comunicare al cliente
  end if;

  -- IVA e totale: trigger orders_totals
  update orders set subtotal = v_subtotal, shipping_cost = v_shipping where id = v_order;

  insert into order_status_history (order_id, status_id, note, changed_by)
  values (v_order, v_status, 'Ordine ricevuto', v_uid);

  delete from cart_items where cart_id = v_cart;

  insert into notifications (user_id, type, title, message, link)
  values (
    v_uid, 'order_update', 'Ordine ' || v_ref || ' ricevuto',
    case when p_payment_method = 'bank_transfer'
      then 'Abbiamo ricevuto il tuo ordine. Ti invieremo la bozza grafica da approvare: dopo la conferma trovi nel dettaglio ordine le coordinate per il bonifico.'
      else 'Abbiamo ricevuto il tuo ordine. Ti invieremo la bozza grafica da approvare e ti aggiorneremo a ogni cambio di stato.' end,
    '/account/ordini/' || v_order
  );

  perform public.notify_admins('order_update', 'Nuovo ordine ' || v_ref,
    v_name || ' ha effettuato un nuovo ordine.', '/admin/ordini/' || v_order);

  insert into admin_reminders (order_id, user_id, title, note, due_at)
  values (v_order, v_uid, 'Conferma il nuovo ordine ' || v_ref, 'Verifica la configurazione e conferma al cliente.', now() + interval '1 day');

  return query select v_order, v_ref;
end $$;
revoke all on function public.place_order(payment_method, jsonb, jsonb, jsonb, text) from public, anon;
grant execute on function public.place_order(payment_method, jsonb, jsonb, jsonb, text) to authenticated;

-- Duplica prodotto: copia anche regole di prezzo, condizioni e kit_modes delle opzioni
create or replace function public.admin_duplicate_product(p_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_new     uuid;
  v_slug    text;
  v_new_opt uuid;
  v_new_kit uuid;
  v_kit_map jsonb := '{}'::jsonb;
  r         record;
begin
  perform public.assert_admin();
  select slug || '-copia' into v_slug from products where id = p_id;
  if v_slug is null then raise exception 'product_not_found'; end if;
  while exists (select 1 from products where slug = v_slug) loop
    v_slug := v_slug || '-' || substr(md5(random()::text), 1, 4);
  end loop;

  insert into products (category_id, name, slug, short_description, description, product_type, base_price,
    availability, is_configurable, customization_mode, model_shape, sizes, min_quantity, attributes, is_published, sort_order,
    seo_title, seo_description, supply_mode, all_over_enabled, all_over_price, band_enabled, band_height_cm, band_price,
    size_surcharges, small_order_qty, small_order_surcharge, promo_free_every, supply_terms)
  select category_id, left(name || ' (copia)', 160), v_slug, short_description, description, product_type, base_price,
    availability, is_configurable, customization_mode, model_shape, sizes, min_quantity, attributes, false, sort_order,
    seo_title, seo_description, supply_mode, all_over_enabled, all_over_price, band_enabled, band_height_cm, band_price,
    size_surcharges, small_order_qty, small_order_surcharge, promo_free_every, supply_terms
  from products where id = p_id
  returning id into v_new;

  insert into product_categories (product_id, category_id)
  select v_new, category_id from product_categories where product_id = p_id
  on conflict do nothing;

  insert into product_garment_types (product_id, garment_type_id, price_delta, sort_order)
  select v_new, garment_type_id, price_delta, sort_order from product_garment_types where product_id = p_id;

  insert into product_variants (product_id, name, color_hex, secondary_hex, sku, price_delta, sort_order, is_active, availability)
  select v_new, name, color_hex, secondary_hex, null, price_delta, sort_order, is_active, availability
  from product_variants where product_id = p_id;

  for r in select * from kit_items where kit_id = p_id loop
    insert into kit_items (kit_id, component_product_id, label, model_shape, quantity, sizes, sort_order, all_over_enabled,
      band_enabled, band_height_cm, band_price)
    values (v_new, r.component_product_id, r.label, r.model_shape, r.quantity, r.sizes, r.sort_order, r.all_over_enabled,
      r.band_enabled, r.band_height_cm, r.band_price)
    returning id into v_new_kit;
    v_kit_map := v_kit_map || jsonb_build_object(r.id::text, v_new_kit);
  end loop;

  -- opzioni dopo i componenti del kit: i kit_modes puntano ai nuovi componenti
  for r in select * from product_options where product_id = p_id loop
    insert into product_options (product_id, name, help_text, is_required, is_multiple, sort_order)
    values (v_new, r.name, r.help_text, r.is_required, r.is_multiple, r.sort_order)
    returning id into v_new_opt;
    insert into product_option_values (option_id, label, price_delta, color_hex, sort_order, is_active, kit_modes)
    select v_new_opt, label, price_delta, color_hex, sort_order, is_active,
      (select coalesce(jsonb_object_agg(v_kit_map->>m.key, m.value), '{}'::jsonb) from jsonb_each(kit_modes) m where v_kit_map ? m.key)
    from product_option_values where option_id = r.id;
  end loop;

  insert into customization_areas (product_id, kit_item_id, name, side, area_type, x, y, width, height,
    print_width_cm, print_height_cm, price_delta, max_chars, is_required, allow_library, allow_upload, sort_order, is_active)
  select v_new, (v_kit_map->>(kit_item_id::text))::uuid, name, side, area_type, x, y, width, height,
    print_width_cm, print_height_cm, price_delta, max_chars, is_required, allow_library, allow_upload, sort_order, is_active
  from customization_areas where product_id = p_id;

  insert into print_zones (product_id, kit_item_id, zone, slot, label, x_cm, y_cm, width_cm, height_cm, max_items, allow_graphic, allow_text, techniques, sort_order)
  select v_new, (v_kit_map->>(kit_item_id::text))::uuid, zone, slot, label, x_cm, y_cm, width_cm, height_cm, max_items, allow_graphic, allow_text, techniques, sort_order
  from print_zones where product_id = p_id;

  insert into price_tiers (product_id, min_quantity, discount_percent)
  select v_new, min_quantity, discount_percent from price_tiers where product_id = p_id;

  return v_new;
end $$;

-- 4. Bozza grafica da approvare -----------------------------------------------------------------------
insert into public.order_statuses (code, label, description, progress, sort_order)
values ('artwork_approval', 'Bozza grafica da approvare',
        'Abbiamo preparato la bozza grafica: controllala e approvala per confermare l''ordine.', 10, 15)
on conflict (code) do nothing;

create table public.order_proofs (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid not null references public.orders(id) on delete cascade,
  file_path      text check (file_path is null or (char_length(file_path) <= 400 and file_path not like '%..%')),
  file_name      text check (char_length(file_name) <= 200),
  mime           text check (char_length(mime) <= 100),
  admin_note     text check (char_length(admin_note) <= 2000),
  status         text not null default 'pending' check (status in ('pending', 'approved', 'changes_requested')),
  customer_note  text check (char_length(customer_note) <= 2000),
  decided_via    text check (decided_via in ('site', 'admin')),
  decided_by     uuid references public.profiles(id) on delete set null,
  decided_at     timestamptz,
  created_by     uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now()
);
create index order_proofs_order_idx on public.order_proofs(order_id, created_at);
alter table public.order_proofs enable row level security;
create policy "admin_all_order_proofs" on public.order_proofs
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "order_proofs_select_own" on public.order_proofs
  for select to authenticated using (exists (select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid()));
revoke all on public.order_proofs from anon;
grant select, insert, update, delete on public.order_proofs to authenticated;
create trigger order_proofs_audit after insert or update or delete on public.order_proofs
  for each row execute function public.audit_trigger();

-- File delle bozze: {user_id}/{order_id}/file — lettura per il cliente dell'ordine, scrittura solo admin
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('order-proofs', 'order-proofs', false, 26214400, array['image/png', 'image/jpeg', 'image/webp', 'application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
create policy "order_proofs_admin_all" on storage.objects
  for all to authenticated
  using (bucket_id = 'order-proofs' and public.is_admin())
  with check (bucket_id = 'order-proofs' and public.is_admin());
create policy "order_proofs_read_own" on storage.objects
  for select to authenticated using (bucket_id = 'order-proofs' and (storage.foldername(name))[1] = auth.uid()::text);

-- Cambio di stato interno (per codice), con storico e notifica facoltativa al cliente
create or replace function public.set_order_status_code(p_order uuid, p_code text, p_note text, p_notify boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_o orders%rowtype;
  v_s order_statuses%rowtype;
begin
  select * into v_o from orders where id = p_order;
  select * into v_s from order_statuses where code = p_code and is_active;
  if v_o.id is null or v_s.id is null then return; end if; -- stato disattivato dall'admin: nessun cambio
  update orders set status_id = v_s.id where id = p_order;
  insert into order_status_history (order_id, status_id, note, changed_by)
  values (p_order, v_s.id, nullif(left(coalesce(p_note, ''), 2000), ''), auth.uid());
  if p_notify and v_o.user_id is not null then
    insert into notifications (user_id, type, title, message, link, created_by)
    values (v_o.user_id, 'status_change', 'Ordine ' || v_o.reference || ': ' || v_s.label,
            coalesce(nullif(trim(p_note), ''), v_s.description, 'Lo stato del tuo ordine è stato aggiornato.'),
            '/account/ordini/' || p_order, auth.uid());
  end if;
end $$;
revoke all on function public.set_order_status_code(uuid, text, text, boolean) from public, anon, authenticated;

-- Admin: nuova bozza caricata nel bucket order-proofs → ordine "Bozza grafica da approvare", cliente avvisato
create or replace function public.admin_add_proof(p_order uuid, p_path text, p_name text, p_mime text, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_o  orders%rowtype;
  v_id uuid;
begin
  perform public.assert_admin();
  select * into v_o from orders where id = p_order;
  if not found then raise exception 'order_not_found'; end if;
  if coalesce(p_path, '') = '' or p_path like '%..%'
     or p_path not like coalesce(v_o.user_id::text, 'manual') || '/' || p_order::text || '/%' then
    raise exception 'invalid_asset_path';
  end if;
  -- le bozze precedenti ancora in attesa sono superate da questa
  update order_proofs set status = 'changes_requested', decided_via = 'admin', decided_by = auth.uid(), decided_at = now(),
         customer_note = coalesce(customer_note, 'Sostituita da una nuova bozza')
  where order_id = p_order and status = 'pending';
  insert into order_proofs (order_id, file_path, file_name, mime, admin_note, created_by)
  values (p_order, p_path, left(p_name, 200), left(p_mime, 100), nullif(left(coalesce(p_note, ''), 2000), ''), auth.uid())
  returning id into v_id;
  perform public.set_order_status_code(p_order, 'artwork_approval',
    coalesce(nullif(trim(p_note), ''), 'La bozza grafica è pronta: controllala nel dettaglio dell''ordine e approvala per confermare l''ordine.'), true);
  return v_id;
end $$;

-- Admin: decisione ricevuta fuori dal sito (WhatsApp, email, telefono). Con l'approvazione l'ordine è confermato.
create or replace function public.admin_record_proof_decision(p_order uuid, p_approved boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_proof uuid;
begin
  perform public.assert_admin();
  if not exists (select 1 from orders where id = p_order) then raise exception 'order_not_found'; end if;
  select id into v_proof from order_proofs where order_id = p_order and status = 'pending' order by created_at desc limit 1;
  if v_proof is null then
    insert into order_proofs (order_id, admin_note, status, decided_via, decided_by, decided_at, customer_note, created_by)
    values (p_order, 'Bozza inviata fuori dal sito', case when p_approved then 'approved' else 'changes_requested' end,
            'admin', auth.uid(), now(), nullif(left(coalesce(p_note, ''), 2000), ''), auth.uid());
  else
    update order_proofs
    set status = case when p_approved then 'approved' else 'changes_requested' end,
        decided_via = 'admin', decided_by = auth.uid(), decided_at = now(),
        customer_note = nullif(left(coalesce(p_note, ''), 2000), '')
    where id = v_proof;
  end if;
  if p_approved then
    perform public.set_order_status_code(p_order, 'confirmed', 'Bozza grafica approvata: ordine confermato.', true);
  end if;
end $$;

-- Cliente: approva la bozza (l'ordine è confermato) o chiede modifiche (gli admin sono avvisati)
create or replace function public.respond_to_proof(p_proof uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_pr order_proofs%rowtype;
  v_o  orders%rowtype;
  v_s  order_statuses%rowtype;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into v_pr from order_proofs where id = p_proof;
  select * into v_o from orders where id = v_pr.order_id;
  if v_pr.id is null or v_o.user_id is distinct from auth.uid() then raise exception 'not_found'; end if;
  select * into v_s from order_statuses where id = v_o.status_id;
  if v_pr.status <> 'pending' or v_s.is_final or v_s.is_cancelled then raise exception 'proof_not_pending'; end if;
  if not p_approve and coalesce(trim(p_note), '') = '' then raise exception 'proof_note_required'; end if;

  update order_proofs
  set status = case when p_approve then 'approved' else 'changes_requested' end,
      customer_note = nullif(left(coalesce(trim(p_note), ''), 2000), ''),
      decided_via = 'site', decided_by = auth.uid(), decided_at = now()
  where id = p_proof;

  if p_approve then
    perform public.set_order_status_code(v_o.id, 'confirmed', 'Bozza grafica approvata: ordine confermato.', true);
    perform public.notify_admins('order_update', 'Bozza approvata — ' || v_o.reference,
      v_o.customer_name || ' ha approvato la bozza grafica: l''ordine è confermato.', '/admin/ordini/' || v_o.id);
  else
    insert into order_status_history (order_id, status_id, note, changed_by)
    values (v_o.id, v_o.status_id, 'Modifiche richieste alla bozza: ' || left(trim(p_note), 1900), auth.uid());
    perform public.notify_admins('order_update', 'Modifiche alla bozza — ' || v_o.reference,
      v_o.customer_name || ' chiede modifiche: ' || left(trim(p_note), 1000), '/admin/ordini/' || v_o.id);
  end if;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'admin_add_proof(uuid, text, text, text, text)',
    'admin_record_proof_decision(uuid, boolean, text)',
    'respond_to_proof(uuid, boolean, text)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
