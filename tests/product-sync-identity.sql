-- Local/disposable database only. Synthetic records, all rolled back.
begin;
select set_config('catalogue.owner',gen_random_uuid()::text,true),set_config('catalogue.other',gen_random_uuid()::text,true),
 set_config('catalogue.business',gen_random_uuid()::text,true),set_config('catalogue.foreign',gen_random_uuid()::text,true),
 set_config('catalogue.manual',gen_random_uuid()::text,true),set_config('catalogue.connection',gen_random_uuid()::text,true);
insert into auth.users(id) values(current_setting('catalogue.owner')::uuid),(current_setting('catalogue.other')::uuid);
insert into public.businesses(id,name,owner_id) values(current_setting('catalogue.business')::uuid,'QA Catalogue',current_setting('catalogue.owner')::uuid),(current_setting('catalogue.foreign')::uuid,'Foreign QA',current_setting('catalogue.other')::uuid);
insert into public.business_members(business_id,user_id,role) values(current_setting('catalogue.business')::uuid,current_setting('catalogue.owner')::uuid,'owner'),(current_setting('catalogue.foreign')::uuid,current_setting('catalogue.other')::uuid,'owner');
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('catalogue.owner'),true);
insert into public.business_products(id,business_id,name,price,currency,stock_quantity) values(current_setting('catalogue.manual')::uuid,current_setting('catalogue.business')::uuid,'QA Camera',699,'BDT',8);
do $$ begin
 begin insert into public.business_products(business_id,name,price,currency) values(current_setting('catalogue.business')::uuid,' qa  CAMERA ',699,'BDT'); raise exception 'Manual duplicate accepted'; exception when unique_violation then null;end;
 begin insert into public.business_products(business_id,name,price,currency,source_url) values(current_setting('catalogue.business')::uuid,'Unsafe metadata',1,'BDT','https://shop.example/unsafe');raise exception 'Client source metadata accepted';exception when insufficient_privilege then null;end;
 if public.import_catalogue_product(current_setting('catalogue.business')::uuid,gen_random_uuid(),'{"name":"QA Camera","price":"699","currency":"BDT","source_url":"https://shop.example/camera"}') ->> 'status'<>'existing' then raise exception 'Manual duplicate not skipped';end if;
 if public.import_catalogue_product(current_setting('catalogue.business')::uuid,current_setting('catalogue.manual')::uuid,'{"name":"QA Camera","price":"699","currency":"BDT","source_url":"https://shop.example/camera"}')->>'status'<>'review' then raise exception 'Manual identifier treated as an import retry';end if;
 if public.import_catalogue_product(current_setting('catalogue.business')::uuid,gen_random_uuid(),'{"name":"QA Camera","price":"799","currency":"BDT","source_url":"https://shop.example/camera"}') ->> 'status'<>'review' then raise exception 'Ambiguous changed-price manual record not reviewed';end if;
 if not exists(select 1 from public.business_products where id=current_setting('catalogue.manual')::uuid and price=699 and stock_quantity=8 and source_url is null) then raise exception 'Manual product was mutated or linked';end if;
end $$;
select set_config('catalogue.import_id',gen_random_uuid()::text,true);
do $$ declare result jsonb;begin
 result:=public.import_catalogue_product(current_setting('catalogue.business')::uuid,current_setting('catalogue.import_id')::uuid,'{"name":"Phone","sku":"BLUE","price":"99","currency":"BDT","source_url":"https://SHOP.example/Products/Phone/?variant=Blue&utm_source=ads"}');
 if result->>'status'<>'created' then raise exception 'First import failed: %',result;end if;
 result:=public.import_catalogue_product(current_setting('catalogue.business')::uuid,current_setting('catalogue.import_id')::uuid,'{"name":"Phone","sku":"BLUE","price":"99","currency":"BDT","source_url":"https://shop.example/Products/Phone?variant=Blue"}');
 if result->>'status'<>'existing' or result->>'requestMatch'<>'true' then raise exception 'Lost-response retry was not idempotent';end if;
 result:=public.import_catalogue_product(current_setting('catalogue.business')::uuid,gen_random_uuid(),'{"name":"Phone","sku":"BLUE","price":"100","currency":"BDT","source_url":"https://shop.example/Products/Phone?variant=Blue&fbclid=123"}');
 if result->>'status'<>'existing' then raise exception 'Repeated source import not skipped';end if;
 if public.import_catalogue_product(current_setting('catalogue.business')::uuid,gen_random_uuid(),'{"name":"Phone","sku":"RED","price":"99","currency":"BDT","source_url":"https://shop.example/Products/Phone?variant=Blue"}')->>'status'<>'created' then raise exception 'Distinct SKU/source variant conflated';end if;
 if public.import_catalogue_product(current_setting('catalogue.business')::uuid,gen_random_uuid(),'{"name":"Phone","sku":" usd-blue ","price":"2","currency":"USD","source_url":"https://shop.example/Products/Phone?variant=Blue"}')->>'status'<>'created' then raise exception 'Distinct SKU/currency conflated';end if;
 if public.import_catalogue_product(current_setting('catalogue.business')::uuid,gen_random_uuid(),'{"name":"Phone","sku":" BLUE ","price":"2","currency":"USD","source_url":"https://shop.example/Products/Phone?variant=Blue"}')->>'status'<>'review' then raise exception 'SKU currency conflict ignored';end if;
 if not exists(select 1 from public.business_products where id=current_setting('catalogue.import_id')::uuid and price=99 and source_url='https://shop.example/Products/Phone?variant=Blue' and source_connection_id is null) then raise exception 'One-time copy was changed';end if;
 begin update public.business_products set source_url='https://shop.example/other' where id=current_setting('catalogue.import_id')::uuid;raise exception 'Client source metadata overwrite accepted';exception when insufficient_privilege then null;end;
end $$;
do $$ begin
 if public.import_catalogue_product(current_setting('catalogue.business')::uuid,gen_random_uuid(),'{"name":"Fallback product","price":"20","currency":"BDT","source_url":"https://shop.example/listing"}')->>'status'<>'created' then raise exception 'Fallback import failed';end if;
end $$;
select set_config('request.jwt.claim.sub',current_setting('catalogue.other'),true);
do $$ begin
 begin perform public.import_catalogue_product(current_setting('catalogue.business')::uuid,gen_random_uuid(),'{}');raise exception 'Foreign workspace import accepted';exception when insufficient_privilege then null;end;
 begin perform public.claim_website_sync_run(null,null,false);raise exception 'Browser claimed service worker lease';exception when insufficient_privilege then null;end;
end $$;
reset role;
-- Pre-existing duplicates are not changed and normal stock/price updates remain usable.
alter table public.business_products disable trigger guard_catalogue_identity;
insert into public.business_products(business_id,name,price,currency,stock_quantity) values
 (current_setting('catalogue.business')::uuid,'Legacy duplicate',10,'BDT',2),(current_setting('catalogue.business')::uuid,'Legacy duplicate',10,'BDT',3);
alter table public.business_products enable trigger guard_catalogue_identity;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('catalogue.owner'),true);
update public.business_products set stock_quantity=6,price=11,category='Updated category' where business_id=current_setting('catalogue.business')::uuid and name='Legacy duplicate';
do $$ begin if (select count(*) from public.business_products where business_id=current_setting('catalogue.business')::uuid and name='Legacy duplicate' and stock_quantity=6 and price=11)<>2 then raise exception 'Routine changes to old rows failed';end if;end $$;
reset role;
insert into public.website_sync_connections(id,business_id,website_url,created_by) values(current_setting('catalogue.connection')::uuid,current_setting('catalogue.business')::uuid,'https://shop.example/',current_setting('catalogue.owner')::uuid);
set local role service_role;
select set_config('catalogue.run',public.claim_website_sync_run(null,null,false)->>'run_id',true);
do $$ begin
 if current_setting('catalogue.run')='' then raise exception 'Scheduled due claim failed';end if;
 if public.claim_website_sync_run(current_setting('catalogue.business')::uuid,current_setting('catalogue.connection')::uuid,true) is not null then raise exception 'Overlapping manual worker claimed same connection';end if;
 if not public.prepare_website_sync_pages(current_setting('catalogue.business')::uuid,current_setting('catalogue.connection')::uuid,current_setting('catalogue.run')::uuid,array['https://shop.example/one','https://shop.example/two','https://foreign.example/no'])
 then raise exception 'Page queue preparation failed';end if;
 if (select count(*) from public.website_sync_pages where connection_id=current_setting('catalogue.connection')::uuid)<>2 then raise exception 'External page accepted';end if;
end $$;
do $$ declare result jsonb;begin
 result:=public.sync_catalogue_products(current_setting('catalogue.business')::uuid,current_setting('catalogue.connection')::uuid,current_setting('catalogue.run')::uuid,
 '[{"name":"Phone","sku":"BLUE","price":"300","currency":"BDT","source_url":"https://shop.example/Products/Phone?variant=Blue","direct":true},
 {"name":"QA Camera","price":"699","currency":"BDT","source_url":"https://shop.example/camera","direct":true},
 {"name":"Synced product","sku":"SYNC-1","price":"10","currency":"BDT","stock_quantity":"4","description":"Verified description","source_url":"https://shop.example/one","direct":true},
 {"name":"Missing currency","price":"10","currency":"","source_url":"https://shop.example/two","direct":true}]');
 if result->>'created'<>'1' or result->>'existing'<>'2' or result->>'review'<>'1' then raise exception 'Batch import did not safely classify: %',result;end if;
 if not exists(select 1 from public.business_products where id=current_setting('catalogue.manual')::uuid and source_connection_id is null and price=699) then raise exception 'Manual link changed';end if;
 if not exists(select 1 from public.business_products where id=current_setting('catalogue.import_id')::uuid and source_connection_id is null and price=99) then raise exception 'One-time copy linked/overwritten';end if;
 result:=public.sync_catalogue_product(current_setting('catalogue.business')::uuid,current_setting('catalogue.connection')::uuid,current_setting('catalogue.run')::uuid,
 '{"name":"Fallback product","price":"20","currency":"BDT","source_url":"https://shop.example/fallback-detail"}',true);
 if result->>'status'<>'existing' or (select count(*) from public.business_products where business_id=current_setting('catalogue.business')::uuid and name='Fallback product')<>1 then raise exception 'Listing/detail one-time copy duplicated by sync';end if;
 result:=public.sync_catalogue_product(current_setting('catalogue.business')::uuid,current_setting('catalogue.connection')::uuid,current_setting('catalogue.run')::uuid,
 '{"name":"Synced product","sku":"SYNC-1","price":"12","currency":"BDT","stock_quantity":"6","source_url":"https://shop.example/one"}',true);
 if result->>'status'<>'review' then raise exception 'Same-cycle conflicting direct price overwritten';end if;
 -- The next cycle may contain a legitimate price/stock change.
 update public.website_sync_connections set sync_cycle_id=gen_random_uuid() where id=current_setting('catalogue.connection')::uuid;
 result:=public.sync_catalogue_product(current_setting('catalogue.business')::uuid,current_setting('catalogue.connection')::uuid,current_setting('catalogue.run')::uuid,
 '{"name":"Synced product","sku":"SYNC-1","price":"12","currency":"BDT","stock_quantity":"6","source_url":"https://shop.example/one"}',true);
 if result->>'status'<>'updated' then raise exception 'Verified source update did not apply: %',result;end if;
 if not exists(select 1 from public.business_products where business_id=current_setting('catalogue.business')::uuid and sku='SYNC-1' and price=12 and stock_quantity=6 and description='Verified description') then raise exception 'Verified facts lost or update failed';end if;
 result:=public.sync_catalogue_product(current_setting('catalogue.business')::uuid,current_setting('catalogue.connection')::uuid,current_setting('catalogue.run')::uuid,
 '{"name":"Listed product","sku":"LIST-1","price":"20","currency":"BDT","source_url":"https://shop.example/listed"}',false);
 if result->>'status'<>'created' then raise exception 'Listing creation failed: %',result;end if;
 result:=public.sync_catalogue_product(current_setting('catalogue.business')::uuid,current_setting('catalogue.connection')::uuid,current_setting('catalogue.run')::uuid,
 '{"name":"Listed product","sku":"LIST-1","price":"25","currency":"BDT","source_url":"https://shop.example/listed"}',false);
 if result->>'status'<>'review' then raise exception 'Contradictory listing overwrote price';end if;
 result:=public.sync_catalogue_product(current_setting('catalogue.business')::uuid,current_setting('catalogue.connection')::uuid,current_setting('catalogue.run')::uuid,
 '{"name":"Listed product","sku":"LIST-1","price":"30","currency":"BDT","source_url":"https://shop.example/listed"}',true);
 if result->>'status'<>'updated' then raise exception 'Direct source failed to supersede listing';end if;
 result:=public.sync_catalogue_product(current_setting('catalogue.business')::uuid,current_setting('catalogue.connection')::uuid,current_setting('catalogue.run')::uuid,
 '{"name":"Listed product","sku":"LIST-1","price":"5","currency":"BDT","source_url":"https://shop.example/listed"}',false);
 if result->>'status'<>'unchanged' or not exists(select 1 from public.business_products where sku='LIST-1' and price=30 and business_id=current_setting('catalogue.business')::uuid) then raise exception 'Listing replaced direct price';end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('catalogue.owner'),true);
update public.business_products set stock_quantity=3,price=77,description='Manually verified',category='Verified category' where business_id=current_setting('catalogue.business')::uuid and sku='SYNC-1';
set local role service_role;
do $$ declare result jsonb;begin
 update public.website_sync_connections set sync_cycle_id=gen_random_uuid() where id=current_setting('catalogue.connection')::uuid;
 result:=public.sync_catalogue_product(current_setting('catalogue.business')::uuid,current_setting('catalogue.connection')::uuid,current_setting('catalogue.run')::uuid,
 '{"name":"Synced product","sku":"SYNC-1","price":"80","currency":"BDT","stock_quantity":"9","description":"Changed site description","category":"Verified category","source_url":"https://shop.example/one"}',true);
 if result->>'status'<>'unchanged' then raise exception 'Manual verified fields overwritten: %',result;end if;
 if not exists(select 1 from public.business_products where business_id=current_setting('catalogue.business')::uuid and sku='SYNC-1' and price=77 and stock_quantity=3 and description='Manually verified') then raise exception 'Manual stock/price/description changed';end if;
 update public.website_sync_connections set sync_cycle_id=gen_random_uuid() where id=current_setting('catalogue.connection')::uuid;
 result:=public.sync_catalogue_product(current_setting('catalogue.business')::uuid,current_setting('catalogue.connection')::uuid,current_setting('catalogue.run')::uuid,
 '{"name":"Synced product","sku":"SYNC-1","price":"81","currency":"BDT","stock_quantity":"10","category":"Different site category","source_url":"https://shop.example/one"}',true);
 if not exists(select 1 from public.business_products where business_id=current_setting('catalogue.business')::uuid and sku='SYNC-1' and category='Verified category') then raise exception 'Previously unknown manual field was adopted by website';end if;
 if not public.control_website_sync_connection(current_setting('catalogue.business')::uuid,current_setting('catalogue.connection')::uuid,'pause',null) then raise exception 'Pause failed';end if;
 begin perform public.sync_catalogue_product(current_setting('catalogue.business')::uuid,current_setting('catalogue.connection')::uuid,current_setting('catalogue.run')::uuid,'{"name":"Stale write","price":"1","currency":"BDT","source_url":"https://shop.example/two"}',true);
 raise exception 'Stale worker was able to write';exception when insufficient_privilege then null;end;
 if public.finish_website_sync_run(current_setting('catalogue.business')::uuid,current_setting('catalogue.connection')::uuid,current_setting('catalogue.run')::uuid,1,1,1,null,false)->>'status'<>'stopped' then raise exception 'Stale finish overwrote pause';end if;
 if public.claim_website_sync_run(null,null,false) is not null then raise exception 'Paused connection scheduled';end if;
end $$;
select set_config('catalogue.manual_run',public.claim_website_sync_run(current_setting('catalogue.business')::uuid,current_setting('catalogue.connection')::uuid,true)->>'run_id',true);
do $$ begin
 if current_setting('catalogue.manual_run')='' then raise exception 'Paused manual one-off did not claim';end if;
 perform public.finish_website_sync_run(current_setting('catalogue.business')::uuid,current_setting('catalogue.connection')::uuid,current_setting('catalogue.manual_run')::uuid,0,0,0,null,false);
 if not exists(select 1 from public.website_sync_connections where id=current_setting('catalogue.connection')::uuid and status='paused' and sync_run_id is null) then raise exception 'Manual one-off resumed paused sync';end if;
 if (select count(*) from public.business_products where business_id=current_setting('catalogue.business')::uuid and name='Legacy duplicate')<>2 then raise exception 'Historical duplicates deleted';end if;
 if (select count(*) from public.website_sync_pages where connection_id=current_setting('catalogue.connection')::uuid)<>2 then raise exception 'Partial page queue lost';end if;
end $$;
select 'PASS: manual/source/SKU duplicate safety, variants/currency, legacy rows, tenant access, sync snapshot, cross-page conflict review/direct priority, lease/pause and safe partial queue' as result;
rollback;
