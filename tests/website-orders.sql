-- Run only on a disposable database. All fixtures are rolled back.
begin;
select set_config('test.owner',gen_random_uuid()::text,true),set_config('test.other',gen_random_uuid()::text,true),set_config('test.agent',gen_random_uuid()::text,true),set_config('test.admin',gen_random_uuid()::text,true);
insert into auth.users(id) values(current_setting('test.owner')::uuid),(current_setting('test.other')::uuid),(current_setting('test.agent')::uuid),(current_setting('test.admin')::uuid);
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.owner'),true);
select set_config('test.business',public.create_business('Checkout fixture A')::text,true);
select set_config('request.jwt.claim.sub',current_setting('test.other'),true);
select set_config('test.otherbusiness',public.create_business('Checkout fixture B')::text,true);
set local role service_role;
insert into public.business_members(business_id,user_id,role) values
(current_setting('test.business')::uuid,current_setting('test.agent')::uuid,'agent'),
(current_setting('test.business')::uuid,current_setting('test.admin')::uuid,'admin');
select set_config('test.site1',gen_random_uuid()::text,true),set_config('test.site2',gen_random_uuid()::text,true),set_config('test.othersite',gen_random_uuid()::text,true);
insert into public.website_sync_connections(id,business_id,website_url,created_by) values
(current_setting('test.site1')::uuid,current_setting('test.business')::uuid,'https://first.example.test/',current_setting('test.owner')::uuid),
(current_setting('test.site2')::uuid,current_setting('test.business')::uuid,'https://second.example.test/',current_setting('test.owner')::uuid),
(current_setting('test.othersite')::uuid,current_setting('test.otherbusiness')::uuid,'https://other.example.test/',current_setting('test.other')::uuid);
select set_config('test.payload','{"externalOrderId":"order-1","customer":{"name":"Synthetic Customer","phone":null,"email":null,"address":null},"items":[{"name":"Widget A","quantity":2,"unitPrice":99.50},{"name":"Widget B","quantity":1,"unitPrice":30,"sku":"SKU-B"}],"currency":"BDT","totalAmount":250,"paymentStatus":"paid"}',true);
do $$ begin
 if public.configure_website_order_webhook(current_setting('test.business')::uuid,current_setting('test.site1')::uuid,current_setting('test.agent')::uuid,repeat('e',64)) then raise exception 'agent configured website'; end if;
 if public.configure_website_order_webhook(current_setting('test.business')::uuid,current_setting('test.othersite')::uuid,current_setting('test.owner')::uuid,repeat('a',64)) then raise exception 'cross-tenant config'; end if;
 if not public.configure_website_order_webhook(current_setting('test.business')::uuid,current_setting('test.site1')::uuid,current_setting('test.admin')::uuid,repeat('a',64)) then raise exception 'admin config failed'; end if;
 if not public.configure_website_order_webhook(current_setting('test.business')::uuid,current_setting('test.site2')::uuid,current_setting('test.owner')::uuid,repeat('b',64)) then raise exception 'owner config failed'; end if;
 if not public.configure_website_order_webhook(current_setting('test.otherbusiness')::uuid,current_setting('test.othersite')::uuid,current_setting('test.other')::uuid,repeat('c',64)) then raise exception 'other config failed'; end if;
end $$;
do $$ declare p jsonb:=current_setting('test.payload')::jsonb; r jsonb; begin
 r:=public.intake_website_order(current_setting('test.site1')::uuid,repeat('b',64),p);
 if r->>'error' is distinct from 'unauthorized' then raise exception 'cross-site credential accepted'; end if;
 r:=public.intake_website_order(current_setting('test.othersite')::uuid,repeat('a',64),p);
 if r->>'error' is distinct from 'unauthorized' then raise exception 'cross-tenant credential accepted'; end if;
 begin perform public.intake_website_order(current_setting('test.site1')::uuid,repeat('a',64),p||'{"status":"confirmed"}'); raise exception 'invalid payload allowed'; exception when invalid_parameter_value then null; end;
 r:=public.intake_website_order(current_setting('test.site1')::uuid,repeat('a',64),p);
 if r->>'status' is distinct from 'pending' or (r->>'duplicate')::boolean is distinct from false then raise exception 'new paid checkout not pending'; end if;
 perform set_config('test.order',(select id::text from public.orders where website_connection_id=current_setting('test.site1')::uuid),true);
 r:=public.intake_website_order(current_setting('test.site1')::uuid,repeat('a',64),p);
 if (r->>'duplicate')::boolean is distinct from true then raise exception 'retry duplicated';end if;
 r:=public.intake_website_order(current_setting('test.site1')::uuid,repeat('a',64),p||'{"paymentStatus":"refunded"}');
 if r->>'error' is distinct from 'conflict' then raise exception 'changed retry overwrote source payment';end if;
 if (select count(*) from public.order_events where business_id=current_setting('test.business')::uuid)<>1 then raise exception 'duplicate event';end if;
 if (select count(*) from public.customers where business_id=current_setting('test.business')::uuid)<>1 then raise exception 'duplicate customer';end if;
 if not exists(select 1 from public.orders where id=current_setting('test.order')::uuid and source_channel='website' and external_order_id='order-1' and payment_status='paid' and total_amount=250 and jsonb_array_length(website_order_items)=2 and delivery_phone is null and delivery_email is null and delivery_address is null and external_sender_id is null) then raise exception 'checkout data lost or fabricated';end if;
 -- Same external order number legitimately occurs on a different store.
 r:=public.intake_website_order(current_setting('test.site2')::uuid,repeat('b',64),p);
 if (r->>'duplicate')::boolean is distinct from false then raise exception 'cross-store order deduplicated';end if;
 r:=public.intake_website_order(current_setting('test.othersite')::uuid,repeat('c',64),p);
 if (r->>'duplicate')::boolean is distinct from false then raise exception 'cross-tenant order deduplicated';end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.agent'),true);
do $$ begin
 begin perform * from public.website_order_credentials;raise exception 'credential hash leaked';exception when insufficient_privilege then null;end;
 begin perform public.intake_website_order(current_setting('test.site1')::uuid,repeat('a',64),current_setting('test.payload')::jsonb);raise exception 'browser intake permitted';exception when insufficient_privilege then null;end;
 begin perform public.configure_website_order_webhook(current_setting('test.business')::uuid,current_setting('test.site1')::uuid,current_setting('test.agent')::uuid,null);raise exception 'browser setup permitted';exception when insufficient_privilege then null;end;
 begin perform public.decide_order(current_setting('test.order')::uuid,'confirmed');raise exception 'agent decided';exception when insufficient_privilege then null;end;
 begin insert into public.orders(business_id,product_details,status,website_connection_id,external_order_id,payment_status) values(current_setting('test.business')::uuid,'forged website order','pending',current_setting('test.site1')::uuid,'forged','paid');raise exception 'forged website metadata';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub',current_setting('test.other'),true);
do $$ begin
 if exists(select 1 from public.orders where id=current_setting('test.order')::uuid) then raise exception 'cross-tenant order read';end if;
 if exists(select 1 from public.order_events where order_id=current_setting('test.order')::uuid) then raise exception 'cross-tenant event read';end if;
 begin perform public.decide_order(current_setting('test.order')::uuid,'rejected');raise exception 'cross-tenant decision';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub',current_setting('test.admin'),true);
select public.decide_order(current_setting('test.order')::uuid,'confirmed');
select public.decide_order((select id from public.orders where website_connection_id=current_setting('test.site2')::uuid),'rejected');
do $$ begin
 if not exists(select 1 from public.orders where id=current_setting('test.order')::uuid and status='confirmed' and payment_status='paid') then raise exception 'local approval did not preserve payment state';end if;
 if (select count(*) from public.order_events where order_id=current_setting('test.order')::uuid)<>2 then raise exception 'decision event missing';end if;
 if exists(select 1 from public.order_events where order_id=current_setting('test.order')::uuid and event_type='rejected') then raise exception 'unexpected rejected event';end if;
 if not exists(select 1 from public.orders where website_connection_id=current_setting('test.site2')::uuid and status='rejected' and payment_status='paid') then raise exception 'local rejection changed payment state';end if;
end $$;
set local role service_role;
do $$ declare r jsonb; p jsonb:=current_setting('test.payload')::jsonb; begin
 r:=public.intake_website_order(current_setting('test.site1')::uuid,repeat('a',64),p);
 if r->>'status' is distinct from 'confirmed' or (r->>'duplicate')::boolean is distinct from true then raise exception 'retry reset confirmation';end if;
 if not public.configure_website_order_webhook(current_setting('test.business')::uuid,current_setting('test.site1')::uuid,current_setting('test.owner')::uuid,repeat('d',64)) then raise exception 'rotation failed';end if;
 r:=public.intake_website_order(current_setting('test.site1')::uuid,repeat('a',64),p);
 if r->>'error' is distinct from 'unauthorized' then raise exception 'old key accepted';end if;
 r:=public.intake_website_order(current_setting('test.site1')::uuid,repeat('d',64),p);
 if (r->>'duplicate')::boolean is distinct from true then raise exception 'rotation reset identity';end if;
 if not public.control_website_sync_connection(current_setting('test.business')::uuid,current_setting('test.site2')::uuid,'pause') then raise exception 'catalogue pause failed';end if;
 r:=public.intake_website_order(current_setting('test.site2')::uuid,repeat('b',64),p);
 if r->>'status' is distinct from 'rejected' or (r->>'duplicate')::boolean is distinct from true then raise exception 'catalogue pause affected order intake or repeat changed rejection';end if;
 if not public.configure_website_order_webhook(current_setting('test.business')::uuid,current_setting('test.site2')::uuid,current_setting('test.owner')::uuid,null) then raise exception 'disable failed';end if;
 r:=public.intake_website_order(current_setting('test.site2')::uuid,repeat('b',64),p);
 if r->>'error' is distinct from 'unauthorized' then raise exception 'disabled key accepted';end if;
 update public.website_sync_connections set status='disconnected' where id=current_setting('test.site1')::uuid;
 r:=public.intake_website_order(current_setting('test.site1')::uuid,repeat('d',64),p);
 if r->>'error' is distinct from 'unauthorized' then raise exception 'disconnected website accepted';end if;
 update public.website_sync_connections set status='active' where id=current_setting('test.site1')::uuid;
 r:=public.intake_website_order(current_setting('test.site1')::uuid,repeat('d',64),p);
 if r->>'error' is distinct from 'unauthorized' then raise exception 'reconnect reenabled old key';end if;
end $$;
select 'PASS: website intake, pending paid order, optional contacts, idempotency, membership, tenant/store identity, payment separation, local approval/events, token rotation and disconnect' as result;
rollback;
