-- Local fulfillment and accounting are separate from approval and website-reported payment.
-- Additive migration: no old order is inferred to be shipped, delivered, paid or refunded.
begin;
alter table public.orders
 add constraint orders_business_order_unique unique(business_id,id),
 add column fulfillment_status text not null default 'not_started' check(fulfillment_status in ('not_started','packing','shipped','delivered','returned','cancelled')),
 add column local_payment_method text not null default 'unknown' check(local_payment_method in ('unknown','prepaid','cod')),
 add column local_payment_state text not null default 'not_recorded' check(local_payment_state in ('not_recorded','unpaid','partially_paid','paid','partially_refunded','refunded'));
create table public.order_fulfillment_events(
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null, order_id uuid not null,
 from_status text not null check(from_status in ('not_started','packing','shipped','delivered','returned','cancelled')),
 to_status text not null check(to_status in ('not_started','packing','shipped','delivered','returned','cancelled')),
 actor_id uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 foreign key(business_id,order_id) references public.orders(business_id,id) on delete cascade
);
create table public.order_payment_events(
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null,order_id uuid not null,request_id uuid not null,
 event_type text not null check(event_type in ('received','cod_collected','cod_remitted','cod_fee','refund')),
 amount numeric(14,2) not null check(amount>0 and amount<>'NaN'::numeric),
 currency text not null check(currency~'^[A-Z]{3}$'),
 actor_id uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 unique(business_id,request_id),
 foreign key(business_id,order_id) references public.orders(business_id,id) on delete cascade
);
create index order_fulfillment_event_order_idx on public.order_fulfillment_events(business_id,order_id,created_at desc);
create index order_payment_event_order_idx on public.order_payment_events(business_id,order_id,created_at desc);
alter table public.order_fulfillment_events enable row level security;
alter table public.order_payment_events enable row level security;
revoke all on public.order_fulfillment_events,public.order_payment_events from public,anon,authenticated;
grant select on public.order_fulfillment_events,public.order_payment_events to authenticated;
grant select,insert on public.order_fulfillment_events,public.order_payment_events to service_role;
create policy fulfillment_events_owner_admin_read on public.order_fulfillment_events for select to authenticated using(exists(select 1 from public.business_members m where m.business_id=order_fulfillment_events.business_id and m.user_id=(select auth.uid()) and m.role in ('owner','admin')));
create policy payment_events_owner_admin_read on public.order_payment_events for select to authenticated using(exists(select 1 from public.business_members m where m.business_id=order_payment_events.business_id and m.user_id=(select auth.uid()) and m.role in ('owner','admin')));

-- All mutations lock the same order row, serializing payment records, fulfillment
-- changes and courier reservations. Browser roles cannot directly update these columns.
create function supportflow_private.lock_operated_order(p_business_id uuid,p_order_id uuid)
returns public.orders language plpgsql security definer set search_path='' as $$
declare ord public.orders;
begin
 if auth.uid() is null or not exists(select 1 from public.business_members m where m.business_id=p_business_id and m.user_id=auth.uid() and m.role in ('owner','admin')) then raise exception 'Owner or admin access required' using errcode='42501';end if;
 select * into ord from public.orders where business_id=p_business_id and id=p_order_id for update;
 if not found then raise exception 'Order not found or not authorized' using errcode='42501';end if;
 return ord;
end $$;
revoke all on function supportflow_private.lock_operated_order(uuid,uuid) from public,anon,authenticated;

create function supportflow_private.payment_totals(p_business_id uuid,p_order_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('received',coalesce(sum(amount) filter(where event_type='received'),0),
  'codCollected',coalesce(sum(amount) filter(where event_type='cod_collected'),0),
  'codRemitted',coalesce(sum(amount) filter(where event_type='cod_remitted'),0),
  'codFee',coalesce(sum(amount) filter(where event_type='cod_fee'),0),
  'refunded',coalesce(sum(amount) filter(where event_type='refund'),0))
 from public.order_payment_events where business_id=p_business_id and order_id=p_order_id;
$$;
revoke all on function supportflow_private.payment_totals(uuid,uuid) from public,anon,authenticated;

create function public.set_order_fulfillment(p_business_id uuid,p_order_id uuid,p_status text,p_expected_status text)
returns void language plpgsql security definer set search_path='' as $$
declare ord public.orders;
begin
 ord:=supportflow_private.lock_operated_order(p_business_id,p_order_id);
 if ord.status<>'confirmed' then raise exception 'Confirm the order first' using errcode='23514';end if;
 if p_status is null or p_expected_status is null then raise exception 'Invalid stage' using errcode='23514';end if;
 if ord.fulfillment_status=p_status then return;end if;
 if ord.fulfillment_status<>p_expected_status then raise exception 'Order stage changed; refresh and try again' using errcode='23514';end if;
 if not ((ord.fulfillment_status='not_started' and p_status in ('packing','cancelled')) or
  (ord.fulfillment_status='packing' and p_status in ('shipped','cancelled')) or
  (ord.fulfillment_status='shipped' and p_status in ('delivered','returned')) or
  (ord.fulfillment_status='delivered' and p_status='returned')) then raise exception 'Invalid stage transition' using errcode='23514';end if;
 update public.orders set fulfillment_status=p_status where business_id=p_business_id and id=p_order_id;
 insert into public.order_fulfillment_events(business_id,order_id,from_status,to_status,actor_id)
 values(p_business_id,p_order_id,ord.fulfillment_status,p_status,auth.uid());
end $$;
revoke all on function public.set_order_fulfillment(uuid,uuid,text,text) from public,anon;
grant execute on function public.set_order_fulfillment(uuid,uuid,text,text) to authenticated;

create function public.set_order_payment_method(p_business_id uuid,p_order_id uuid,p_method text)
returns void language plpgsql security definer set search_path='' as $$
declare ord public.orders;
begin
 ord:=supportflow_private.lock_operated_order(p_business_id,p_order_id);
 if p_method is null or p_method not in ('unknown','prepaid','cod') then raise exception 'Invalid payment method' using errcode='23514';end if;
 if ord.local_payment_method=p_method then return;end if;
 if ord.status not in ('pending','confirmed') or ord.fulfillment_status in ('returned','cancelled') then raise exception 'Payment setup is closed for this order' using errcode='23514';end if;
 if exists(select 1 from public.order_payment_events where business_id=p_business_id and order_id=p_order_id) then raise exception 'Payment method cannot change after recording a payment' using errcode='23514';end if;
 update public.orders set local_payment_method=p_method,local_payment_state=case when p_method='unknown' then 'not_recorded' else 'unpaid' end where business_id=p_business_id and id=p_order_id;
end $$;
revoke all on function public.set_order_payment_method(uuid,uuid,text) from public,anon;
grant execute on function public.set_order_payment_method(uuid,uuid,text) to authenticated;

create function public.record_order_payment(p_business_id uuid,p_order_id uuid,p_request_id uuid,p_event_type text,p_amount numeric)
returns jsonb language plpgsql security definer set search_path='' as $$
declare ord public.orders; prior public.order_payment_events; totals jsonb; r numeric;c numeric;m numeric;fee numeric;f numeric;paid numeric;v_state text;
begin
 ord:=supportflow_private.lock_operated_order(p_business_id,p_order_id);
 if p_request_id is null or p_event_type is null or p_event_type not in ('received','cod_collected','cod_remitted','cod_fee','refund') or
 p_amount is null or p_amount::text in ('NaN','Infinity','-Infinity') or p_amount<=0 or p_amount<>round(p_amount,2) or p_amount>999999999999.99
 then raise exception 'Invalid payment record' using errcode='23514';end if;
 select * into prior from public.order_payment_events where business_id=p_business_id and request_id=p_request_id;
 if found then
  if prior.order_id<>p_order_id or prior.event_type<>p_event_type or prior.amount<>p_amount then raise exception 'Payment request conflicts with an earlier entry' using errcode='23505';end if;
  return jsonb_build_object('duplicate',true,'state',ord.local_payment_state);
 end if;
 if ord.total_amount is null or ord.total_amount<0 or ord.total_amount::text='NaN' or ord.local_payment_method='unknown' then raise exception 'Set payment method and order total first' using errcode='23514';end if;
 if p_event_type in ('received','cod_collected') and (ord.status not in ('pending','confirmed') or ord.fulfillment_status in ('returned','cancelled')) then raise exception 'Do not record new collections on a closed order' using errcode='23514';end if;
 if p_event_type in ('cod_collected','cod_remitted','cod_fee') and ord.local_payment_method<>'cod' then raise exception 'Choose COD before recording courier money' using errcode='23514';end if;
 totals:=supportflow_private.payment_totals(p_business_id,p_order_id);
 r:=(totals->>'received')::numeric;c:=(totals->>'codCollected')::numeric;m:=(totals->>'codRemitted')::numeric;fee:=(totals->>'codFee')::numeric;f:=(totals->>'refunded')::numeric;
 case p_event_type
  when 'received' then r:=r+p_amount;
  when 'cod_collected' then c:=c+p_amount;
  when 'cod_remitted' then m:=m+p_amount;
  when 'cod_fee' then fee:=fee+p_amount;
  when 'refund' then f:=f+p_amount;
 end case;
 paid:=r+c-f;
 if paid>ord.total_amount or paid<0 or m+fee>c or f>r+m then raise exception 'Amount exceeds the remaining payment, collected COD or refundable balance' using errcode='23514';end if;
 v_state:=case when f>0 and paid=0 then 'refunded' when f>0 and paid<ord.total_amount then 'partially_refunded'
 when paid=0 then 'unpaid' when paid=ord.total_amount then 'paid' else 'partially_paid' end;
 insert into public.order_payment_events(business_id,order_id,request_id,event_type,amount,currency,actor_id)
 values(p_business_id,p_order_id,p_request_id,p_event_type,p_amount,ord.currency,auth.uid());
 update public.orders set local_payment_state=v_state where business_id=p_business_id and id=p_order_id;
 return jsonb_build_object('duplicate',false,'state',v_state);
end $$;
revoke all on function public.record_order_payment(uuid,uuid,uuid,text,numeric) from public,anon;
grant execute on function public.record_order_payment(uuid,uuid,uuid,text,numeric) to authenticated;

create function public.get_order_payment_summary(p_business_id uuid,p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare ord public.orders;totals jsonb;r numeric;c numeric;m numeric;fee numeric;f numeric;history jsonb;stages jsonb;
begin
 if auth.uid() is null or not exists(select 1 from public.business_members where business_id=p_business_id and user_id=auth.uid() and role in ('owner','admin')) then raise exception 'Owner or admin access required' using errcode='42501';end if;
 select * into ord from public.orders where business_id=p_business_id and id=p_order_id;
 if not found then raise exception 'Order not found or not authorized' using errcode='42501';end if;
 totals:=supportflow_private.payment_totals(p_business_id,p_order_id);
 r:=(totals->>'received')::numeric;c:=(totals->>'codCollected')::numeric;m:=(totals->>'codRemitted')::numeric;fee:=(totals->>'codFee')::numeric;f:=(totals->>'refunded')::numeric;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id desc),'[]'::jsonb) into history from
 (select id,event_type,amount,created_at from public.order_payment_events where business_id=p_business_id and order_id=p_order_id order by created_at desc,id desc limit 30)x;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id desc),'[]'::jsonb) into stages from
 (select id,from_status,to_status,created_at from public.order_fulfillment_events where business_id=p_business_id and order_id=p_order_id order by created_at desc,id desc limit 20)x;
 return totals||jsonb_build_object('state',ord.local_payment_state,'method',ord.local_payment_method,'total',ord.total_amount,
 'currency',ord.currency,'outstanding',case when ord.total_amount is not null then greatest(ord.total_amount-(r+c-f),0) else null end,
 'courierDue',c-m-fee,'receivedByBusiness',r+m-f,'netCustomerPaid',r+c-f,'events',history,'stages',stages);
end $$;
revoke all on function public.get_order_payment_summary(uuid,uuid) from public,anon;
grant execute on function public.get_order_payment_summary(uuid,uuid) to authenticated;

commit;
