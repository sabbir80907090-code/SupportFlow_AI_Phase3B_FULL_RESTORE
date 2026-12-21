-- Pending migration: requires separate database approval before applying.
-- Explicit business/status checks; no direct UPDATE policy or service-role bypass.
begin;
create or replace function supportflow_private.copilot_cancel_order(p_business_id uuid,p_order_id uuid,p_expected_status text)
returns void language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); current_status text;
begin
 if uid is null or not exists(select 1 from public.business_members
  where business_id=p_business_id and user_id=uid and role in ('owner','admin')) then
  raise exception 'Not authorized' using errcode='42501';
 end if;
 if p_expected_status is null or p_expected_status not in ('pending','confirmed') then
  raise exception 'Invalid expected status';
 end if;
 select status into current_status from public.orders where business_id=p_business_id and id=p_order_id for update;
 if not found then raise exception 'Order not found' using errcode='42501'; end if;
 if current_status='cancelled' then return; end if;
 if current_status<>p_expected_status then raise exception 'Order status changed'; end if;
 update public.orders set status='cancelled',decided_at=now(),decided_by=uid where id=p_order_id and business_id=p_business_id;
end $$;
revoke all on function supportflow_private.copilot_cancel_order(uuid,uuid,text) from public,anon;
grant execute on function supportflow_private.copilot_cancel_order(uuid,uuid,text) to authenticated;
create or replace function public.copilot_cancel_order(p_business_id uuid,p_order_id uuid,p_expected_status text)
returns void language sql security invoker set search_path='' as $$
 select supportflow_private.copilot_cancel_order(p_business_id,p_order_id,p_expected_status)
$$;
revoke all on function public.copilot_cancel_order(uuid,uuid,text) from public,anon;
grant execute on function public.copilot_cancel_order(uuid,uuid,text) to authenticated;
-- Existing direct orders INSERT excludes id. Keep that grant unchanged; the
-- narrow RPC provides an idempotent admin-only manual order creation path.
create or replace function supportflow_private.copilot_create_manual_order(
 p_business_id uuid,p_order_id uuid,p_customer_id uuid,p_product_details text,p_total_amount numeric,p_currency text)
returns uuid language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); o public.orders;
begin
 if uid is null or not exists(select 1 from public.business_members
  where business_id=p_business_id and user_id=uid and role in ('owner','admin')) then
  raise exception 'Not authorized' using errcode='42501';
 end if;
 if p_order_id is null or p_product_details is null or length(trim(p_product_details)) not between 1 and 4000
  or p_currency is null or p_currency !~ '^[A-Z]{3}$'
  or (p_total_amount is not null and (p_total_amount<0 or p_total_amount>2147483647 or p_total_amount<>round(p_total_amount,2))) then
  raise exception 'Invalid manual order';
 end if;
 if p_customer_id is not null and not exists(select 1 from public.customers where id=p_customer_id and business_id=p_business_id) then
  raise exception 'Customer not found' using errcode='42501';
 end if;
 insert into public.orders(id,business_id,customer_id,product_details,total_amount,currency,status)
 values(p_order_id,p_business_id,p_customer_id,trim(p_product_details),p_total_amount,p_currency,'pending')
 on conflict (id) do nothing;
 select * into o from public.orders where id=p_order_id and business_id=p_business_id;
 if not found or o.customer_id is distinct from p_customer_id or o.product_details is distinct from trim(p_product_details)
  or o.total_amount is distinct from p_total_amount or o.currency is distinct from p_currency then
  raise exception 'Order conflict';
 end if;
 return o.id;
end $$;
revoke all on function supportflow_private.copilot_create_manual_order(uuid,uuid,uuid,text,numeric,text) from public,anon;
grant execute on function supportflow_private.copilot_create_manual_order(uuid,uuid,uuid,text,numeric,text) to authenticated;
create or replace function public.copilot_create_manual_order(
 p_business_id uuid,p_order_id uuid,p_customer_id uuid,p_product_details text,p_total_amount numeric,p_currency text)
returns uuid language sql security invoker set search_path='' as $$
 select supportflow_private.copilot_create_manual_order(p_business_id,p_order_id,p_customer_id,p_product_details,p_total_amount,p_currency)
$$;
revoke all on function public.copilot_create_manual_order(uuid,uuid,uuid,text,numeric,text) from public,anon;
grant execute on function public.copilot_create_manual_order(uuid,uuid,uuid,text,numeric,text) to authenticated;
-- The existing knowledge_admin_update RLS policy remains owner/admin-only.
-- The dashboard already edits category; grant only this missing column.
grant update(category) on public.knowledge_articles to authenticated;
notify pgrst,'reload schema';
commit;
