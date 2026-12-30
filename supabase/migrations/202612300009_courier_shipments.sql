-- Requires phase 1 orders/ledger migration 008. No provider calls happen in SQL.
begin;
create table public.courier_shipments (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null,
 order_id uuid not null,
 provider text not null check(provider in ('redx','pathao','steadfast')),
 mode text not null check(mode in ('api','manual')),
 booking_state text not null check(booking_state in ('submitting','booked','needs_review','manual')),
 tracking_state text not null default 'unknown' check(tracking_state in ('booked','pickup_pending','in_transit','held','returning','returned','delivered','failed','cancelled','unknown')),
 merchant_invoice_id text not null unique check(merchant_invoice_id~'^[A-Za-z0-9_-]{1,100}$'),
 tracking_id text check(tracking_id~'^[A-Za-z0-9_-]{1,100}$'),
 provider_status text check(length(provider_status)<=100),
 cod_amount numeric(14,2) check(cod_amount between 0 and 1000000),
 declared_value numeric(14,2) check(declared_value between 0 and 1000000),
 weight_grams integer check(weight_grams between 1 and 30000),
 delivery_area_id integer, pickup_store_id integer,
 estimated_delivery_charge numeric(14,2), estimated_cod_charge numeric(14,2), actual_charge numeric(14,2),
 recipient_name text,recipient_phone text,recipient_address text,
 booked_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),last_checked_at timestamptz,
 foreign key(business_id,order_id) references public.orders(business_id,id) on delete cascade,
 unique(business_id,order_id),
 check((mode='api' and provider='redx' and booking_state in ('submitting','booked','needs_review')
  and cod_amount is not null and declared_value is not null and weight_grams is not null and delivery_area_id is not null and delivery_area_id>0 and pickup_store_id is not null and pickup_store_id>0
  and recipient_name is not null and recipient_phone is not null and recipient_address is not null)
  or (mode='manual' and booking_state='manual')),
 check((booking_state in ('booked','manual') and tracking_id is not null) or (booking_state in ('submitting','needs_review') and tracking_id is null))
);
create index courier_shipments_business_status_idx on public.courier_shipments(business_id,booking_state,tracking_state,updated_at desc);
create unique index courier_shipments_tracking_unique on public.courier_shipments(business_id,provider,tracking_id) where tracking_id is not null;
alter table public.courier_shipments enable row level security;
revoke all on public.courier_shipments from public,anon,authenticated;
grant select,insert,update on public.courier_shipments to service_role;

-- A submitted/possibly submitted API parcel has immutable COD instructions.
-- Changing the local payment method cannot change what REDX will collect.
create function supportflow_private.prevent_booked_courier_method_change()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.local_payment_method is distinct from old.local_payment_method and exists(
  select 1 from public.courier_shipments where business_id=old.business_id and order_id=old.id and mode='api'
 ) then raise exception 'Courier booking already submitted; changing payment method does not change courier COD. Reconcile externally.' using errcode='23514';end if;
 return new;
end $$;
revoke all on function supportflow_private.prevent_booked_courier_method_change() from public,anon,authenticated;
create trigger prevent_booked_courier_method_change before update of local_payment_method on public.orders for each row execute function supportflow_private.prevent_booked_courier_method_change();

-- Service route validates the signed review/quote and decrypts credentials.
-- SQL independently rechecks membership, exact order, payment ledger and
-- connection version; unique reservation before external call prevents retries.
create function public.reserve_courier_shipment(p_business_id uuid,p_order_id uuid,p_actor uuid,p_connection_updated_at timestamptz,p_review jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare ord public.orders; ship public.courier_shipments; sid uuid; paid numeric; cod numeric; declared numeric; weight integer; area integer; store integer; estimated_delivery numeric; estimated_cod numeric; name text; phone text; address text;
begin
 perform 1 from public.business_members where business_id=p_business_id and user_id=p_actor and role in ('owner','admin') for share;
 if not found then return jsonb_build_object('error','unauthorized');end if;
 select * into ord from public.orders where business_id=p_business_id and id=p_order_id for update;
 if not found then return jsonb_build_object('error','not_found');end if;
 if ord.status<>'confirmed' or ord.currency<>'BDT' or ord.total_amount is null or ord.total_amount::text='NaN' or ord.fulfillment_status not in ('not_started','packing') then return jsonb_build_object('error','ineligible');end if;
 if exists(select 1 from public.courier_shipments where business_id=p_business_id and order_id=p_order_id) then return jsonb_build_object('error','exists');end if;
 perform 1 from public.courier_connections where business_id=p_business_id and provider='redx' and updated_at=p_connection_updated_at for share;
 if not found then return jsonb_build_object('error','connection_changed');end if;
 if jsonb_typeof(p_review) is distinct from 'object' then raise exception 'Invalid review' using errcode='22023';end if;
 if (p_review-array['recipientName','recipientPhone','recipientAddress','deliveryAreaId','pickupStoreId','weightGrams','codAmount','declaredValue','estimatedDeliveryCharge','estimatedCodCharge','expectedTotal','expectedMethod','expectedSourcePayment','expectedFulfillment'])<>'{}'::jsonb then raise exception 'Invalid review' using errcode='22023';end if;
 if jsonb_typeof(p_review->'recipientName') is distinct from 'string' or jsonb_typeof(p_review->'recipientPhone') is distinct from 'string' or jsonb_typeof(p_review->'recipientAddress') is distinct from 'string' or
  jsonb_typeof(p_review->'codAmount') is distinct from 'number' or jsonb_typeof(p_review->'declaredValue') is distinct from 'number' or jsonb_typeof(p_review->'weightGrams') is distinct from 'number' or
  jsonb_typeof(p_review->'deliveryAreaId') is distinct from 'number' or jsonb_typeof(p_review->'pickupStoreId') is distinct from 'number' or jsonb_typeof(p_review->'estimatedDeliveryCharge') is distinct from 'number' or jsonb_typeof(p_review->'estimatedCodCharge') is distinct from 'number' or jsonb_typeof(p_review->'expectedTotal') is distinct from 'number'
 then raise exception 'Invalid review' using errcode='22023';end if;
 if ord.total_amount is distinct from (p_review->>'expectedTotal')::numeric or ord.local_payment_method is distinct from p_review->>'expectedMethod' or ord.payment_status is distinct from p_review->>'expectedSourcePayment' or ord.fulfillment_status is distinct from p_review->>'expectedFulfillment' then return jsonb_build_object('error','order_changed');end if;
 name:=p_review->>'recipientName';phone:=p_review->>'recipientPhone';address:=p_review->>'recipientAddress';cod:=(p_review->>'codAmount')::numeric;declared:=(p_review->>'declaredValue')::numeric;
 estimated_delivery:=(p_review->>'estimatedDeliveryCharge')::numeric;estimated_cod:=(p_review->>'estimatedCodCharge')::numeric;
 if (p_review->>'weightGrams')::numeric<>trunc((p_review->>'weightGrams')::numeric) or (p_review->>'deliveryAreaId')::numeric<>trunc((p_review->>'deliveryAreaId')::numeric) or (p_review->>'pickupStoreId')::numeric<>trunc((p_review->>'pickupStoreId')::numeric) then raise exception 'Invalid parcel fields' using errcode='22023';end if;
 weight:=(p_review->>'weightGrams')::integer;area:=(p_review->>'deliveryAreaId')::integer;store:=(p_review->>'pickupStoreId')::integer;
 if length(btrim(name)) not between 1 and 160 or phone!~'^01[3-9][0-9]{8}$' or length(btrim(address)) not between 5 and 1000 or cod not between 0 and 1000000 or cod<>round(cod,2) or declared not between 0 and 1000000 or declared<>round(declared,2) or weight not between 1 and 30000 or area<1 or store<1 or estimated_delivery not between 0 and 1000000 or estimated_cod not between 0 and 1000000 then raise exception 'Invalid parcel fields' using errcode='22023';end if;
 -- Payment events and this reservation serialize on the exact order row.
 select coalesce(sum(case when event_type in ('received','cod_collected') then amount when event_type='refund' then -amount else 0 end),0) into paid from public.order_payment_events where business_id=p_business_id and order_id=p_order_id;
 if cod>least(ord.total_amount,greatest(ord.total_amount-paid,0)) or (cod>0 and (ord.local_payment_method<>'cod' or ord.payment_status='paid')) then return jsonb_build_object('error','cod_ineligible');end if;
 sid:=gen_random_uuid();
 insert into public.courier_shipments(id,business_id,order_id,provider,mode,booking_state,merchant_invoice_id,cod_amount,declared_value,weight_grams,delivery_area_id,pickup_store_id,estimated_delivery_charge,estimated_cod_charge,recipient_name,recipient_phone,recipient_address,booked_by)
 values(sid,p_business_id,p_order_id,'redx','api','submitting','BC-'||replace(sid::text,'-',''),cod,declared,weight,area,store,estimated_delivery,estimated_cod,name,phone,btrim(address),p_actor) returning * into ship;
 return jsonb_build_object('id',ship.id,'merchantInvoiceId',ship.merchant_invoice_id);
end $$;
revoke all on function public.reserve_courier_shipment(uuid,uuid,uuid,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.reserve_courier_shipment(uuid,uuid,uuid,timestamptz,jsonb) to service_role;

-- Finish the reserved call exactly once, even if a merchant's membership changes
-- while the request is in flight. No order/payment state is changed.
create function public.finish_courier_booking(p_business_id uuid,p_shipment_id uuid,p_tracking_id text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_tracking_id is not null and p_tracking_id!~'^[A-Za-z0-9_-]{1,100}$' then raise exception 'Invalid tracking ID' using errcode='22023';end if;
 update public.courier_shipments set booking_state=case when p_tracking_id is null then 'needs_review' else 'booked' end,tracking_state=case when p_tracking_id is null then 'unknown' else 'booked' end,tracking_id=p_tracking_id,updated_at=now()
 where id=p_shipment_id and business_id=p_business_id and mode='api' and booking_state='submitting';
 return found;
end $$;
revoke all on function public.finish_courier_booking(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.finish_courier_booking(uuid,uuid,text) to service_role;

create function public.register_manual_courier_shipment(p_business_id uuid,p_order_id uuid,p_actor uuid,p_provider text,p_tracking_id text,p_tracking_state text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare ord public.orders; sid uuid;
begin
 perform 1 from public.business_members where business_id=p_business_id and user_id=p_actor and role in('owner','admin') for share;
 if not found then return jsonb_build_object('error','unauthorized');end if;
 select * into ord from public.orders where business_id=p_business_id and id=p_order_id for update;
 if not found or ord.status<>'confirmed' then return jsonb_build_object('error','ineligible');end if;
 if exists(select 1 from public.courier_shipments where business_id=p_business_id and order_id=p_order_id) then return jsonb_build_object('error','exists');end if;
 if p_provider is null or p_provider not in ('redx','pathao','steadfast') or p_tracking_id is null or p_tracking_id!~'^[A-Za-z0-9_-]{1,100}$' or p_tracking_state is null or p_tracking_state not in ('booked','pickup_pending','in_transit','held','returning','returned','delivered','failed','cancelled','unknown') then raise exception 'Invalid manual shipment' using errcode='22023';end if;
 sid:=gen_random_uuid();insert into public.courier_shipments(id,business_id,order_id,provider,mode,booking_state,tracking_state,merchant_invoice_id,tracking_id,booked_by)
 values(sid,p_business_id,p_order_id,p_provider,'manual','manual',p_tracking_state,'BC-'||replace(sid::text,'-',''),p_tracking_id,p_actor);
 return jsonb_build_object('id',sid);
end $$;
revoke all on function public.register_manual_courier_shipment(uuid,uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.register_manual_courier_shipment(uuid,uuid,uuid,text,text,text) to service_role;
notify pgrst,'reload schema';
commit;
