-- Nomi e numeri dei kit: misure e carattere scelti dal cliente, logo dentro i numeri.
--
-- - Misure: per ogni area nome o numero il cliente sceglie altezza e larghezza in cm
--   (configuration.areas[id].widthCm / heightCm), da 1 cm a quelle di stampa dell'area. Le lettere o le
--   cifre sono alte quanto l'altezza scelta; la larghezza è la massima (i testi più lunghi vengono stretti).
-- - Carattere dei nomi e dei numeri: textStyle.font e textStyle.numberFont tra block (Sport),
--   condensed (Stretto), wide (Largo), classic (Classico); gli stessi per i testi delle aree di stampa.
-- - Logo nei numeri (configuration.numberLogo, gratuito): lo stesso logo in basso dentro ogni cifra di
--   tutti i numeri del capo o del kit (maglia e pantaloncino). Ammesso solo con almeno un numero attivo
--   e solo sugli articoli personalizzabili online; il file va con l'ordine (riga "Logo nei numeri").
--
-- Ricrea validate_configuration e materialize_order_item (migration 16) con questi controlli; le
-- configurazioni salvate senza questi campi restano valide. Nessun cambio di prezzo.

create or replace function public.validate_configuration(p_product uuid, p_config jsonb, p_quantity integer)
returns void language plpgsql stable security definer set search_path = public as $$
declare
  v_p products%rowtype;
  v_gt uuid := nullif(p_config->>'garmentTypeId', '')::uuid;
  v_n integer := 0;
  v_kits uuid[];
  v_els jsonb := case when jsonb_typeof(p_config->'elements') = 'array' then p_config->'elements' else '[]'::jsonb end;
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

create or replace function public.materialize_order_item(
  p_item uuid, p_product uuid, p_config jsonb, p_owner uuid, p_check_paths boolean
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_prefix text := coalesce(p_owner::text, '') || '/';
  v_els jsonb := case when jsonb_typeof(p_config->'elements') = 'array' then p_config->'elements' else '[]'::jsonb end;
begin
  if p_check_paths then
    -- Gli asset devono essere nella cartella del cliente o nella libreria pubblica
    if exists (
      select 1 from (
        select e.value->'asset' as a from jsonb_each(coalesce(p_config->'areas', '{}'::jsonb)) e
        union all
        select e->'asset' from jsonb_array_elements(v_els) e
        union all
        select e->'asset' from jsonb_array_elements(case when jsonb_typeof(p_config->'allOver') = 'array' then p_config->'allOver' else '[]'::jsonb end) e
        union all
        select o.value from jsonb_array_elements(case when jsonb_typeof(p_config->'allOver') = 'array' then p_config->'allOver' else '[]'::jsonb end) e,
          jsonb_each(case when jsonb_typeof(e->'overrides') = 'object' then e->'overrides' else '{}'::jsonb end) o
        union all
        select b->'asset' from jsonb_array_elements(case when jsonb_typeof(p_config->'bands') = 'array' then p_config->'bands' else '[]'::jsonb end) b
        union all
        select p_config->'numberLogo'
      ) x
      where jsonb_typeof(x.a) = 'object'
        and (
          x.a->>'path' like '%..%'
          or not (
            (x.a->>'bucket' = 'customer-uploads' and x.a->>'path' like v_prefix || '%')
            or (x.a->>'bucket' = 'public-media' and x.a->>'path' like 'assets/%')
          )
        )
    ) then
      raise exception 'invalid_asset_path';
    end if;
    if jsonb_typeof(p_config->'preview') = 'object' and exists (
      select 1 from jsonb_each_text(p_config->'preview') e
      where e.value is not null and (e.value like '%..%' or e.value not like v_prefix || '%')
    ) then
      raise exception 'invalid_preview_path';
    end if;
  end if;

  if p_product is not null then
    insert into order_item_customizations
      (order_item_id, area_id, area_name, area_type, side, asset_path, asset_bucket, asset_meta)
    select p_item, a.id, a.name, a.area_type, a.side,
           e.value->'asset'->>'path',
           e.value->'asset'->>'bucket',
           (coalesce(e.value->'asset', '{}'::jsonb) - 'path' - 'bucket')
           -- nomi e numeri: misure di stampa (scelte dal cliente o quelle dell'area), carattere, logo nel numero
           || case when a.area_type in ('text', 'number') then jsonb_strip_nulls(jsonb_build_object(
                'widthCm', coalesce(e.value->'widthCm', to_jsonb(a.print_width_cm)),
                'heightCm', coalesce(e.value->'heightCm', to_jsonb(a.print_height_cm)),
                'font', case when a.area_type = 'number'
                          then coalesce(p_config->'textStyle'->>'numberFont', p_config->'textStyle'->>'font')
                          else p_config->'textStyle'->>'font' end,
                'numberLogo', case when a.area_type = 'number' and jsonb_typeof(p_config->'numberLogo') = 'object' then true end))
              else '{}'::jsonb end
    from jsonb_each(coalesce(p_config->'areas', '{}'::jsonb)) e
    join customization_areas a on a.id = e.key::uuid and a.product_id = p_product
    where coalesce((e.value->>'enabled')::boolean, false)
    order by a.sort_order;
  end if;

  -- Loghi, sponsor, grafiche e testi posizionati dal cliente: misure in cm e tecnica
  insert into order_item_customizations
    (order_item_id, area_name, area_type, side, asset_path, asset_bucket, asset_meta)
  select p_item,
         case x.e->>'kind' when 'sponsor' then 'Sponsor ' when 'text' then 'Testo ' when 'graphic' then 'Grafica ' else 'Logo ' end
           || row_number() over (partition by x.e->>'kind' order by x.ord),
         (case x.e->>'kind' when 'sponsor' then 'sponsor' when 'text' then 'text' else 'logo' end)::area_type,
         case when x.e->>'zone' in ('front', 'back') then (x.e->>'zone')::area_side end,
         x.e->'asset'->>'path',
         x.e->'asset'->>'bucket',
         (coalesce(x.e->'asset', '{}'::jsonb) - 'path' - 'bucket') || jsonb_strip_nulls(jsonb_build_object(
           'free', true,
           'zone', x.e->>'zone',
           'slot', nullif(x.e->>'slot', ''),
           'zoneLabel', (select z.label from print_zones z
                         where z.product_id = p_product and z.zone = x.e->>'zone' and z.slot = coalesce(x.e->>'slot', '')
                           and z.kit_item_id is not distinct from nullif(x.e->>'kitItemId', '')::uuid),
           'shape', (select coalesce(k.model_shape, p.model_shape)::text from products p
                     left join kit_items k on k.kit_id = p.id and k.id::text = x.e->>'kitItemId'
                     where p.id = p_product),
           'kitItemId', x.e->>'kitItemId',
           'xCm', x.e->'xCm', 'yCm', x.e->'yCm', 'widthCm', x.e->'widthCm', 'heightCm', x.e->'heightCm',
           'rotation', coalesce(x.e->'rotation', '0'::jsonb),
           'technique', x.e->>'technique',
           'text', x.e->>'text', 'font', x.e->>'font', 'color', x.e->>'color',
           'price', case when p_product is not null then public.print_element_price(p_product, x.e) end
         ))
  from jsonb_array_elements(v_els) with ordinality as x(e, ord)
  order by x.ord;

  -- Grafica all-over: una riga per capo/componente, una per ogni sostituzione e per ogni colore
  if jsonb_typeof(p_config->'allOver') = 'array' then
    insert into order_item_customizations
      (order_item_id, area_name, area_type, side, asset_path, asset_bucket, asset_meta)
    select p_item, left(x.name, 80), 'all_over'::area_type, x.side, x.a->>'path', x.a->>'bucket',
           (coalesce(x.a, '{}'::jsonb) - 'path' - 'bucket') || jsonb_strip_nulls(jsonb_build_object('allOver', true, 'zone', x.zone, 'kitItemId', x.kit, 'color', x.color))
    from (
      select e.ord, 0 as sub, 'Grafica all-over'
               || coalesce(' · ' || (select k.label from kit_items k where k.id::text = e.v->>'kitItemId'), '') as name,
             null::area_side as side, e.v->'asset' as a, null::text as zone, e.v->>'kitItemId' as kit, null::text as color
      from jsonb_array_elements(p_config->'allOver') with ordinality as e(v, ord)
      union all
      select e.ord, 1, 'Grafica all-over'
               || coalesce(' · ' || (select k.label from kit_items k where k.id::text = e.v->>'kitItemId'), '')
               || ' · ' || public.section_label(o.key),
             case when o.key in ('front', 'back') then o.key::area_side end, o.value, o.key, e.v->>'kitItemId', null
      from jsonb_array_elements(p_config->'allOver') with ordinality as e(v, ord),
           jsonb_each(case when jsonb_typeof(e.v->'overrides') = 'object' then e.v->'overrides' else '{}'::jsonb end) o
      union all
      select e.ord, 2, 'Colore'
               || coalesce(' · ' || (select k.label from kit_items k where k.id::text = e.v->>'kitItemId'), '')
               || ' · ' || public.section_label(c.key),
             case when c.key in ('front', 'back') then c.key::area_side end, null, c.key, e.v->>'kitItemId', c.value
      from jsonb_array_elements(p_config->'allOver') with ordinality as e(v, ord),
           jsonb_each_text(case when jsonb_typeof(e.v->'colors') = 'object' then e.v->'colors' else '{}'::jsonb end) c
    ) x
    order by x.ord, x.sub, x.zone;
  end if;

  -- Fasce
  if jsonb_typeof(p_config->'bands') = 'array' then
    insert into order_item_customizations
      (order_item_id, area_name, area_type, side, asset_path, asset_bucket, asset_meta)
    select p_item,
           left('Fascia' || coalesce(' · ' || (select k.label from kit_items k where k.id::text = b.v->>'kitItemId'), ''), 80),
           'all_over'::area_type, null, b.v->'asset'->>'path', b.v->'asset'->>'bucket',
           (coalesce(b.v->'asset', '{}'::jsonb) - 'path' - 'bucket') || jsonb_strip_nulls(jsonb_build_object(
             'band', true, 'mode', b.v->>'mode', 'color', b.v->>'color', 'kitItemId', b.v->>'kitItemId'))
    from jsonb_array_elements(p_config->'bands') with ordinality as b(v, ord)
    order by b.ord;
  end if;

  -- Logo nei numeri: il file con l'ordine
  if jsonb_typeof(p_config->'numberLogo') = 'object' then
    insert into order_item_customizations
      (order_item_id, area_name, area_type, side, asset_path, asset_bucket, asset_meta)
    values (p_item, 'Logo nei numeri', 'logo', null, p_config->'numberLogo'->>'path', p_config->'numberLogo'->>'bucket',
            ((p_config->'numberLogo') - 'path' - 'bucket') || jsonb_build_object('numberLogo', true));
  end if;

  -- Aree libere (ordini custom creati dall'admin senza prodotto a catalogo)
  if jsonb_typeof(p_config->'customAreas') = 'array' then
    insert into order_item_customizations
      (order_item_id, area_name, area_type, side, asset_path, asset_bucket, asset_meta)
    select p_item,
           left(coalesce(e->>'name', 'Personalizzazione'), 80),
           coalesce(nullif(e->>'type', ''), 'logo')::area_type,
           coalesce(nullif(e->>'side', ''), 'front')::area_side,
           e->'asset'->>'path',
           e->'asset'->>'bucket',
           jsonb_strip_nulls(jsonb_build_object('note', e->>'note', 'technique', e->>'technique',
             'widthCm', e->'widthCm', 'heightCm', e->'heightCm', 'xCm', e->'xCm', 'yCm', e->'yCm', 'rotation', e->'rotation'))
    from jsonb_array_elements(p_config->'customAreas') e;
  end if;

  if jsonb_typeof(p_config->'roster') = 'array' then
    insert into order_item_roster (order_item_id, position, player_name, player_number, size, sizes, quantity)
    select p_item, (r.ord - 1)::int,
           nullif(left(coalesce(r.e->>'name', ''), 40), ''),
           nullif(left(coalesce(r.e->>'number', ''), 4), ''),
           nullif(left(coalesce(r.e->>'size', ''), 16), ''),
           case when jsonb_typeof(r.e->'sizes') = 'object' then r.e->'sizes' else '{}'::jsonb end,
           greatest(coalesce((r.e->>'quantity')::int, 1), 1)
    from jsonb_array_elements(p_config->'roster') with ordinality as r(e, ord);
  end if;
end $$;
revoke all on function public.materialize_order_item(uuid, uuid, jsonb, uuid, boolean) from public, anon, authenticated;
