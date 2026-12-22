-- Server-only execution after /api/copilot validates the signed preview.
-- No additional table grants or changes to general Dashboard policies.
begin;
create function public.copilot_moderator_apply(
 p_business_id uuid, p_actor uuid, p_task text, p_id uuid, p_before jsonb, p_after jsonb
) returns void language plpgsql security invoker set search_path = '' as $$
declare
 v_customer uuid;
 v_status text;
 v_amount numeric;
 v_version timestamptz;
begin
 if current_user <> 'service_role' or p_id is null or jsonb_typeof(p_after) is distinct from 'object' then
  raise exception 'Invalid Copilot request' using errcode='42501';
 end if;
 -- Serialize with removal and role changes. The actor comes from auth.getUser.
 perform 1 from public.business_members
  where business_id=p_business_id and user_id=p_actor and role='agent' for share;
 if not found then raise exception 'Membership changed' using errcode='42501'; end if;

 if p_before is not null and (p_before->>'id')::uuid is distinct from p_id
    and p_task not in ('ai-enabled','ai-prompt') then
  raise exception 'Record changed';
 end if;
 v_version := (p_before->>'updated_at')::timestamptz;

 if p_task='order-create' and p_before is null then
  v_customer := (p_after->>'customer_id')::uuid;
  v_amount := (p_after->>'total_amount')::numeric;
  if p_after->>'status' is distinct from 'pending'
     or (v_amount is not null and (v_amount<0 or v_amount>2147483647 or v_amount<>round(v_amount,2)))
     or (v_customer is not null and not exists(
      select 1 from public.customers where business_id=p_business_id and id=v_customer)) then
   raise exception 'Invalid pending order';
  end if;
  insert into public.orders(id,business_id,customer_id,product_details,total_amount,currency,status)
   values(p_id,p_business_id,v_customer,p_after->>'product_details',v_amount,p_after->>'currency','pending')
   on conflict (id) do nothing;
  -- The caller reads back the exact signed values in the actor's RLS scope.
  return;
 elsif p_task in ('order-confirm','order-cancel') then
  v_status := case when p_task='order-confirm' then 'confirmed' else 'cancelled' end;
  if p_after->>'status' is distinct from v_status then raise exception 'Invalid decision'; end if;
  update public.orders as o set status=v_status,decided_by=p_actor,decided_at=now()
   where o.business_id=p_business_id and o.id=p_id
    and (o.status='pending' or (p_task='order-cancel' and o.status='confirmed'))
    and to_jsonb(o) @> p_before;
 elsif p_task in ('price','stock') then
  v_amount := (case when p_task='price' then p_after->>'price' else p_after->>'stock_quantity' end)::numeric;
  if v_amount is null or v_amount<0 or v_amount>2147483647
     or v_amount<>round(v_amount,case when p_task='price' then 2 else 0 end) then
   raise exception 'Invalid product change';
  end if;
  if p_task='price' then
   update public.business_products set price=v_amount,updated_at=now()
    where business_id=p_business_id and id=p_id and updated_at=v_version;
  else
   update public.business_products set stock_quantity=v_amount::integer,updated_at=now()
    where business_id=p_business_id and id=p_id and updated_at=v_version;
  end if;
 elsif p_task='knowledge-add' and p_before is null then
  insert into public.knowledge_articles(id,business_id,title,category,content)
   values(p_id,p_business_id,p_after->>'title',p_after->>'category',p_after->>'content')
   on conflict (id) do nothing;
  return;
 elsif p_task='knowledge-edit' then
  update public.knowledge_articles set title=p_after->>'title',category=p_after->>'category',
   content=p_after->>'content',updated_at=now()
   where business_id=p_business_id and id=p_id and updated_at=v_version;
 elsif p_task='knowledge-delete' then
  delete from public.knowledge_articles where business_id=p_business_id and id=p_id and updated_at=v_version;
 elsif p_task in ('ai-enabled','ai-prompt') and p_id=p_business_id then
  if p_before is null then
   if p_task='ai-enabled' then
    insert into public.support_ai_settings(business_id,enabled) values(p_business_id,(p_after->>'enabled')::boolean);
   else
    insert into public.support_ai_settings(business_id,system_prompt) values(p_business_id,p_after->>'system_prompt');
   end if;
  elsif p_task='ai-enabled' then
   update public.support_ai_settings set enabled=(p_after->>'enabled')::boolean,updated_at=now()
    where business_id=p_business_id and updated_at=v_version;
  else
   update public.support_ai_settings set system_prompt=p_after->>'system_prompt',updated_at=now()
    where business_id=p_business_id and updated_at=v_version;
  end if;
 else
  raise exception 'Unsupported Copilot action';
 end if;
 if not found then raise exception 'Record changed'; end if;
end;
$$;
revoke all on function public.copilot_moderator_apply(uuid,uuid,text,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.copilot_moderator_apply(uuid,uuid,text,uuid,jsonb,jsonb) to service_role;
commit;
