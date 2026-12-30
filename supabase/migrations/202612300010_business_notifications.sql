-- Read-only, bounded workspace notification snapshot. Requires courier migration 009.
-- The existing phone Inbox queue, recipients, push worker and user consent are unchanged.
begin;
create index if not exists orders_pending_notification_idx on public.orders(business_id,created_at desc,id desc) where status='pending';
create index if not exists support_conversations_unanswered_notification_idx on public.support_conversations(business_id,assigned_to)
 where last_inbound_at is not null and (last_outbound_at is null or last_inbound_at>last_outbound_at);
create index if not exists support_outbox_review_notification_idx on public.support_outbox(business_id,conversation_id)
 where status='needs_review';
create index if not exists business_products_low_stock_notification_idx on public.business_products(business_id)
 where is_active and stock_quantity between 0 and 5;
create index if not exists courier_shipments_attention_notification_idx on public.courier_shipments(business_id,order_id,updated_at)
 where booking_state in ('needs_review','submitting') or tracking_state in ('failed','held','returning','returned','cancelled');

-- Manager-only drill-down; same bounded result powers the courier badge and
-- the explicit Orders filter. The normal snapshot never returns these IDs.
create function supportflow_private.business_courier_attention_ids(p_business_id uuid)
returns uuid[] language plpgsql stable security definer set search_path='' as $$
declare v_ids uuid[];
begin
 if auth.uid() is null or not exists(select 1 from public.business_members m
  where m.business_id=p_business_id and m.user_id=auth.uid() and m.role in ('owner','admin')) then
  raise exception 'Owner or admin access required' using errcode='42501';
 end if;
 -- One shipment per (business_id,order_id) is enforced by migration 009.
 select coalesce(array_agg(deliveries.order_id order by deliveries.order_id),'{}'::uuid[]) into v_ids
  from (select s.order_id from public.courier_shipments s
   join public.orders o on o.id=s.order_id and o.business_id=s.business_id
   where s.business_id=p_business_id and o.status not in ('rejected','cancelled')
    and (s.booking_state='needs_review' or (s.booking_state='submitting' and s.updated_at<statement_timestamp()-interval '2 minutes')
     or s.tracking_state in ('failed','held','returning','returned','cancelled')) order by s.order_id limit 100) deliveries;
 return v_ids;
end $$;
revoke all on function supportflow_private.business_courier_attention_ids(uuid) from public,anon;
grant execute on function supportflow_private.business_courier_attention_ids(uuid) to authenticated;
create function public.business_courier_attention_ids(p_business_id uuid)
returns uuid[] language sql stable security invoker set search_path='' as $$
 select supportflow_private.business_courier_attention_ids(p_business_id)
$$;
revoke all on function public.business_courier_attention_ids(uuid) from public,anon;
grant execute on function public.business_courier_attention_ids(uuid) to authenticated;

create function supportflow_private.business_notification_snapshot(p_business_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_uid uuid:=auth.uid();v_role text;
 v_pending integer;v_pending_revision text;v_unanswered integer;v_message_delivery integer;v_failed integer:=0;v_low_stock integer;
begin
 -- Derive role from the current authenticated membership, never from the UI.
 select m.role into v_role from public.business_members m where m.business_id=p_business_id and m.user_id=v_uid;
 if v_uid is null or v_role is null or v_role not in ('owner','admin','agent') then
  raise exception 'Workspace access required' using errcode='42501';
 end if;
 -- A cap of 100 (rendered as 99+) bounds work and preserves the privacy-safe
 -- aggregate even for very busy workspaces. No row IDs or personal data returned.
 select count(*),encode(sha256(convert_to(coalesce(string_agg(pending.id::text,',' order by pending.created_at desc,pending.id desc),''),'UTF8')),'hex')
  into v_pending,v_pending_revision from (select o.id,o.created_at from public.orders o
    where o.business_id=p_business_id and o.status='pending' order by o.created_at desc,o.id desc limit 100) pending;
 -- Same confirmed message timestamps as Inbox priority (not unread receipts).
 -- A queued or unconfirmed outgoing reply does not satisfy last_outbound_at.
 select count(*) into v_unanswered from (select 1 from public.support_conversations c
  where c.business_id=p_business_id and c.last_inbound_at is not null
   and (c.last_outbound_at is null or c.last_inbound_at>c.last_outbound_at)
   and (v_role in ('owner','admin') or c.assigned_to is null or c.assigned_to=v_uid) limit 100) waiting;
 select count(*) into v_message_delivery from (select 1 from public.support_outbox q
  join public.support_conversations c on c.id=q.conversation_id and c.business_id=q.business_id
  where q.business_id=p_business_id and q.status='needs_review'
   and (v_role in ('owner','admin') or c.assigned_to is null or c.assigned_to=v_uid) limit 100) uncertain;
 -- Courier records are manager-only. The aggregate never grants agents access
 -- to this service-only table, and does not expose tracking IDs or addresses.
 if v_role in ('owner','admin') then
  v_failed:=cardinality(supportflow_private.business_courier_attention_ids(p_business_id));
 end if;
 select count(*) into v_low_stock from (select 1 from public.business_products p
  where p.business_id=p_business_id and p.is_active and p.stock_quantity between 0 and 5 limit 100) low;
 return jsonb_build_object('pending_orders',v_pending,'unanswered_chats',v_unanswered,'message_delivery_checks',v_message_delivery,
  'failed_deliveries',v_failed,'low_stock',v_low_stock,'pending_revision',v_pending_revision);
end $$;
revoke all on function supportflow_private.business_notification_snapshot(uuid) from public,anon;
grant execute on function supportflow_private.business_notification_snapshot(uuid) to authenticated;
create function public.business_notification_snapshot(p_business_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select supportflow_private.business_notification_snapshot(p_business_id)
$$;
revoke all on function public.business_notification_snapshot(uuid) from public,anon;
grant execute on function public.business_notification_snapshot(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
