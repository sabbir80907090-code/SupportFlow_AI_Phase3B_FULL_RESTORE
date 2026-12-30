-- Additive outbound Telegram attachments. Feature remains disabled until the
-- authenticated delivery and cleanup workers have been deployed and scheduled.
begin;

create table supportflow_private.inbox_media_config(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
alter table supportflow_private.inbox_media_config enable row level security;
revoke all on supportflow_private.inbox_media_config from public,anon,authenticated;
grant select on supportflow_private.inbox_media_config to service_role;
insert into supportflow_private.inbox_media_config(singleton,enabled) values(true,false);

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('support-inbox-media','support-inbox-media',false,20971520,array['image/jpeg','image/png','video/mp4']);

alter table public.support_outbox
 add column media_path text,
 add column media_mime text,
 add column media_size integer,
 add column media_caption text,
 add column media_uploaded_by uuid,
 add constraint support_outbox_media_shape check(
  (media_path is null and media_mime is null and media_size is null and media_caption is null and media_uploaded_by is null)
  or
  (media_path is not null and media_mime is not null and media_size is not null and media_caption is not null and media_uploaded_by is not null
   and channel='telegram' and conversation_id is not null
   and media_mime in ('image/jpeg','image/png','video/mp4')
   and media_size between 1 and case when media_mime='video/mp4' then 20971520 else 5242880 end
   and char_length(media_caption)<=1024)
 );
create unique index support_outbox_media_path_unique on public.support_outbox(media_path) where media_path is not null;
create index support_outbox_pending_media on public.support_outbox(business_id,created_at) where status='queued' and media_path is not null;
-- Explicit column-level authenticated SELECT grants on support_outbox remain unchanged.
-- The media path, size, MIME and uploader are server-only, like the claim token.

create function supportflow_private.inbox_media_available(p_conversation_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(
  select 1 from supportflow_private.inbox_media_config cfg
  join public.support_conversations c on c.id=p_conversation_id
  join public.business_members bm on bm.business_id=c.business_id and bm.user_id=auth.uid()
  where cfg.singleton and cfg.enabled and bm.role in ('owner','admin','agent')
   and c.channel='telegram' and c.sender_id ~ '^-?[0-9]+$'
   and (c.assigned_to is null or c.assigned_to=auth.uid())
   and (select count(*) from public.support_channel_connections cc
    where cc.business_id=c.business_id and cc.channel='telegram' and cc.enabled)=1
 );
$$;
revoke all on function supportflow_private.inbox_media_available(uuid) from public,anon;
grant execute on function supportflow_private.inbox_media_available(uuid) to authenticated;
create function public.support_inbox_media_available(p_conversation_id uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select supportflow_private.inbox_media_available(p_conversation_id);
$$;
revoke all on function public.support_inbox_media_available(uuid) from public,anon;
grant execute on function public.support_inbox_media_available(uuid) to authenticated;

-- Browser may only INSERT a new object for its own currently replyable Telegram chat.
-- No browser read/list/update/delete policy or public URLs. Original files are transient.
create function supportflow_private.can_upload_inbox_media(p_object_name text)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_business uuid; v_conversation uuid;
begin
 if v_uid is null or p_object_name is null or p_object_name !~
  '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|mp4)$'
 then return false; end if;
 v_business:=split_part(p_object_name,'/',1)::uuid;
 v_conversation:=split_part(p_object_name,'/',2)::uuid;
 if split_part(p_object_name,'/',3)<>v_uid::text
  or not supportflow_private.inbox_media_available(v_conversation)
  or not exists(select 1 from public.support_conversations where id=v_conversation and business_id=v_business)
 then return false; end if;
 -- Serialize only the small object-insert policy check to bound transient free-plan storage.
 perform pg_advisory_xact_lock(hashtextextended('support-inbox-media-quota',0));
 return (select count(*) from storage.objects where bucket_id='support-inbox-media')<20
  and (select count(*) from storage.objects where bucket_id='support-inbox-media' and name like v_business::text||'/%')<8;
end $$;
revoke all on function supportflow_private.can_upload_inbox_media(text) from public,anon;
grant execute on function supportflow_private.can_upload_inbox_media(text) to authenticated;
create policy support_inbox_media_upload on storage.objects for insert to authenticated
with check(bucket_id='support-inbox-media' and supportflow_private.can_upload_inbox_media(name));

create function supportflow_private.queue_support_media_reply(
 p_conversation_id uuid,p_caption text,p_request_id uuid,p_filename text,p_mime text
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_conv public.support_conversations; v_uid uuid:=auth.uid(); v_existing public.support_outbox;
 v_path text; v_extension text; v_size integer; v_metadata jsonb; v_id uuid; v_caption text;
begin
 if v_uid is null then raise exception 'Not authorized' using errcode='42501'; end if;
 select * into v_conv from public.support_conversations where id=p_conversation_id for update;
 if not found or not exists(select 1 from public.business_members
  where business_id=v_conv.business_id and user_id=v_uid and role in ('owner','admin','agent'))
 then raise exception 'Not authorized' using errcode='42501'; end if;
 if v_conv.channel<>'telegram' or v_conv.sender_id !~ '^-?[0-9]+$' then raise exception 'Attachments are available for Telegram chats only'; end if;
 v_caption:=trim(coalesce(p_caption,''));
 v_extension:=case p_mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'video/mp4' then 'mp4' else null end;
 if p_request_id is null or v_extension is null or char_length(v_caption)>1024
  or char_length(trim(coalesce(p_filename,''))) not between 1 and 120 or p_filename ~ '[[:cntrl:]/\\]'
 then raise exception 'Invalid attachment or caption'; end if;
 v_path:=v_conv.business_id::text||'/'||v_conv.id::text||'/'||v_uid::text||'/'||p_request_id::text||'.'||v_extension;

 -- The same upload/request can never become another outbox item, even after ACK or cleanup.
 select * into v_existing from public.support_outbox where business_id=v_conv.business_id and request_id=p_request_id;
 if found then
  if v_existing.conversation_id=v_conv.id and v_existing.media_path=v_path and v_existing.media_uploaded_by=v_uid
  then return v_existing.id; end if;
  raise exception 'Attachment request does not match this conversation';
 end if;
 -- Use the locked row as well as the capability check; a concurrent teammate
 -- assignment must never be bypassed by a stale capability snapshot.
 if (v_conv.assigned_to is not null and v_conv.assigned_to<>v_uid)
 or not supportflow_private.inbox_media_available(p_conversation_id)
 then raise exception 'Media replies are unavailable or another teammate owns this chat' using errcode='42501'; end if;
 -- A recently uploaded exact path must exist, with server-recorded MIME and size.
 -- Old orphan paths cannot race the cleanup worker by being queued at expiry.
 select metadata into v_metadata from storage.objects
 where bucket_id='support-inbox-media' and name=v_path and created_at>now()-interval '30 minutes';
 if not found or v_metadata->>'mimetype' is distinct from p_mime
  or coalesce(v_metadata->>'size','') !~ '^[0-9]{1,9}$'
 then raise exception 'Upload missing or expired. Remove the attachment and choose it again.'; end if;
 v_size:=(v_metadata->>'size')::integer;
 if v_size<1 or v_size>(case when p_mime='video/mp4' then 20971520 else 5242880 end)
 then raise exception 'Attachment exceeds the file size limit'; end if;
 insert into public.support_outbox(business_id,conversation_id,channel,recipient,text,request_id,media_path,media_mime,media_size,media_caption,media_uploaded_by)
 values(v_conv.business_id,v_conv.id,v_conv.channel,v_conv.sender_id,
  (case when p_mime='video/mp4' then '[Video] ' else '[Photo] ' end)||trim(p_filename)||
  (case when v_caption<>'' then chr(10)||v_caption else '' end),
  p_request_id,v_path,p_mime,v_size,v_caption,v_uid)
 returning id into v_id;
 update public.support_conversations set ai_paused=true,assigned_to=v_uid where id=v_conv.id and business_id=v_conv.business_id;
 return v_id;
end $$;
revoke all on function supportflow_private.queue_support_media_reply(uuid,text,uuid,text,text) from public,anon;
grant execute on function supportflow_private.queue_support_media_reply(uuid,text,uuid,text,text) to authenticated;
create function public.queue_support_media_reply(p_conversation_id uuid,p_caption text,p_request_id uuid,p_filename text,p_mime text)
returns uuid language sql security invoker set search_path='' as $$
 select supportflow_private.queue_support_media_reply(p_conversation_id,p_caption,p_request_id,p_filename,p_mime);
$$;
revoke all on function public.queue_support_media_reply(uuid,text,uuid,text,text) from public,anon;
grant execute on function public.queue_support_media_reply(uuid,text,uuid,text,text) to authenticated;

-- Old Telegram/n8n/Messenger workers remain strictly text-only, including during rollback.
create or replace function public.claim_support_outbox(p_business_id uuid)
returns setof public.support_outbox language sql security invoker set search_path='' as $$
 update public.support_outbox set status='claimed',claimed_at=now(),claim_token=gen_random_uuid()
 where id in(select id from public.support_outbox where business_id=p_business_id and status='queued'
  and media_path is null order by created_at limit 10 for update skip locked) returning *;
$$;
revoke all on function public.claim_support_outbox(uuid) from public,anon,authenticated;
grant execute on function public.claim_support_outbox(uuid) to service_role;
create or replace function public.claim_support_outbox_channel(p_business_id uuid,p_channel text,p_limit integer default 10)
returns setof public.support_outbox language sql security invoker set search_path='' as $$
 update public.support_outbox set status='claimed',claimed_at=now(),claim_token=gen_random_uuid()
 where id in(select id from public.support_outbox where business_id=p_business_id and channel=p_channel and status='queued'
  and media_path is null order by created_at limit greatest(0,least(p_limit,10)) for update skip locked) returning *;
$$;
revoke all on function public.claim_support_outbox_channel(uuid,text,integer) from public,anon,authenticated;
grant execute on function public.claim_support_outbox_channel(uuid,text,integer) to service_role;

-- One media claim per workspace can be in-flight. Never re-claim an uncertain send.
create function public.claim_support_media_outbox(p_business_id uuid)
returns setof public.support_outbox language plpgsql security invoker set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('support-media-claim:'||p_business_id::text,0));
 if not exists(select 1 from supportflow_private.inbox_media_config where singleton and enabled)
 or exists(select 1 from public.support_outbox where business_id=p_business_id and status='claimed' and media_path is not null)
 then return; end if;
 return query update public.support_outbox set status='claimed',claimed_at=now(),claim_token=gen_random_uuid()
 where id in(select id from public.support_outbox where business_id=p_business_id and channel='telegram' and status='queued'
  and media_path is not null and created_at>now()-interval '1 hour'
  order by created_at limit 1 for update skip locked) returning *;
end $$;
revoke all on function public.claim_support_media_outbox(uuid) from public,anon,authenticated;
grant execute on function public.claim_support_media_outbox(uuid) to service_role;

-- Expire abandoned/ambiguous items without resending them. Return only storage
-- names to the authenticated service worker; deletion must use the Storage API
-- (never DELETE storage.objects SQL, which leaves physical files orphaned).
create function supportflow_private.list_support_media_cleanup()
returns table(object_name text) language plpgsql security definer set search_path='' as $$
begin
 update public.support_outbox set status='needs_review',finished_at=now()
 where media_path is not null and ((status='queued' and created_at<=now()-interval '1 hour')
  or (status='claimed' and claimed_at<=now()-interval '15 minutes'));
 return query select obj.name from storage.objects obj
 left join public.support_outbox o on o.media_path=obj.name
 where obj.bucket_id='support-inbox-media'
  and ((o.id is null and obj.created_at<=now()-interval '35 minutes')
   or o.status='sent'
   or (o.status='needs_review' and o.finished_at<=now()-interval '1 hour'))
 order by obj.created_at limit 50;
end $$;
revoke all on function supportflow_private.list_support_media_cleanup() from public,anon,authenticated;
grant execute on function supportflow_private.list_support_media_cleanup() to service_role;
create function public.list_support_media_cleanup()
returns table(object_name text) language sql security invoker set search_path='' as $$
 select * from supportflow_private.list_support_media_cleanup();
$$;
revoke all on function public.list_support_media_cleanup() from public,anon,authenticated;
grant execute on function public.list_support_media_cleanup() to service_role;
commit;
