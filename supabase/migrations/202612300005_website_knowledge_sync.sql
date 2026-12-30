-- Optional website knowledge; existing catalogue-only connections stay unchanged.
begin;
alter table public.website_sync_connections
 add column sync_knowledge boolean not null default false,
 add column knowledge_last_sync_at timestamptz,
 add column knowledge_last_status text,
 add column knowledge_last_error text,
 add column knowledge_articles_synced integer not null default 0;
alter table public.website_sync_runs
 add column knowledge_created integer not null default 0,
 add column knowledge_updated integer not null default 0,
 add column knowledge_skipped integer not null default 0,
 add column knowledge_status text,
 add column knowledge_error text;
-- Separate private source mapping retains a tombstone when staff delete an article.
-- Only one URL per workspace; no imported text is duplicated in the mapping.
create table public.website_knowledge_sources(
 business_id uuid not null references public.businesses(id) on delete cascade,
 source_url text not null check(length(source_url)<=2048),
 connection_id uuid not null references public.website_sync_connections(id) on delete cascade,
 article_id uuid unique references public.knowledge_articles(id) on delete set null,
 snapshot_hash text not null,
 primary key(business_id,source_url)
);
alter table public.website_knowledge_sources enable row level security;
revoke all on public.website_knowledge_sources from public,anon,authenticated;
grant select,insert,update,delete on public.website_knowledge_sources to service_role;

create function supportflow_private.knowledge_snapshot(p_title text,p_category text,p_content text,p_source text)
returns text language sql immutable set search_path='' as $$
 select encode(sha256(convert_to(jsonb_build_array(p_title,p_category,p_content,p_source)::text,'UTF8')),'hex')
$$;
revoke all on function supportflow_private.knowledge_snapshot(text,text,text,text) from public,anon,authenticated;
grant execute on function supportflow_private.knowledge_snapshot(text,text,text,text) to service_role;
-- Keep staff knowledge ahead of website facts within the existing AI context
-- budget. The snapshot comparison flips managed=false for any staff edit,
-- including privileged Copilot edits, without trusting client metadata.
alter table public.knowledge_articles add column website_snapshot_hash text,
 add column website_managed boolean not null default false;
create function supportflow_private.classify_website_knowledge() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if current_user='authenticated' then
  if tg_op='INSERT' and (new.website_snapshot_hash is not null or new.website_managed) then
   raise exception 'Website knowledge source metadata is managed automatically' using errcode='42501';
  elsif tg_op='UPDATE' and (new.website_snapshot_hash,new.website_managed) is distinct from (old.website_snapshot_hash,old.website_managed) then
   raise exception 'Website knowledge source metadata is managed automatically' using errcode='42501';
  end if;
 end if;
 -- Existing manual articles have no snapshot; only the trusted sync worker
 -- creates one. Once manually edited they get priority permanently.
 if new.website_snapshot_hash is null then new.website_managed:=false;
 elsif new.website_snapshot_hash is distinct from supportflow_private.knowledge_snapshot(new.title,new.category,new.content,new.source_filename) then
  new.website_managed:=false;new.website_snapshot_hash:=null;
 else new.website_managed:=true;end if;
 return new;
end $$;
grant execute on function supportflow_private.knowledge_snapshot(text,text,text,text) to authenticated;
revoke all on function supportflow_private.classify_website_knowledge() from public,anon;
grant execute on function supportflow_private.classify_website_knowledge() to authenticated,service_role;
create trigger classify_website_knowledge before insert or update of title,category,content,source_filename,website_snapshot_hash,website_managed
 on public.knowledge_articles for each row execute function supportflow_private.classify_website_knowledge();


-- Use the same connection lease as product sync. This RPC can never adopt or
-- modify manually written articles. Changed/deleted articles remain user-owned.
create function public.sync_website_knowledge(p_business_id uuid,p_connection_id uuid,p_run_id uuid,p_articles jsonb,p_warning text default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.website_sync_connections; item jsonb; mapped public.website_knowledge_sources; a public.knowledge_articles;
 v_url text;v_title text;v_category text;v_content text;v_hash text;v_id uuid;
 v_created integer:=0;v_updated integer:=0;v_skipped integer:=0;v_status text;v_warning text;
begin
 select * into c from public.website_sync_connections where id=p_connection_id and business_id=p_business_id for update;
 if not found or not c.sync_knowledge or c.sync_run_id is distinct from p_run_id or p_run_id is null
  or coalesce(c.sync_lease_until,'-infinity'::timestamptz)<=now() or c.status='disconnected' then
  return jsonb_build_object('status','stopped');
 end if;
 if jsonb_typeof(p_articles) is distinct from 'array' or jsonb_array_length(p_articles)>8 then raise exception 'Invalid website article batch';end if;
 -- Stable fence shared across overlapping connections within the workspace.
 perform pg_advisory_xact_lock(hashtextextended('website-knowledge:'||p_business_id::text,0));
 for item in select value from jsonb_array_elements(p_articles) loop
  v_url:=supportflow_private.catalogue_url(item->>'source_url');v_title:=btrim(coalesce(item->>'title',''));
  v_category:=item->>'category';v_content:=btrim(coalesce(item->>'content',''));
  if v_url is null or supportflow_private.catalogue_origin(v_url) is distinct from supportflow_private.catalogue_origin(c.website_url)
   or v_url ~ '[?#]' or char_length(v_title) not between 1 and 160 or char_length(v_content) not between 60 and 6000
   or v_category is null or v_category not in ('FAQ','Policies','Business Information','Shipping')
   or v_content ~* 'ignore (all |the |any )?(previous|prior|above) instructions|-----BEGIN [A-Z ]+PRIVATE KEY-----' then
   v_skipped:=v_skipped+1;continue;
  end if;
  v_hash:=supportflow_private.knowledge_snapshot(v_title,v_category,v_content,v_url);
  select * into mapped from public.website_knowledge_sources where business_id=c.business_id and source_url=v_url;
  if found then
   if mapped.article_id is null then v_skipped:=v_skipped+1;continue;end if;
   select * into a from public.knowledge_articles where id=mapped.article_id and business_id=c.business_id for update;
   if not found or not a.website_managed or supportflow_private.knowledge_snapshot(a.title,a.category,a.content,a.source_filename) is distinct from mapped.snapshot_hash
     then v_skipped:=v_skipped+1;continue;end if;
   if v_hash=mapped.snapshot_hash then continue;end if;
   -- Skip conflicts with other existing articles; never merge or overwrite them.
   if exists(select 1 from public.knowledge_articles k where k.business_id=c.business_id and k.id<>a.id and
    (supportflow_private.catalogue_name(k.title)=supportflow_private.catalogue_name(v_title)
     or supportflow_private.catalogue_name(k.content)=supportflow_private.catalogue_name(v_content))) then
    v_skipped:=v_skipped+1;continue;
   end if;
   update public.knowledge_articles set title=v_title,category=v_category,content=v_content,website_snapshot_hash=v_hash,updated_at=now()
    where id=a.id and business_id=c.business_id;
   update public.website_knowledge_sources set snapshot_hash=v_hash where business_id=c.business_id and source_url=v_url;
   v_updated:=v_updated+1;
  else
   if exists(select 1 from public.knowledge_articles k where k.business_id=c.business_id and
    (k.source_filename=v_url or supportflow_private.catalogue_name(k.title)=supportflow_private.catalogue_name(v_title)
     or supportflow_private.catalogue_name(k.content)=supportflow_private.catalogue_name(v_content)))
    or (select count(*) from public.website_knowledge_sources where business_id=c.business_id)>=24 then
    v_skipped:=v_skipped+1;continue;
   end if;
   insert into public.knowledge_articles(business_id,title,category,content,source_filename,website_snapshot_hash)
    values(c.business_id,v_title,v_category,v_content,v_url,v_hash) returning id into v_id;
   insert into public.website_knowledge_sources(business_id,source_url,connection_id,article_id,snapshot_hash)
    values(c.business_id,v_url,c.id,v_id,v_hash);
   v_created:=v_created+1;
  end if;
 end loop;
 v_warning:=nullif(left(concat_ws(' ',nullif(p_warning,''),case when v_skipped>0 then v_skipped||' article(s) skipped to preserve existing knowledge or limits.' end),500),'');
 v_status:=case when v_warning is not null then 'partial' else 'completed' end;
 update public.website_sync_connections set knowledge_last_sync_at=now(),knowledge_last_status=v_status,
  knowledge_last_error=v_warning,knowledge_articles_synced=v_created+v_updated where id=c.id;
 update public.website_sync_runs set knowledge_created=v_created,knowledge_updated=v_updated,knowledge_skipped=v_skipped,
  knowledge_status=v_status,knowledge_error=v_warning where connection_id=c.id and id=p_run_id and status='running';
 return jsonb_build_object('status',v_status,'created',v_created,'updated',v_updated,'skipped',v_skipped);
end $$;
revoke all on function public.sync_website_knowledge(uuid,uuid,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.sync_website_knowledge(uuid,uuid,uuid,jsonb,text) to service_role;

-- Toggle stops an in-flight run before it can write more data. Paused
-- connections remain paused. Existing articles and catalogue data stay put.
create function public.set_website_knowledge_sync(p_business_id uuid,p_connection_id uuid,p_enabled boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
declare c public.website_sync_connections;
begin
 select * into c from public.website_sync_connections where id=p_connection_id and business_id=p_business_id for update;
 if not found or c.status='disconnected' or p_enabled is null then return false;end if;
 if c.sync_knowledge=p_enabled then return true;end if;
 if c.sync_run_id is not null then
  update public.website_sync_runs set status='failed',error='Sync settings changed by workspace administrator.',finished_at=now()
   where id=c.sync_run_id and connection_id=c.id and status='running';
 end if;
 update public.website_sync_connections set sync_knowledge=p_enabled,sync_run_id=null,sync_lease_until=null,
  knowledge_last_sync_at=case when p_enabled then null else knowledge_last_sync_at end,
  next_sync_at=case when p_enabled then now() else next_sync_at end,
  last_status=case when c.sync_run_id is not null then 'partial' else last_status end,updated_at=now() where id=c.id;
 return true;
end $$;
revoke all on function public.set_website_knowledge_sync(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.set_website_knowledge_sync(uuid,uuid,boolean) to service_role;

-- Backwards-compatible claim shape, adding knowledge settings. Existing
-- product-only worker calls and run/finish semantics remain unchanged.
create or replace function public.claim_website_sync_run(p_business_id uuid default null,p_connection_id uuid default null,p_force boolean default false)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.website_sync_connections;v_run uuid;
begin
 if p_force and (p_business_id is null or p_connection_id is null) then return null;end if;
 select * into c from public.website_sync_connections
 where (p_business_id is null or business_id=p_business_id) and (p_connection_id is null or id=p_connection_id)
 and status<>'disconnected' and (p_force or (status='active' and next_sync_at<=now()))
 and (sync_lease_until is null or sync_lease_until<=now())
 order by next_sync_at,id limit 1 for update skip locked;
 if not found then return null;end if;
 if c.sync_run_id is not null then update public.website_sync_runs set status='failed',error='Previous sync timed out; safe continuation.',finished_at=now()
  where id=c.sync_run_id and connection_id=c.id and status='running';end if;
 insert into public.website_sync_runs(connection_id,status) values(c.id,'running') returning id into v_run;
 update public.website_sync_connections set sync_run_id=v_run,sync_lease_until=now()+interval '2 minutes',sync_cycle_id=coalesce(sync_cycle_id,gen_random_uuid()),last_status='running',updated_at=now() where id=c.id;
 return jsonb_build_object('id',c.id,'business_id',c.business_id,'website_url',c.website_url,'frequency_minutes',c.frequency_minutes,'status',c.status,'run_id',v_run,'sync_knowledge',c.sync_knowledge,'knowledge_last_sync_at',c.knowledge_last_sync_at);
end $$;

commit;
