-- Keep all existing catalogue rows. New source identities are populated lazily
-- on a verified match or new import; historical duplicate rows are never merged.
begin;
alter table public.business_products
 add column source_identity text,
 add column source_snapshot jsonb,
 add column source_direct boolean not null default false,
 add column source_observation jsonb,
 add constraint business_products_source_observation_shape check(source_observation is null or jsonb_typeof(source_observation)='object'),
 add constraint business_products_source_snapshot_shape check(source_snapshot is null or jsonb_typeof(source_snapshot)='object');
create unique index business_products_source_identity_unique
 on public.business_products(business_id,source_identity) where source_identity is not null;
-- A URL can legitimately contain multiple SKU/name variants. Replace the old
-- URL-only uniqueness rule with the variant-aware identity and transactional guard.
drop index if exists public.business_products_sync_source_unique;
alter table public.website_sync_connections add column sync_run_id uuid,add column sync_lease_until timestamptz,add column sync_cycle_id uuid;

create function supportflow_private.catalogue_name(value text) returns text
language sql immutable set search_path='' as $$
 select lower(regexp_replace(btrim(coalesce(value,'')),'[[:space:]]+',' ','g'));
$$;
create function supportflow_private.catalogue_sku(value text) returns text
language sql immutable set search_path='' as $$select nullif(lower(btrim(coalesce(value,''))),'');$$;
create function supportflow_private.catalogue_url(value text) returns text
language plpgsql immutable set search_path='' as $$
declare part text[]; host text; path text; query text; fragment text; result text;
begin
 if value is null or char_length(btrim(value))>2048 then return null;end if;
 part:=regexp_match(btrim(value),'^https://([^/?#]+)([^?#]*)(\?[^#]*)?(#.*)?$','i');
 if part is null then return null;end if;
 host:=lower(part[1]);path:=coalesce(nullif(regexp_replace(coalesce(part[2],''),'/+$',''),''),'/');fragment:=coalesce(part[4],'');
 if host !~ '^[a-z0-9.-]+\.[a-z0-9.-]+$' or host ~ '^([0-9]+\.){3}[0-9]+$' or host ~ '\.(local|internal|)$' or value ~ '[[:cntrl:] ]' then return null;end if;
 select string_agg(parameter,'&' order by position) into query
 from unnest(string_to_array(substr(coalesce(part[3],''),2),'&')) with ordinality as q(parameter,position)
 where parameter<>'' and lower(split_part(parameter,'=',1)) !~ '^(utm_[a-z0-9_]+|fbclid|gclid|msclkid)$';
 result:='https://'||host||path||case when coalesce(query,'')<>'' then '?'||query else '' end||fragment;
 if char_length(result)>2048 then return null;end if;
 return result;
end $$;
create function supportflow_private.catalogue_origin(value text) returns text
language sql immutable set search_path='' as $$
 select substring(supportflow_private.catalogue_url(value) from '^https://[^/?#]+');
$$;
create function supportflow_private.catalogue_identity(source_url text,name text,sku text,currency text) returns text
language sql immutable set search_path='' as $$
 select case when supportflow_private.catalogue_url(source_url) is null then null else
 encode(sha256(convert_to(jsonb_build_array(supportflow_private.catalogue_url(source_url),upper(btrim(currency)),
  case when supportflow_private.catalogue_sku(sku) is not null then 'sku:'||supportflow_private.catalogue_sku(sku) else 'name:'||supportflow_private.catalogue_name(name) end)::text,'UTF8')),'hex') end;
$$;
-- Helpers only normalize supplied strings; they read no tenant data.
revoke all on function supportflow_private.catalogue_name(text),supportflow_private.catalogue_sku(text),
 supportflow_private.catalogue_url(text),supportflow_private.catalogue_origin(text),
 supportflow_private.catalogue_identity(text,text,text,text) from public,anon;
grant execute on function supportflow_private.catalogue_name(text),supportflow_private.catalogue_sku(text),
 supportflow_private.catalogue_url(text),supportflow_private.catalogue_origin(text),
 supportflow_private.catalogue_identity(text,text,text,text) to authenticated,service_role;

create function supportflow_private.guard_catalogue_identity() returns trigger
language plpgsql security invoker set search_path='' as $$
declare identity_changed boolean:=true;
begin
 if tg_op='UPDATE' then
  if new.business_id<>old.business_id then raise exception 'A product cannot change workspace';end if;
  if current_user='authenticated' and (new.source_url,new.source_connection_id,new.source_identity,new.source_snapshot,new.source_direct,new.source_hash,new.source_observation)
    is distinct from (old.source_url,old.source_connection_id,old.source_identity,old.source_snapshot,old.source_direct,old.source_hash,old.source_observation)
  then raise exception 'Website source metadata is managed by the import and sync tools' using errcode='42501';end if;
  identity_changed:=(supportflow_private.catalogue_name(new.name),supportflow_private.catalogue_sku(new.sku),new.currency,new.source_url,new.source_identity,new.source_connection_id)
   is distinct from (supportflow_private.catalogue_name(old.name),supportflow_private.catalogue_sku(old.sku),old.currency,old.source_url,old.source_identity,old.source_connection_id);
  if not identity_changed then return new;end if;
 elsif current_user='authenticated' and (new.source_url is not null or new.source_connection_id is not null or new.source_identity is not null or new.source_snapshot is not null or new.source_direct or new.source_hash is not null or new.source_observation is not null)
 then raise exception 'Use the website import tool to create source-linked products' using errcode='42501';end if;

 perform pg_advisory_xact_lock(hashtextextended('catalogue:'||new.business_id::text,0));
 -- Explicit distinct SKUs distinguish variants. Existing case-insensitive SKU
 -- uniqueness is retained; this also blocks whitespace variants.
 if supportflow_private.catalogue_sku(new.sku) is not null and exists(select 1 from public.business_products p
   where p.business_id=new.business_id and p.id<>new.id and supportflow_private.catalogue_sku(p.sku)=supportflow_private.catalogue_sku(new.sku))
 then raise exception 'A product with this SKU already exists. Edit the existing product or use a distinct SKU.' using errcode='23505';end if;
 if new.source_url is not null and new.source_identity is null and tg_op='INSERT' then
  new.source_url:=supportflow_private.catalogue_url(new.source_url);
  new.source_identity:=supportflow_private.catalogue_identity(new.source_url,new.name,new.sku,new.currency);
 end if;
 if new.source_identity is not null and exists(select 1 from public.business_products p
  where p.business_id=new.business_id and p.id<>new.id and
   coalesce(p.source_identity,supportflow_private.catalogue_identity(p.source_url,p.name,p.sku,p.currency))=new.source_identity)
 then raise exception 'This website product already exists in your catalogue.' using errcode='23505';end if;
 -- A manual copy with the same normalized name, currency and price and no
 -- distinct SKU is suspicious. Distinct explicit source URLs or SKUs remain distinct.
 -- Routine price/stock/photo updates to historical products are not blocked.
 if exists(select 1 from public.business_products p where p.business_id=new.business_id and p.id<>new.id
  and supportflow_private.catalogue_name(p.name)=supportflow_private.catalogue_name(new.name)
  and p.currency=new.currency and p.price=new.price
  and (supportflow_private.catalogue_sku(p.sku) is null or supportflow_private.catalogue_sku(new.sku) is null)
  and (p.source_url is null or new.source_url is null or supportflow_private.catalogue_url(p.source_url) is not distinct from supportflow_private.catalogue_url(new.source_url)))
 then raise exception 'A matching product already exists. Edit it or give the variant a distinct name or SKU.' using errcode='23505';end if;
 return new;
end $$;
revoke all on function supportflow_private.guard_catalogue_identity() from public,anon,authenticated;
create trigger guard_catalogue_identity before insert or update of business_id,name,sku,currency,source_url,source_connection_id,source_identity,source_snapshot,source_direct,source_hash,source_observation
 on public.business_products for each row execute function supportflow_private.guard_catalogue_identity();

-- All new imports/syncs share one atomic lookup-and-write implementation. Only
-- the membership-checked import or service-only leased sync wrapper can call it.
create function supportflow_private.store_catalogue_product(
 p_business_id uuid,p_request_id uuid,p_product jsonb,p_connection_id uuid,p_run_id uuid,p_direct boolean
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_name text;v_sku text;v_desc text;v_category text;v_currency text;v_source text;v_price numeric;v_stock integer;
 v_price_text text;v_stock_text text;v_key text;v_count integer;v_id uuid;v_existing public.business_products;
 v_connection public.website_sync_connections;v_values jsonb;v_snapshot jsonb;v_desired jsonb;v_field text;v_old jsonb;v_new jsonb;
 v_changed boolean:=false;v_shared boolean:=false;v_hash text;v_observation jsonb;
begin
 if p_connection_id is not null then
  select * into v_connection from public.website_sync_connections where id=p_connection_id and business_id=p_business_id for update;
  if not found or v_connection.status='disconnected' or v_connection.sync_run_id is distinct from p_run_id or p_run_id is null or coalesce(v_connection.sync_lease_until,'-infinity'::timestamptz)<=now()
  then raise exception 'Website sync lease expired or stopped' using errcode='42501';end if;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('catalogue:'||p_business_id::text,0));
 v_name:=btrim(coalesce(p_product->>'name',''));v_sku:=nullif(btrim(coalesce(p_product->>'sku','')),'');
 v_desc:=nullif(btrim(coalesce(p_product->>'description','')),'');v_category:=nullif(btrim(coalesce(p_product->>'category','')),'');
 v_currency:=upper(btrim(coalesce(p_product->>'currency','')));v_source:=supportflow_private.catalogue_url(p_product->>'source_url');
 v_price_text:=btrim(coalesce(p_product->>'price',''));v_stock_text:=btrim(coalesce(p_product->>'stock_quantity',''));
 v_shared:=coalesce(p_product->>'allow_shared_url','false')='true';
 if char_length(v_name) not between 1 and 160 or char_length(coalesce(v_sku,''))>80 or char_length(coalesce(v_desc,''))>5000 or char_length(coalesce(v_category,''))>100
 or v_currency !~ '^[A-Z]{3}$' or v_price_text !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' or v_source is null
 or (v_stock_text<>'' and v_stock_text !~ '^[0-9]{1,10}$')
 then return jsonb_build_object('status','review','message','Check the product URL, name, verified price, currency and stock.');end if;
 v_price:=v_price_text::numeric;
 if v_price>=1e12 or (v_stock_text<>'' and v_stock_text::numeric>2147483647)
 then return jsonb_build_object('status','review','message','Price or stock exceeds the supported range.');end if;
 v_stock:=nullif(v_stock_text,'')::integer;
 if p_connection_id is not null and supportflow_private.catalogue_origin(v_source) is distinct from supportflow_private.catalogue_origin(v_connection.website_url)
 then return jsonb_build_object('status','review','message','Product points outside the connected website.');end if;
 v_key:=supportflow_private.catalogue_identity(v_source,v_name,v_sku,v_currency);
 if p_connection_id is not null then
  v_observation:=jsonb_build_object('cycle',v_connection.sync_cycle_id,'price',v_price,'stock',v_stock,'name',supportflow_private.catalogue_name(v_name),'direct',coalesce(p_direct,false));
 end if;
 if p_request_id is not null then
  select * into v_existing from public.business_products where business_id=p_business_id and id=p_request_id;
  if found then
   if v_existing.source_connection_id is null and v_existing.source_identity=v_key
   then return jsonb_build_object('status','existing','id',v_existing.id,'requestMatch',true);end if;
   return jsonb_build_object('status','review','message','Import request does not match the existing product. Review the catalogue.');
  end if;
 end if;
 select count(*) into v_count from public.business_products p where p.business_id=p_business_id
 and coalesce(p.source_identity,supportflow_private.catalogue_identity(p.source_url,p.name,p.sku,p.currency))=v_key;
 if v_count>1 then return jsonb_build_object('status','review','message','Multiple existing products match this website item. Review them manually.');end if;
 if v_count=1 then
  select * into v_existing from public.business_products p where p.business_id=p_business_id
   and coalesce(p.source_identity,supportflow_private.catalogue_identity(p.source_url,p.name,p.sku,p.currency))=v_key for update;
  if v_existing.currency<>v_currency then return jsonb_build_object('status','review','message','Currency differs from the existing product. No values were changed.');end if;
  if p_connection_id is null or v_existing.source_connection_id is distinct from p_connection_id
  then return jsonb_build_object('status','existing','id',v_existing.id,'message','Matching product already exists and was kept unchanged.');end if;
  if v_existing.source_direct and not p_direct then return jsonb_build_object('status','unchanged','id',v_existing.id);end if;
  -- Across pages/batches in this cycle, never alternate between contradictory
  -- prices or quantities. A detail-page observation may supersede a listing,
  -- but two conflicting observations of equal quality require human review.
  if v_connection.sync_cycle_id is not null and v_existing.source_observation->>'cycle'=v_connection.sync_cycle_id::text then
   if not (p_direct and coalesce(v_existing.source_observation->>'direct','false')='false')
     and ((v_existing.source_observation->>'price')::numeric is distinct from v_price
      or (v_stock is not null and v_existing.source_observation->>'stock' is not null and (v_existing.source_observation->>'stock')::integer<>v_stock)
      or v_existing.source_observation->>'name' is distinct from supportflow_private.catalogue_name(v_name))
   then return jsonb_build_object('status','review','message','Website pages report conflicting facts for this product. No further change was made.');end if;
   if v_stock is null and v_existing.source_observation->>'stock' is not null and not (p_direct and coalesce(v_existing.source_observation->>'direct','false')='false') then
    v_observation:=jsonb_set(v_observation,array['stock'],v_existing.source_observation->'stock',true);
   end if;
  end if;

  -- Only update facts that still match the last verified source value.
  -- A JSON null snapshot is a manual-override marker, not an inferred value.
  v_values:=jsonb_strip_nulls(jsonb_build_object('name',v_name,'sku',v_sku,'description',v_desc,'category',v_category,'price',v_price,'stock_quantity',v_stock));
  v_snapshot:=coalesce(v_existing.source_snapshot,'{}'::jsonb);v_desired:=to_jsonb(v_existing);
  foreach v_field in array array['name','sku','description','category','price','stock_quantity'] loop
   if not v_values ? v_field then continue;end if;
   v_old:=v_desired->v_field;v_new:=v_values->v_field;
   if v_snapshot ? v_field then
    if v_snapshot->v_field='null'::jsonb then continue;end if;
    if v_old is distinct from v_snapshot->v_field then
     v_snapshot:=jsonb_set(v_snapshot,array[v_field],'null'::jsonb,true);continue;
    end if;
   elsif v_old is distinct from 'null'::jsonb then
    -- A previously unknown (or legacy) value filled in by staff remains theirs,
    -- even when the new website value happens to agree with it.
    v_snapshot:=jsonb_set(v_snapshot,array[v_field],'null'::jsonb,true);continue;
   end if;
   if v_old is distinct from v_new then v_changed:=true;end if;
   v_desired:=jsonb_set(v_desired,array[v_field],v_new,true);
   v_snapshot:=jsonb_set(v_snapshot,array[v_field],v_new,true);
  end loop;
  v_hash:=encode(sha256(convert_to(v_values::text,'UTF8')),'hex');
  begin
   update public.business_products set name=v_desired->>'name',sku=v_desired->>'sku',description=v_desired->>'description',category=v_desired->>'category',
    price=(v_desired->>'price')::numeric,stock_quantity=(v_desired->>'stock_quantity')::integer,
    source_url=v_source,source_identity=v_key,source_snapshot=v_snapshot,source_direct=source_direct or p_direct,source_hash=v_hash,source_observation=v_observation,
    updated_at=case when v_changed then now() else updated_at end
   where business_id=p_business_id and id=v_existing.id;
  exception when unique_violation then
   return jsonb_build_object('status','review','message','A catalogue variant conflicts with this update; existing products were kept.');
  end;
  return jsonb_build_object('status',case when v_changed then 'updated' else 'unchanged' end,'id',v_existing.id);
 end if;

 -- Exact SKU is business-wide by the existing constraint. Never reassign it,
 -- change currency, silently adopt a different source, or overwrite manual data.
 if v_sku is not null then
  select count(*) into v_count from public.business_products p where p.business_id=p_business_id and supportflow_private.catalogue_sku(p.sku)=supportflow_private.catalogue_sku(v_sku);
  if v_count>0 then
   if v_count=1 then
    select * into v_existing from public.business_products p where p.business_id=p_business_id and supportflow_private.catalogue_sku(p.sku)=supportflow_private.catalogue_sku(v_sku);
    if v_existing.currency=v_currency and supportflow_private.catalogue_name(v_existing.name)=supportflow_private.catalogue_name(v_name)
    then return jsonb_build_object('status','existing','id',v_existing.id,'message','Matching SKU already exists and was kept unchanged.');end if;
   end if;
   return jsonb_build_object('status','review','message','That SKU or currency matches a different existing product. Review manually.');
  end if;
 end if;
 -- If a source variant's currency changes, review instead of making a duplicate
 -- or reinterpreting the old price in a different currency.
 if exists(select 1 from public.business_products p where p.business_id=p_business_id and supportflow_private.catalogue_url(p.source_url)=v_source
  and p.currency<>v_currency and ((supportflow_private.catalogue_name(p.name)=supportflow_private.catalogue_name(v_name)
    and (v_sku is null or supportflow_private.catalogue_sku(p.sku) is null))
    or (v_sku is not null and supportflow_private.catalogue_sku(p.sku)=supportflow_private.catalogue_sku(v_sku))))
 then return jsonb_build_object('status','review','message','This source has a different existing currency. No duplicate was added.');end if;
 -- Same-name manual candidates without distinct SKU/source evidence need review
 -- if their price differs; equal price simply skips the apparent duplicate.
 -- Across one-time and sync ownership, a listing/detail URL mismatch with no
 -- distinct SKU is also ambiguous: never automatically create another copy.
 select count(*) into v_count from public.business_products p where p.business_id=p_business_id
  and p.currency=v_currency and supportflow_private.catalogue_name(p.name)=supportflow_private.catalogue_name(v_name)
  and (v_sku is null or supportflow_private.catalogue_sku(p.sku) is null)
  and (p.source_url is null or supportflow_private.catalogue_url(p.source_url)=v_source
   or (p_connection_id is not null and p.source_connection_id is null)
   or (p_connection_id is null and p.source_connection_id is not null));
 if v_count=1 then
  select * into v_existing from public.business_products p where p.business_id=p_business_id
   and p.currency=v_currency and supportflow_private.catalogue_name(p.name)=supportflow_private.catalogue_name(v_name)
   and (v_sku is null or supportflow_private.catalogue_sku(p.sku) is null)
   and (p.source_url is null or supportflow_private.catalogue_url(p.source_url)=v_source
   or (p_connection_id is not null and p.source_connection_id is null)
   or (p_connection_id is null and p.source_connection_id is not null));
  if v_existing.price=v_price then return jsonb_build_object('status','existing','id',v_existing.id,'message','Possible duplicate already exists. No product was changed.');end if;
 end if;
 if v_count>0 then return jsonb_build_object('status','review','message','A similar catalogue product exists with a different price or missing SKU. Review it manually.');end if;
 -- A renamed SKU-less detail page is ambiguous. Multiple explicitly distinct
 -- products on a shared listing page may be imported as separate named variants.
 if not v_shared and v_sku is null and exists(select 1 from public.business_products p where p.business_id=p_business_id
  and supportflow_private.catalogue_url(p.source_url)=v_source and p.currency=v_currency and supportflow_private.catalogue_sku(p.sku) is null)
 then return jsonb_build_object('status','review','message','This URL already has a SKU-less product with a different name. Review possible variants.');end if;

 v_values:=jsonb_strip_nulls(jsonb_build_object('name',v_name,'sku',v_sku,'description',v_desc,'category',v_category,'price',v_price,'stock_quantity',v_stock));
 v_hash:=encode(sha256(convert_to(v_values::text,'UTF8')),'hex');
 begin
  insert into public.business_products(id,business_id,name,sku,description,category,price,currency,stock_quantity,is_active,source_url,source_identity,source_connection_id,source_snapshot,source_direct,source_hash,source_observation)
  values(coalesce(p_request_id,gen_random_uuid()),p_business_id,v_name,v_sku,v_desc,v_category,v_price,v_currency,v_stock,
   case when p_connection_id is not null then true else coalesce(p_product->>'is_active','true')='true' end,
   v_source,v_key,p_connection_id,case when p_connection_id is not null then v_values else null end,coalesce(p_direct,false),v_hash,v_observation)
  returning id into v_id;
 exception when unique_violation then return jsonb_build_object('status','review','message','A matching product was saved concurrently. Refresh your catalogue.');end;
 return jsonb_build_object('status','created','id',v_id);
end $$;
revoke all on function supportflow_private.store_catalogue_product(uuid,uuid,jsonb,uuid,uuid,boolean) from public,anon,authenticated,service_role;

create function supportflow_private.import_catalogue_product(p_business_id uuid,p_request_id uuid,p_product jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or p_request_id is null or not exists(select 1 from public.business_members
  where business_id=p_business_id and user_id=auth.uid() and role in ('owner','admin')) then raise exception 'Owner or Admin access required' using errcode='42501';end if;
 return supportflow_private.store_catalogue_product(p_business_id,p_request_id,p_product,null,null,false);
end $$;
revoke all on function supportflow_private.import_catalogue_product(uuid,uuid,jsonb) from public,anon;
grant execute on function supportflow_private.import_catalogue_product(uuid,uuid,jsonb) to authenticated;
create function public.import_catalogue_product(p_business_id uuid,p_request_id uuid,p_product jsonb)
returns jsonb language sql security invoker set search_path='' as $$ select supportflow_private.import_catalogue_product(p_business_id,p_request_id,p_product); $$;
revoke all on function public.import_catalogue_product(uuid,uuid,jsonb) from public,anon;
grant execute on function public.import_catalogue_product(uuid,uuid,jsonb) to authenticated;

create function supportflow_private.sync_catalogue_product(p_business_id uuid,p_connection_id uuid,p_run_id uuid,p_product jsonb,p_direct boolean)
returns jsonb language sql security definer set search_path='' as $$
 select supportflow_private.store_catalogue_product(p_business_id,null,p_product,p_connection_id,p_run_id,p_direct);
$$;
revoke all on function supportflow_private.sync_catalogue_product(uuid,uuid,uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function supportflow_private.sync_catalogue_product(uuid,uuid,uuid,jsonb,boolean) to service_role;
create function public.sync_catalogue_product(p_business_id uuid,p_connection_id uuid,p_run_id uuid,p_product jsonb,p_direct boolean)
returns jsonb language sql security invoker set search_path='' as $$ select supportflow_private.sync_catalogue_product(p_business_id,p_connection_id,p_run_id,p_product,p_direct); $$;
revoke all on function public.sync_catalogue_product(uuid,uuid,uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.sync_catalogue_product(uuid,uuid,uuid,jsonb,boolean) to service_role;

-- A single bounded page RPC avoids one network round trip per product. Each
-- item still uses the same tenant/lease checks and serialized catalogue identity.
create function public.sync_catalogue_products(p_business_id uuid,p_connection_id uuid,p_run_id uuid,p_products jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare item jsonb; result jsonb; v_created integer:=0; v_updated integer:=0; v_existing integer:=0; v_review integer:=0;
begin
 if jsonb_typeof(p_products) is distinct from 'array' or jsonb_array_length(p_products)>100 then raise exception 'Invalid website product batch';end if;
 for item in select value from jsonb_array_elements(p_products) loop
  result:=supportflow_private.sync_catalogue_product(p_business_id,p_connection_id,p_run_id,item,coalesce(item->>'direct','false')='true');
  case result->>'status'
   when 'created' then v_created:=v_created+1;
   when 'updated' then v_updated:=v_updated+1;
   when 'review' then v_review:=v_review+1;
   else v_existing:=v_existing+1;
  end case;
 end loop;
 return jsonb_build_object('created',v_created,'updated',v_updated,'existing',v_existing,'review',v_review);
end $$;
revoke all on function public.sync_catalogue_products(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.sync_catalogue_products(uuid,uuid,uuid,jsonb) to service_role;

-- A short fenced lease serializes scheduled and manual processing. A stopped or
-- timed-out worker cannot write products/pages or overwrite another run's state.
create function public.claim_website_sync_run(p_business_id uuid default null,p_connection_id uuid default null,p_force boolean default false)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.website_sync_connections;v_run uuid;
begin
 if p_force and (p_business_id is null or p_connection_id is null) then return null;end if;
 select * into c from public.website_sync_connections
 where (p_business_id is null or business_id=p_business_id) and (p_connection_id is null or id=p_connection_id)
 and status<>'disconnected' and (p_force or (status='active' and next_sync_at<=now()))
 and (sync_lease_until is null or sync_lease_until<=now())
 order by next_sync_at,id limit 1 for update skip locked;
 if not found then return null;end if;
 if c.sync_run_id is not null then update public.website_sync_runs set status='failed',error='Previous sync timed out; safe continuation.',finished_at=now()
  where id=c.sync_run_id and connection_id=c.id and status='running';end if;
 insert into public.website_sync_runs(connection_id,status) values(c.id,'running') returning id into v_run;
 update public.website_sync_connections set sync_run_id=v_run,sync_lease_until=now()+interval '2 minutes',sync_cycle_id=coalesce(sync_cycle_id,gen_random_uuid()),last_status='running',updated_at=now() where id=c.id;
 return jsonb_build_object('id',c.id,'business_id',c.business_id,'website_url',c.website_url,'frequency_minutes',c.frequency_minutes,'status',c.status,'run_id',v_run);
end $$;
revoke all on function public.claim_website_sync_run(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.claim_website_sync_run(uuid,uuid,boolean) to service_role;

create function public.prepare_website_sync_pages(p_business_id uuid,p_connection_id uuid,p_run_id uuid,p_urls text[])
returns boolean language plpgsql security invoker set search_path='' as $$
declare c public.website_sync_connections;v_existing integer;
begin
 select * into c from public.website_sync_connections where business_id=p_business_id and id=p_connection_id for update;
 if not found or c.sync_run_id is distinct from p_run_id or p_run_id is null or coalesce(c.sync_lease_until,'-infinity'::timestamptz)<=now() or c.status='disconnected' then return false;end if;
 if exists(select 1 from public.website_sync_pages where connection_id=c.id and status='pending') then return true;end if;
 if coalesce(cardinality(p_urls),0)=0 then return false;end if;
 update public.website_sync_pages set status='pending',attempts=0,last_error=null,processed_at=null where connection_id=c.id;
 select count(*) into v_existing from public.website_sync_pages where connection_id=c.id;
 insert into public.website_sync_pages(connection_id,page_url,status)
 select c.id,candidate,'pending' from (select distinct supportflow_private.catalogue_url(u) as candidate
  from unnest(p_urls[1:10000]) u where supportflow_private.catalogue_origin(u)=supportflow_private.catalogue_origin(c.website_url)) candidates
 where candidate is not null and not exists(select 1 from public.website_sync_pages where connection_id=c.id and page_url=candidate)
 order by candidate limit greatest(0,10000-v_existing) on conflict(connection_id,page_url) do nothing;
 update public.website_sync_connections set products_synced=0,pages_processed=0,sync_cycle_id=gen_random_uuid() where id=c.id;
 return true;
end $$;
revoke all on function public.prepare_website_sync_pages(uuid,uuid,uuid,text[]) from public,anon,authenticated;
grant execute on function public.prepare_website_sync_pages(uuid,uuid,uuid,text[]) to service_role;

create function public.mark_website_sync_page(p_business_id uuid,p_connection_id uuid,p_run_id uuid,p_page_id uuid,p_success boolean,p_error text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare c public.website_sync_connections;
begin
 select * into c from public.website_sync_connections where business_id=p_business_id and id=p_connection_id for update;
 if not found or c.sync_run_id is distinct from p_run_id or p_run_id is null or coalesce(c.sync_lease_until,'-infinity'::timestamptz)<=now() or c.status='disconnected' then return false;end if;
 update public.website_sync_pages set attempts=attempts+1,status=case when p_success then 'done' when attempts+1>=3 then 'error' else 'pending' end,
  processed_at=case when p_success then now() else null end,last_error=case when p_success then null else left(coalesce(p_error,'Page unavailable'),500) end
 where connection_id=c.id and id=p_page_id and status='pending';
 return found;
end $$;
revoke all on function public.mark_website_sync_page(uuid,uuid,uuid,uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.mark_website_sync_page(uuid,uuid,uuid,uuid,boolean,text) to service_role;

create function public.finish_website_sync_run(p_business_id uuid,p_connection_id uuid,p_run_id uuid,p_processed integer,p_created integer,p_updated integer,p_warning text,p_failed boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.website_sync_connections;v_total integer;v_pending integer;v_errors integer;v_status text;v_warning text;
begin
 select * into c from public.website_sync_connections where business_id=p_business_id and id=p_connection_id for update;
 if not found or c.sync_run_id is distinct from p_run_id or p_run_id is null or c.status='disconnected' then return jsonb_build_object('status','stopped');end if;
 select count(*),count(*) filter(where status='pending'),count(*) filter(where status='error') into v_total,v_pending,v_errors from public.website_sync_pages where connection_id=c.id;
 v_warning:=nullif(left(concat_ws(' ',nullif(p_warning,''),case when v_errors>0 then v_errors::text||' page(s) could not be read; existing catalogue retained.' end),500),'');
 v_status:=case when p_failed then 'failed' when v_pending>0 or v_errors>0 or v_warning is not null then 'partial' else 'completed' end;
 update public.website_sync_connections set last_status=v_status,last_error=v_warning,pages_discovered=v_total,pages_processed=v_total-v_pending,
  products_synced=products_synced+greatest(0,p_created)+greatest(0,p_updated),last_sync_at=now(),
  next_sync_at=case when p_failed then now()+interval '1 hour' when v_pending>0 then now()+interval '1 minute' else now()+make_interval(mins=>c.frequency_minutes) end,
  sync_run_id=null,sync_lease_until=null,updated_at=now() where id=c.id;
 update public.website_sync_runs set status=v_status,error=v_warning,finished_at=now(),pages_discovered=v_total,pages_processed=greatest(0,p_processed),
  products_created=greatest(0,p_created),products_updated=greatest(0,p_updated) where connection_id=c.id and id=p_run_id and status='running';
 return jsonb_build_object('status',v_status,'discovered',v_total,'processed',v_total-v_pending,'created',p_created,'updated',p_updated,'remaining',v_pending);
end $$;
revoke all on function public.finish_website_sync_run(uuid,uuid,uuid,integer,integer,integer,text,boolean) from public,anon,authenticated;
grant execute on function public.finish_website_sync_run(uuid,uuid,uuid,integer,integer,integer,text,boolean) to service_role;

create function public.control_website_sync_connection(p_business_id uuid,p_connection_id uuid,p_action text,p_frequency integer default null)
returns boolean language plpgsql security invoker set search_path='' as $$
declare c public.website_sync_connections;
begin
 select * into c from public.website_sync_connections where business_id=p_business_id and id=p_connection_id for update;
 if not found or c.status='disconnected' then return false;end if;
 if p_action in ('pause','disconnect') then
  update public.website_sync_connections set status=case when p_action='pause' then 'paused' else 'disconnected' end,sync_run_id=null,sync_lease_until=null,updated_at=now() where id=c.id;
  if c.sync_run_id is not null then update public.website_sync_runs set status='failed',error='Sync stopped by the workspace administrator.',finished_at=now()
   where id=c.sync_run_id and connection_id=c.id and status='running';end if;
 elsif p_action='resume' then update public.website_sync_connections set status='active',next_sync_at=now(),updated_at=now() where id=c.id;
 elsif p_action='frequency' and p_frequency in (60,360,720,1440) then update public.website_sync_connections set frequency_minutes=p_frequency,updated_at=now() where id=c.id;
 else return false;end if;
 return true;
end $$;
revoke all on function public.control_website_sync_connection(uuid,uuid,text,integer) from public,anon,authenticated;
grant execute on function public.control_website_sync_connection(uuid,uuid,text,integer) to service_role;
commit;
