-- Catalogo definitivo: un articolo in più categorie (sport), disponibilità per colore e sagome per
-- zaini, calze, leggings e gonne.
--
-- products.category_id resta la categoria principale (breadcrumb, scheda); product_categories
-- elenca tutte le categorie dell'articolo, principale compresa (la tiene allineata un trigger).
-- Migration additiva: nessuna colonna esistente cambia significato.

alter type public.model_shape add value if not exists 'backpack';
alter type public.model_shape add value if not exists 'socks';
alter type public.model_shape add value if not exists 'leggings';
alter type public.model_shape add value if not exists 'skirt';

-- Categorie multiple --------------------------------------------------------------------------
create table public.product_categories (
  product_id   uuid not null references public.products(id) on delete cascade,
  category_id  uuid not null references public.categories(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (product_id, category_id)
);
create index product_categories_category_idx on public.product_categories(category_id);

insert into public.product_categories (product_id, category_id)
select id, category_id from public.products where category_id is not null
on conflict do nothing;

-- La categoria principale fa sempre parte delle categorie dell'articolo
create or replace function public.sync_primary_category()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.category_id is not null then
    insert into product_categories (product_id, category_id) values (new.id, new.category_id)
    on conflict do nothing;
  end if;
  return new;
end $$;
create trigger products_primary_category after insert or update of category_id on public.products
  for each row execute function public.sync_primary_category();

alter table public.product_categories enable row level security;
create policy "admin_all_product_categories" on public.product_categories
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "product_categories_public" on public.product_categories
  for select to anon, authenticated using (public.product_is_visible(product_id));
grant select on public.product_categories to anon, authenticated;
grant insert, update, delete on public.product_categories to authenticated;

create trigger product_categories_audit after insert or update or delete on public.product_categories
  for each row execute function public.audit_trigger();

-- Disponibilità per colore (null = come il prodotto) -----------------------------------------
alter table public.product_variants
  add column availability public.availability;

-- Duplicazione prodotto: copia anche categorie e disponibilità dei colori -------------------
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
    availability, is_configurable, model_shape, sizes, min_quantity, attributes, is_published, sort_order,
    seo_title, seo_description, supply_mode, all_over_enabled, all_over_price, band_enabled, band_height_cm, band_price)
  select category_id, left(name || ' (copia)', 160), v_slug, short_description, description, product_type, base_price,
    availability, is_configurable, model_shape, sizes, min_quantity, attributes, false, sort_order,
    seo_title, seo_description, supply_mode, all_over_enabled, all_over_price, band_enabled, band_height_cm, band_price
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

  for r in select * from product_options where product_id = p_id loop
    insert into product_options (product_id, name, help_text, is_required, is_multiple, sort_order)
    values (v_new, r.name, r.help_text, r.is_required, r.is_multiple, r.sort_order)
    returning id into v_new_opt;
    insert into product_option_values (option_id, label, price_delta, color_hex, sort_order, is_active)
    select v_new_opt, label, price_delta, color_hex, sort_order, is_active
    from product_option_values where option_id = r.id;
  end loop;

  for r in select * from kit_items where kit_id = p_id loop
    insert into kit_items (kit_id, component_product_id, label, model_shape, quantity, sizes, sort_order, all_over_enabled,
      band_enabled, band_height_cm, band_price)
    values (v_new, r.component_product_id, r.label, r.model_shape, r.quantity, r.sizes, r.sort_order, r.all_over_enabled,
      r.band_enabled, r.band_height_cm, r.band_price)
    returning id into v_new_kit;
    v_kit_map := v_kit_map || jsonb_build_object(r.id::text, v_new_kit);
  end loop;

  insert into customization_areas (product_id, kit_item_id, name, side, area_type, x, y, width, height,
    print_width_cm, print_height_cm, price_delta, max_chars, is_required, allow_library, allow_upload, sort_order, is_active)
  select v_new, (v_kit_map->>(kit_item_id::text))::uuid, name, side, area_type, x, y, width, height,
    print_width_cm, print_height_cm, price_delta, max_chars, is_required, allow_library, allow_upload, sort_order, is_active
  from customization_areas where product_id = p_id;

  insert into print_zones (product_id, kit_item_id, zone, x_cm, y_cm, width_cm, height_cm, max_items, allow_graphic, allow_text, techniques, sort_order)
  select v_new, (v_kit_map->>(kit_item_id::text))::uuid, zone, x_cm, y_cm, width_cm, height_cm, max_items, allow_graphic, allow_text, techniques, sort_order
  from print_zones where product_id = p_id;

  insert into price_tiers (product_id, min_quantity, discount_percent)
  select v_new, min_quantity, discount_percent from price_tiers where product_id = p_id;

  return v_new;
end $$;
