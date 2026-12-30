begin;
select set_config('photo.user',gen_random_uuid()::text,true),set_config('photo.business',gen_random_uuid()::text,true),set_config('photo.connection',gen_random_uuid()::text,true);
insert into auth.users(id) values(current_setting('photo.user')::uuid);
insert into public.businesses(id,name,owner_id) values(current_setting('photo.business')::uuid,'Photo QA',current_setting('photo.user')::uuid);
insert into public.website_sync_connections(id,business_id,website_url,created_by) values(current_setting('photo.connection')::uuid,current_setting('photo.business')::uuid,'https://photo.example/',current_setting('photo.user')::uuid);
set local role service_role;
select set_config('photo.run',public.claim_website_sync_run(null,null,false)->>'run_id',true);
do $$ declare result jsonb; b uuid:=current_setting('photo.business')::uuid; c uuid:=current_setting('photo.connection')::uuid;r uuid:=current_setting('photo.run')::uuid; p uuid; path text;
begin
 result:=public.sync_catalogue_products(b,c,r,'[{"name":"Photo widget","price":"10","currency":"BDT","source_url":"https://photo.example/widget","direct":true,"imageUrl":"https://photo.example/img.png"}]');
 p:=(result->'photos'->0->>'id')::uuid;
 if p is null or result->>'created'<>'1' then raise exception 'Missing created photo candidate: %',result;end if;
 if not public.can_copy_website_product_photo(b,c,r,p,128) or public.can_copy_website_product_photo(b,c,r,p,1048577) or public.can_copy_website_product_photo(gen_random_uuid(),c,r,p,128) or public.can_copy_website_product_photo(b,c,gen_random_uuid(),p,128) then raise exception 'Incorrect photo authorization';end if;
 path:=b::text||'/'||gen_random_uuid()::text||'.png';
 insert into storage.objects(bucket_id,name,metadata) values('business-product-images',path,'{"size":128,"mimetype":"image/png"}');
 if not public.attach_website_product_photo(b,c,r,p,path,128,'image/png') then raise exception 'Attachment failed';end if;
 if public.attach_website_product_photo(b,c,r,p,path,128,'image/png') or public.can_copy_website_product_photo(b,c,r,p,128) then raise exception 'Photo overwrite permitted';end if;
 if not exists(select 1 from public.business_products where id=p and image_path=path) then raise exception 'Photo missing';end if;
 result:=public.sync_catalogue_products(b,c,r,'[{"name":"Photo widget","price":"10","currency":"BDT","source_url":"https://photo.example/widget","direct":true,"imageUrl":"https://photo.example/img.png"}]');
 if jsonb_array_length(result->'photos')<>0 then raise exception 'Existing product returned as new photo candidate';end if;
end $$;
reset role;
do $$begin
 if has_function_privilege('authenticated','public.attach_website_product_photo(uuid,uuid,uuid,uuid,text,integer,text)','EXECUTE') then raise exception 'Browser can attach photos';end if;
end $$;
select 'Website photo fixture passed' as result;
rollback;
