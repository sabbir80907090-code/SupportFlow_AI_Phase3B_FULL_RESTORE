-- LOCAL / disposable staging only: metadata-only storage fixtures (no actual files).
-- All fixtures and feature-flag changes are rolled back. Never deliver a provider message.
begin;
select set_config('media.owner',gen_random_uuid()::text,true),set_config('media.agent',gen_random_uuid()::text,true),
 set_config('media.other',gen_random_uuid()::text,true),set_config('media.business',gen_random_uuid()::text,true),
 set_config('media.foreign',gen_random_uuid()::text,true),set_config('media.chat',gen_random_uuid()::text,true),
 set_config('media.webchat',gen_random_uuid()::text,true),set_config('media.request',gen_random_uuid()::text,true);
insert into auth.users(id) values(current_setting('media.owner')::uuid),(current_setting('media.agent')::uuid),(current_setting('media.other')::uuid);
insert into public.businesses(id,name,owner_id) values
 (current_setting('media.business')::uuid,'Media QA',current_setting('media.owner')::uuid),
 (current_setting('media.foreign')::uuid,'Foreign QA',current_setting('media.other')::uuid);
insert into public.business_members(business_id,user_id,role) values
 (current_setting('media.business')::uuid,current_setting('media.owner')::uuid,'owner'),
 (current_setting('media.business')::uuid,current_setting('media.agent')::uuid,'agent'),
 (current_setting('media.foreign')::uuid,current_setting('media.other')::uuid,'owner');
insert into public.support_conversations(id,business_id,channel,sender_id,display_name) values
 (current_setting('media.chat')::uuid,current_setting('media.business')::uuid,'telegram','123','Synthetic Telegram QA'),
 (current_setting('media.webchat')::uuid,current_setting('media.business')::uuid,'website','visitor-fixture','Synthetic website QA');
insert into public.support_channel_connections(business_id,channel,external_account_id,enabled) values
 (current_setting('media.business')::uuid,'telegram',gen_random_uuid()::text,true);
select set_config('media.path',current_setting('media.business')||'/'||current_setting('media.chat')||'/'||current_setting('media.owner')||'/'||current_setting('media.request')||'.jpg',true);
update supportflow_private.inbox_media_config set enabled=false;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('media.owner'),true);
do $$ begin
 if public.support_inbox_media_available(current_setting('media.chat')::uuid) then raise exception 'Feature enabled before worker deployment'; end if;
end $$;
reset role;
update supportflow_private.inbox_media_config set enabled=true;
set local role authenticated;
do $$ begin
 if not public.support_inbox_media_available(current_setting('media.chat')::uuid) then raise exception 'Telegram capability unavailable'; end if;
 if public.support_inbox_media_available(current_setting('media.webchat')::uuid) then raise exception 'Unsupported channel enabled'; end if;
 if not supportflow_private.can_upload_inbox_media(current_setting('media.path')) then raise exception 'Authorized upload denied'; end if;
 if supportflow_private.can_upload_inbox_media(replace(current_setting('media.path'),current_setting('media.business'),current_setting('media.foreign'))) then raise exception 'Foreign upload allowed'; end if;
 if supportflow_private.can_upload_inbox_media(replace(current_setting('media.path'),current_setting('media.owner'),current_setting('media.agent'))) then raise exception 'Impersonated uploader allowed'; end if;
end $$;
-- Simulate metadata written by Storage API; never use this insertion for real uploads.
insert into storage.objects(bucket_id,name,metadata) values('support-inbox-media',current_setting('media.path'),'{"size":1024,"mimetype":"image/jpeg"}');
do $$ declare changed integer; begin
 if exists(select 1 from storage.objects where name=current_setting('media.path')) then raise exception 'Private media unexpectedly readable'; end if;
 update storage.objects set metadata='{"size":1}' where name=current_setting('media.path'); get diagnostics changed=row_count;
 if changed<>0 then raise exception 'Private media overwritten'; end if;
 delete from storage.objects where name=current_setting('media.path'); get diagnostics changed=row_count;
 if changed<>0 then raise exception 'Private media deleted by browser'; end if;
 begin insert into storage.objects(bucket_id,name,metadata) values('support-inbox-media',current_setting('media.path'),'{"size":1,"mimetype":"image/jpeg"}');
  raise exception 'Duplicate object overwrite accepted'; exception when unique_violation then null; end;
 begin perform public.queue_support_media_reply(current_setting('media.webchat')::uuid,'',gen_random_uuid(),'notallowed.jpg','image/jpeg');
  raise exception 'Unsupported media reply accepted'; exception when others then if sqlerrm='Unsupported media reply accepted' then raise; end if; end;
 begin perform public.queue_support_media_reply(current_setting('media.chat')::uuid,'',gen_random_uuid(),'missing.jpg','image/jpeg');
  raise exception 'Missing upload accepted'; exception when others then if sqlerrm='Missing upload accepted' then raise; end if; end;
end $$;
select set_config('media.outbox',public.queue_support_media_reply(current_setting('media.chat')::uuid,'QA caption',current_setting('media.request')::uuid,'QA.jpg','image/jpeg')::text,true);
do $$ begin
 if public.queue_support_media_reply(current_setting('media.chat')::uuid,'QA caption',current_setting('media.request')::uuid,'QA.jpg','image/jpeg')::text<>current_setting('media.outbox') then raise exception 'Duplicate attachment'; end if;
 if not exists(select 1 from public.support_conversations where id=current_setting('media.chat')::uuid and assigned_to=current_setting('media.owner')::uuid and ai_paused) then raise exception 'Media reply did not take chat and pause AI'; end if;
 begin perform media_path from public.support_outbox; raise exception 'Private media path leaked'; exception when insufficient_privilege then null; end;
 begin perform public.claim_support_media_outbox(current_setting('media.business')::uuid); raise exception 'User can claim media outbox'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub',current_setting('media.agent'),true);
do $$ begin
 if public.support_inbox_media_available(current_setting('media.chat')::uuid) then raise exception 'Teammate capability bypass'; end if;
 begin perform public.queue_support_media_reply(current_setting('media.chat')::uuid,'',gen_random_uuid(),'QA.jpg','image/jpeg'); raise exception 'Teammate sent attachment'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub',current_setting('media.other'),true);
do $$ begin
 if public.support_inbox_media_available(current_setting('media.chat')::uuid) then raise exception 'Cross-tenant capability leak'; end if;
 begin perform public.queue_support_media_reply(current_setting('media.chat')::uuid,'',gen_random_uuid(),'QA.jpg','image/jpeg'); raise exception 'Foreign user sent attachment'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub',current_setting('media.owner'),true);
select set_config('media.text_outbox',public.queue_support_reply(current_setting('media.chat')::uuid,'Plain text reply',gen_random_uuid())::text,true);
reset role;
set local role service_role;
do $$ begin
 if not exists(select 1 from public.claim_support_outbox_channel(current_setting('media.business')::uuid,'telegram',10)
  where id=current_setting('media.text_outbox')::uuid and media_path is null and text='Plain text reply') then raise exception 'Normal text claim broken'; end if;
 if exists(select 1 from public.claim_support_outbox(current_setting('media.business')::uuid)) then raise exception 'Legacy bridge claimed media'; end if;
 if exists(select 1 from public.claim_support_outbox_channel(current_setting('media.business')::uuid,'telegram',10)) then raise exception 'Legacy Telegram worker claimed media'; end if;
 if exists(select 1 from public.claim_support_media_outbox(current_setting('media.foreign')::uuid)) then raise exception 'Cross-tenant media claim'; end if;
end $$;
select set_config('media.claim',(select claim_token::text from public.claim_support_media_outbox(current_setting('media.business')::uuid)),true);
do $$ begin
 if current_setting('media.claim')='' then raise exception 'Media not claimed'; end if;
 if exists(select 1 from public.claim_support_media_outbox(current_setting('media.business')::uuid)) then raise exception 'Duplicate media claim'; end if;
 if not public.ack_support_outbox(current_setting('media.business')::uuid,current_setting('media.outbox')::uuid,current_setting('media.claim')::uuid,true,'123') then raise exception 'Media ACK failed'; end if;
 if not exists(select 1 from public.support_messages where conversation_id=current_setting('media.chat')::uuid and text='[Photo] QA.jpg'||chr(10)||'QA caption') then raise exception 'Media transcript missing'; end if;
 if not exists(select 1 from public.list_support_media_cleanup() where object_name=current_setting('media.path')) then raise exception 'Delivered media not eligible for cleanup'; end if;
end $$;
reset role;
insert into storage.objects(bucket_id,name,metadata) select 'support-inbox-media',current_setting('media.business')||'/'||current_setting('media.chat')||'/'||current_setting('media.owner')||'/'||gen_random_uuid()::text||'.jpg','{"size":1024,"mimetype":"image/jpeg"}'::jsonb from generate_series(1,7);
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('media.owner'),true);
do $$ begin
 if supportflow_private.can_upload_inbox_media(current_setting('media.business')||'/'||current_setting('media.chat')||'/'||current_setting('media.owner')||'/'||gen_random_uuid()::text||'.jpg') then raise exception 'Workspace media quota bypassed'; end if;
end $$;
select 'PASS: media rollout guard, tenant isolation, private storage/no overwrite, quota, membership, assignment, idempotency, legacy text claim, ACK and cleanup' as result;
rollback;
