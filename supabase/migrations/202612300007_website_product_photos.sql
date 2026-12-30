-- Bounded photo copies for newly created website catalogue records.
-- Only the service worker, with a valid per-connection lease, may attach a photo.
-- Existing photos and manual products are never replaced.
begin;
create or replace function public.sync_catalogue_products(p_business_id uuid,p_connection_id uuid,p_run_id uuid,p_products jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare item jsonb; result jsonb; v_created integer:=0; v_updated integer:=0; v_existing integer:=0; v_review integer:=0; v_photos jsonb:='[]'::jsonb;
begin
 if jsonb_typeof(p_products) is distinct from 'array' or jsonb_array_length(p_products)>100 then raise exception 'Invalid website product batch';end if;
 for item in select value from jsonb_array_elements(p_products) loop
  result:=supportflow_private.sync_catalogue_product(p_business_id,p_connection_id,p_run_id,item,coalesce(item->>'direct','false')='true');
  case result->>'status'
   when 'created' then
    v_created:=v_created+1;
    if char_length(coalesce(item->>'imageUrl','')) between 1 and 2048 and result->>'id' is not null then
     v_photos:=v_photos||jsonb_build_array(jsonb_build_object('id',result->>'id','imageUrl',item->>'imageUrl'));
    end if;
   when 'updated' then v_updated:=v_updated+1;
   when 'review' then v_review:=v_review+1;
   else v_existing:=v_existing+1;
  end case;
 end loop;
 return jsonb_build_object('created',v_created,'updated',v_updated,'existing',v_existing,'review',v_review,'photos',v_photos);
end $$;
revoke all on function public.sync_catalogue_products(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.sync_catalogue_products(uuid,uuid,uuid,jsonb) to service_role;

-- Reserve conservatively against the existing private product image bucket.
-- This uses a low per-workspace and total budget so automatic copies cannot
-- consume all of a small/free-plan storage quota. Actual attachment rechecks.
create function public.can_copy_website_product_photo(p_business_id uuid,p_connection_id uuid,p_run_id uuid,p_product_id uuid,p_bytes integer)
returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce(p_bytes between 1 and 1048576,false)
 and exists(select 1 from public.website_sync_connections c join public.business_products p on p.business_id=c.business_id and p.source_connection_id=c.id
  where c.business_id=p_business_id and c.id=p_connection_id and c.sync_run_id=p_run_id
  and c.sync_lease_until>now() and c.status<>'disconnected' and p.id=p_product_id and p.image_path is null)
 and p_bytes+(select coalesce(sum(case when metadata->>'size' ~ '^[0-9]{1,12}$' then (metadata->>'size')::numeric else 0 end),0)
  from storage.objects where bucket_id='business-product-images' and name like p_business_id::text||'/%')<=52428800
 and p_bytes+(select coalesce(sum(case when metadata->>'size' ~ '^[0-9]{1,12}$' then (metadata->>'size')::numeric else 0 end),0)
  from storage.objects where bucket_id='business-product-images')<=419430400;
$$;
revoke all on function public.can_copy_website_product_photo(uuid,uuid,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.can_copy_website_product_photo(uuid,uuid,uuid,uuid,integer) to service_role;

create function public.attach_website_product_photo(p_business_id uuid,p_connection_id uuid,p_run_id uuid,p_product_id uuid,p_path text,p_bytes integer,p_mime text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare c public.website_sync_connections; v_extension text;
begin
 v_extension:=case p_mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' else null end;
 if v_extension is null or p_bytes is null or p_bytes<1 or p_bytes>1048576 or p_path is null
 or p_path !~ ('^'||p_business_id::text||'/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.'||v_extension||'$')
 then return false;end if;
 select * into c from public.website_sync_connections where business_id=p_business_id and id=p_connection_id for update;
 if not found or c.sync_run_id is distinct from p_run_id or p_run_id is null or coalesce(c.sync_lease_until,'-infinity'::timestamptz)<=now() or c.status='disconnected' then return false;end if;
 if not exists(select 1 from storage.objects where bucket_id='business-product-images' and name=p_path
 and metadata->>'mimetype'=p_mime and metadata->>'size'=p_bytes::text) then return false;end if;
 perform pg_advisory_xact_lock(hashtextextended('website-photo-attach',0));
 if (select coalesce(sum(case when metadata->>'size' ~ '^[0-9]{1,12}$' then (metadata->>'size')::numeric else 0 end),0)
  from storage.objects where bucket_id='business-product-images' and name like p_business_id::text||'/%')>52428800
 or (select coalesce(sum(case when metadata->>'size' ~ '^[0-9]{1,12}$' then (metadata->>'size')::numeric else 0 end),0)
  from storage.objects where bucket_id='business-product-images')>419430400 then return false;end if;
 update public.business_products set image_path=p_path,updated_at=now()
 where business_id=p_business_id and id=p_product_id and source_connection_id=p_connection_id and image_path is null;
 return found;
end $$;
revoke all on function public.attach_website_product_photo(uuid,uuid,uuid,uuid,text,integer,text) from public,anon,authenticated;
grant execute on function public.attach_website_product_photo(uuid,uuid,uuid,uuid,text,integer,text) to service_role;
commit;
