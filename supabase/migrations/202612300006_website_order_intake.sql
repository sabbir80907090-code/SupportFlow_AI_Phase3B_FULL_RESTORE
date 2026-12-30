-- Inbound checkout orders for an existing website connection. No outbound integration.
begin;

alter table public.website_sync_connections add constraint website_sync_connections_business_id_unique unique(business_id,id);
create table public.website_order_credentials (
 business_id uuid not null,
 connection_id uuid primary key,
 token_hash text not null unique check(token_hash ~ '^[0-9a-f]{64}$'),
 updated_at timestamptz not null default now(),
 foreign key(business_id,connection_id) references public.website_sync_connections(business_id,id) on delete cascade
);
alter table public.website_order_credentials enable row level security;
revoke all on public.website_order_credentials from public,anon,authenticated;
grant select,insert,update,delete on public.website_order_credentials to service_role;

alter table public.orders
 add column website_connection_id uuid,
 add column external_order_id text,
 add column payment_status text,
 add column website_order_items jsonb,
 add constraint orders_website_connection_fk foreign key(business_id,website_connection_id)
  references public.website_sync_connections(business_id,id),
 add constraint orders_website_checkout_shape check(
  (website_connection_id is null and external_order_id is null and payment_status is null and website_order_items is null) or
  (website_connection_id is not null and source_channel is not null and source_channel='website'
   and external_sender_id is null and external_order_id is not null and length(btrim(external_order_id)) between 1 and 200
   and payment_status is not null and payment_status in('unknown','unpaid','pending','authorized','paid','partially_paid','failed','refunded','partially_refunded')
   and website_order_items is not null and jsonb_typeof(website_order_items)='array' and total_amount is not null)
 );
create unique index orders_website_checkout_unique on public.orders(business_id,website_connection_id,external_order_id)
 where website_connection_id is not null;
create index orders_website_checkout_pending on public.orders(business_id,created_at desc)
 where website_connection_id is not null and status='pending';

-- Disconnecting a website revokes its webhook key. Pausing catalogue sync only
-- pauses catalogue polling, not order intake. Reconnect requires a new key.
create function supportflow_private.revoke_disconnected_website_order_key() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if new.status='disconnected' and old.status is distinct from new.status then
  delete from public.website_order_credentials where business_id=new.business_id and connection_id=new.id;
 end if;
 return new;
end $$;
revoke all on function supportflow_private.revoke_disconnected_website_order_key() from public,anon,authenticated;
create trigger revoke_disconnected_website_order_key after update of status on public.website_sync_connections
 for each row execute function supportflow_private.revoke_disconnected_website_order_key();

-- Service-only after server session verification. Recheck exact membership and
-- website ownership inside the transaction; lock the site to serialize rotations,
-- disconnection and ingestion. A NULL hash disables order intake.
create function public.configure_website_order_webhook(p_business_id uuid,p_connection_id uuid,p_actor_id uuid,p_token_hash text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare site public.website_sync_connections;
begin
 if p_token_hash is not null and p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid credential' using errcode='22023';end if;
 perform 1 from public.business_members where business_id=p_business_id and user_id=p_actor_id and role in('owner','admin') for share;
 if not found then return false;end if;
 select * into site from public.website_sync_connections where business_id=p_business_id and id=p_connection_id for update;
 if not found or site.status='disconnected' then return false;end if;
 if p_token_hash is null then
  delete from public.website_order_credentials where business_id=p_business_id and connection_id=p_connection_id;
 else
  insert into public.website_order_credentials(business_id,connection_id,token_hash)
  values(p_business_id,p_connection_id,p_token_hash)
  on conflict(connection_id) do update set token_hash=excluded.token_hash,updated_at=now()
   where website_order_credentials.business_id=excluded.business_id;
 end if;
 return true;
end $$;
revoke all on function public.configure_website_order_webhook(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.configure_website_order_webhook(uuid,uuid,uuid,text) to service_role;

-- Public-facing server route hashes the high-entropy bearer token; SQL accepts
-- only the connection ID and hash, never an asserted tenant from the payload.
create function public.intake_website_order(p_connection_id uuid,p_token_hash text,p_input jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 site public.website_sync_connections;
 ord public.orders;
 person jsonb; line_item jsonb; items jsonb; customer uuid;
 ext text; person_name text; phone text; email text; address text;
 order_currency text; payment text; total numeric; unit_price numeric; qty numeric;
 details text:=''; item_name text;
begin
 -- Indexed credential check before acquiring locks; then recheck after locking
 -- to prevent accepting a rotated/revoked key from a concurrent request.
 if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' or not exists(
  select 1 from public.website_order_credentials where connection_id=p_connection_id and token_hash=p_token_hash
 ) then return jsonb_build_object('error','unauthorized'); end if;
 select * into site from public.website_sync_connections where id=p_connection_id for update;
 if not found or site.status='disconnected' or not exists(
  select 1 from public.website_order_credentials where business_id=site.business_id and connection_id=site.id and token_hash=p_token_hash
 ) then return jsonb_build_object('error','unauthorized'); end if;

 if jsonb_typeof(p_input) is distinct from 'object' or length(p_input::text)>32000 then raise exception 'Invalid order payload' using errcode='22023';end if;
 if (p_input - array['externalOrderId','customer','items','currency','totalAmount','paymentStatus'])<>'{}'::jsonb
  or jsonb_typeof(p_input->'externalOrderId') is distinct from 'string'
  or jsonb_typeof(p_input->'currency') is distinct from 'string'
  or jsonb_typeof(p_input->'totalAmount') is distinct from 'number'
  or jsonb_typeof(p_input->'paymentStatus') is distinct from 'string'
  or jsonb_typeof(p_input->'customer') is distinct from 'object'
  or jsonb_typeof(p_input->'items') is distinct from 'array'
 then raise exception 'Invalid order payload' using errcode='22023';end if;
 ext:=p_input->>'externalOrderId'; order_currency:=p_input->>'currency'; payment:=p_input->>'paymentStatus'; total:=(p_input->>'totalAmount')::numeric;
 if length(ext) not between 1 and 200 or ext<>btrim(ext) or ext~'[[:cntrl:]]' or
  order_currency!~'^[A-Z]{3}$' or payment not in('unknown','unpaid','pending','authorized','paid','partially_paid','failed','refunded','partially_refunded')
  or total<0 or total>999999999999.99 or total<>round(total,2)
 then raise exception 'Invalid order values' using errcode='22023';end if;
 person:=p_input->'customer';
 if (person - array['name','phone','email','address'])<>'{}'::jsonb
  or jsonb_typeof(person->'name') is distinct from 'string'
  or coalesce(jsonb_typeof(person->'phone'),'null') not in('null','string')
  or coalesce(jsonb_typeof(person->'email'),'null') not in('null','string')
  or coalesce(jsonb_typeof(person->'address'),'null') not in('null','string')
 then raise exception 'Invalid contact payload' using errcode='22023';end if;
 person_name:=person->>'name'; phone:=person->>'phone'; email:=person->>'email'; address:=person->>'address';
 if length(btrim(person_name)) not between 1 and 160 or person_name<>btrim(person_name) or person_name~'[[:cntrl:]]' or
  (phone is not null and phone!~'^\+?[0-9]{7,15}$') or
  (email is not null and (length(email)>254 or email!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')) or
  (address is not null and length(btrim(address)) not between 1 and 1000)
 then raise exception 'Invalid customer values' using errcode='22023';end if;
 items:=p_input->'items';
 if jsonb_array_length(items) not between 1 and 20 then raise exception 'Item count out of range' using errcode='22023';end if;
 for line_item in select value from jsonb_array_elements(items) loop
  if jsonb_typeof(line_item) is distinct from 'object' then raise exception 'Invalid item' using errcode='22023';end if;
  if (line_item-array['name','quantity','unitPrice','sku'])<>'{}'::jsonb
   or jsonb_typeof(line_item->'name') is distinct from 'string'
   or jsonb_typeof(line_item->'quantity') is distinct from 'number'
   or jsonb_typeof(line_item->'unitPrice') is distinct from 'number'
   or coalesce(jsonb_typeof(line_item->'sku'),'null') not in('null','string')
  then raise exception 'Invalid item payload' using errcode='22023';end if;
  item_name:=line_item->>'name';qty:=(line_item->>'quantity')::numeric;unit_price:=(line_item->>'unitPrice')::numeric;
  if length(btrim(item_name)) not between 1 and 100 or item_name<>btrim(item_name) or item_name~'[[:cntrl:]]'
   or qty not between 1 and 10000 or qty<>trunc(qty) or unit_price<0 or unit_price>999999999999.99 or unit_price<>round(unit_price,2)
   or (line_item->>'sku' is not null and (length(btrim(line_item->>'sku')) not between 1 and 80 or line_item->>'sku'~'[[:cntrl:]]'))
  then raise exception 'Invalid item values' using errcode='22023';end if;
  details:=details||case when details='' then '' else E'\n' end||format('%s × %s · %s %s each',item_name,qty::integer,order_currency,unit_price::numeric(14,2));
 end loop;
 if length(details)>4000 then raise exception 'Order details too long' using errcode='22023';end if;

 select * into ord from public.orders where business_id=site.business_id and website_connection_id=site.id and external_order_id=ext;
 if found then
  -- Identical retry returns the original local order and current approval state.
  -- An altered payload (including changed payment status) cannot update it.
  if (ord.delivery_name,ord.delivery_phone,ord.delivery_email,ord.delivery_address,ord.currency,ord.total_amount,ord.payment_status,ord.website_order_items)
    is distinct from (person_name,phone,email,address,order_currency,total,payment,items) then
   return jsonb_build_object('error','conflict');
  end if;
  return jsonb_build_object('orderId',ord.order_number,'status',ord.status,'duplicate',true);
 end if;
 insert into public.customers(business_id,name,phone,email,source_channel)
 values(site.business_id,person_name,phone,email,'website') returning id into customer;
 -- Explicitly pending, even when source reports paid. The normal order_events
 -- trigger records the pending event. No conversation, message or outbox rows.
 insert into public.orders(business_id,customer_id,product_details,total_amount,currency,status,source_channel,
  delivery_name,delivery_phone,delivery_email,delivery_address,website_connection_id,external_order_id,payment_status,website_order_items)
 values(site.business_id,customer,details,total,order_currency,'pending','website',person_name,phone,email,address,site.id,ext,payment,items)
 returning * into ord;
 return jsonb_build_object('orderId',ord.order_number,'status',ord.status,'duplicate',false);
end $$;
revoke all on function public.intake_website_order(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.intake_website_order(uuid,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
