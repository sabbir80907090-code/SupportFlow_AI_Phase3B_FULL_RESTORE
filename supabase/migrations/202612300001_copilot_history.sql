begin;
create table public.copilot_threads (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete cascade,
 created_by uuid not null,
 title text not null check (char_length(title) between 1 and 120),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(business_id,id)
);
create index copilot_threads_business_updated on public.copilot_threads(business_id,updated_at desc,id desc);
create table public.copilot_turns (
 id bigint generated always as identity primary key,
 business_id uuid not null,
 thread_id uuid not null,
 actor_id uuid not null,
 prompt text not null check(char_length(prompt)<=1600),
 reply text not null check(char_length(reply)<=4000),
 items jsonb not null default '[]'::jsonb check(jsonb_typeof(items)='array' and pg_column_size(items)<=16000),
 anchor jsonb check(anchor is null or (jsonb_typeof(anchor)='object' and pg_column_size(anchor)<=2048)),
 created_at timestamptz not null default now(),
 foreign key (business_id, thread_id) references public.copilot_threads(business_id,id) on delete cascade
);
create index copilot_turns_business_thread_id on public.copilot_turns(business_id,thread_id,id desc);
alter table public.copilot_threads enable row level security;
alter table public.copilot_turns enable row level security;
revoke all on public.copilot_threads,public.copilot_turns from public,anon,authenticated;
grant select on public.copilot_threads,public.copilot_turns to authenticated;
grant select,insert,update on public.copilot_threads,public.copilot_turns to service_role;
grant usage,select on sequence public.copilot_turns_id_seq to service_role;
create policy copilot_thread_staff_read on public.copilot_threads for select to authenticated
 using (exists(select 1 from public.business_members m where m.business_id=copilot_threads.business_id and m.user_id=(select auth.uid()) and m.role in ('owner','admin','agent')));
create policy copilot_turn_staff_read on public.copilot_turns for select to authenticated
 using (exists(select 1 from public.business_members m where m.business_id=copilot_turns.business_id and m.user_id=(select auth.uid()) and m.role in ('owner','admin','agent')));
create function public.copilot_append_turn(p_business_id uuid,p_actor uuid,p_thread_id uuid,p_prompt text,p_reply text,p_items jsonb,p_anchor jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare v_thread uuid := p_thread_id;
begin
 if current_user <> 'service_role' then raise exception 'Forbidden' using errcode='42501'; end if;
 perform 1 from public.business_members where business_id=p_business_id and user_id=p_actor and role in ('owner','admin','agent') for share;
 if not found then raise exception 'Membership changed' using errcode='42501'; end if;
 if v_thread is null then
  insert into public.copilot_threads(business_id,created_by,title) values(p_business_id,p_actor,left(coalesce(nullif(trim(p_prompt),''),'Copilot chat'),120)) returning id into v_thread;
 else
  update public.copilot_threads set updated_at=clock_timestamp() where business_id=p_business_id and id=v_thread;
  if not found then raise exception 'Thread not available' using errcode='42501'; end if;
 end if;
 insert into public.copilot_turns(business_id,thread_id,actor_id,prompt,reply,items,anchor)
 values(p_business_id,v_thread,p_actor,p_prompt,p_reply,coalesce(p_items,'[]'::jsonb),p_anchor);
 return v_thread;
end;
$$;
revoke all on function public.copilot_append_turn(uuid,uuid,uuid,text,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.copilot_append_turn(uuid,uuid,uuid,text,text,jsonb,jsonb) to service_role;
commit;
