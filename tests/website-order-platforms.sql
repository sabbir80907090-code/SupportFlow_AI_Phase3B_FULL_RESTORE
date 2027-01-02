-- Run on a disposable database after website order migrations. No persistent fixtures.
begin;
select set_config('test.owner',gen_random_uuid()::text,true),set_config('test.other',gen_random_uuid()::text,true),set_config('test.agent',gen_random_uuid()::text,true);
insert into auth.users(id) values(current_setting('test.owner')::uuid),(current_setting('test.other')::uuid),(current_setting('test.agent')::uuid);
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.owner'),true);
select set_config('test.business',public.create_business('Native order fixture')::text,true);
select set_config('request.jwt.claim.sub',current_setting('test.other'),true);
select set_config('test.otherbusiness',public.create_business('Other order fixture')::text,true);
set local role service_role;
insert into public.business_members(business_id,user_id,role) values(current_setting('test.business')::uuid,current_setting('test.agent')::uuid,'agent');
select set_config('test.site',gen_random_uuid()::text,true),set_config('test.othersite',gen_random_uuid()::text,true);
insert into public.website_sync_connections(id,business_id,website_url,created_by) values
(current_setting('test.site')::uuid,current_setting('test.business')::uuid,'https://fixture.example.test/',current_setting('test.owner')::uuid),
(current_setting('test.othersite')::uuid,current_setting('test.otherbusiness')::uuid,'https://other.example.test/',current_setting('test.other')::uuid);
select set_config('test.payload','{"externalOrderId":"123","customer":{"name":"Synthetic","phone":null,"email":null,"address":null},"items":[{"name":"Fixture","quantity":1,"unitPrice":25}],"currency":"BDT","totalAmount":25,"paymentStatus":"unknown"}',true);
do $$
declare b uuid:=current_setting('test.business')::uuid;s uuid:=current_setting('test.site')::uuid;o uuid:=current_setting('test.owner')::uuid;
 p jsonb:=current_setting('test.payload')::jsonb; encrypted text:='v1.nonce_nonce_nonce.tag_tag_tag_tag_tag.cipher_cipher_cipher';r jsonb;
begin
 if not public.configure_website_order_webhook(b,s,o,repeat('a',64)) then raise exception 'legacy setup failed';end if;
 if not exists(select 1 from public.website_order_credentials where connection_id=s and platform='custom' and signing_ciphertext is null) then raise exception 'legacy metadata wrong';end if;
 r:=public.intake_website_order(s,repeat('a',64),p);
 if r->>'status' is distinct from 'pending' then raise exception 'legacy checkout failed';end if;
 if public.configure_website_order_platform(b,s,current_setting('test.agent')::uuid,repeat('b',64),'woocommerce',encrypted) then raise exception 'agent allowed';end if;
 if public.configure_website_order_platform(b,current_setting('test.othersite')::uuid,o,repeat('b',64),'woocommerce',encrypted) then raise exception 'cross tenant allowed';end if;
 begin
  perform public.configure_website_order_platform(b,s,o,repeat('b',64),'woocommerce',null);
  raise exception 'missing native key accepted';
 exception when invalid_parameter_value then null;end;
 if not public.configure_website_order_platform(b,s,o,repeat('b',64),'woocommerce',encrypted) then raise exception 'native config failed';end if;
 if not exists(select 1 from public.website_order_credentials where connection_id=s and platform='woocommerce' and signing_ciphertext=encrypted) then raise exception 'native metadata wrong';end if;
 r:=public.intake_website_order(s,repeat('a',64),p);
 if r->>'error' is distinct from 'unauthorized' then raise exception 'old bearer survived switch';end if;
 r:=public.intake_website_order(s,repeat('b',64),p);
 if (r->>'duplicate')::boolean is distinct from true then raise exception 'switch duplicated existing order';end if;
 if not public.configure_website_order_platform(b,s,o,repeat('c',64),'shopify',encrypted) then raise exception 'shopify switch failed';end if;
 r:=public.intake_website_order(s,repeat('b',64),p);
 if r->>'error' is distinct from 'unauthorized' then raise exception 'in-flight old native hash survived switch';end if;
 if not public.configure_website_order_platform(b,s,o,repeat('d',64),'magento',null) then raise exception 'magento switch failed';end if;
 if not public.configure_website_order_platform(b,s,o,repeat('e',64),'opencart',null) then raise exception 'opencart switch failed';end if;
 if not public.configure_website_order_webhook(b,s,o,repeat('f',64)) then raise exception 'legacy switch failed';end if;
 if not exists(select 1 from public.website_order_credentials where connection_id=s and platform='custom' and signing_ciphertext is null) then raise exception 'legacy left native metadata';end if;
 if not public.configure_website_order_platform(b,s,o,null,'shopify',null) then raise exception 'disable failed';end if;
 if exists(select 1 from public.website_order_credentials where connection_id=s) then raise exception 'disable retained credential';end if;
 if not public.configure_website_order_platform(b,s,o,repeat('a',64),'shopify',encrypted) then raise exception 're-enable failed';end if;
 update public.website_sync_connections set status='disconnected' where id=s;
 if exists(select 1 from public.website_order_credentials where connection_id=s) then raise exception 'disconnect retained credential';end if;
 r:=public.intake_website_order(s,repeat('a',64),p);
 if r->>'error' is distinct from 'unauthorized' then raise exception 'disconnected intake accepted';end if;
 if (select count(*) from public.orders where website_connection_id=s)<>1 then raise exception 'order count changed';end if;
end $$;
set local role authenticated;
do $$ begin
 begin perform * from public.website_order_credentials;raise exception 'credential leaked';exception when insufficient_privilege then null;end;
 begin perform public.configure_website_order_platform(current_setting('test.business')::uuid,current_setting('test.site')::uuid,current_setting('test.owner')::uuid,null,'shopify',null);raise exception 'browser setup allowed';exception when insufficient_privilege then null;end;
end $$;
select 'PASS: native credential scope, platform switches, legacy compatibility, revocation and one pending order' as result;
rollback;
