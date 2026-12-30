-- PRODUCTION ONLY after migration + both new worker routes are deployed and
-- CRON_SECRET in Vercel matches the existing supportflow_worker_cron_secret Vault entry.
-- For staging, use its own approved deployment URL/secret; never point staging to production.
begin;
select cron.schedule('supportflow-inbox-media-worker','10 seconds',$job$
 select net.http_get(
  url := 'https://support-flow-ai-phase3-b-full-resto.vercel.app/api/internal/deliver-inbox-media',
  headers := jsonb_build_object('Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='supportflow_worker_cron_secret')),
  timeout_milliseconds := 65000
 ) where exists(select 1 from public.support_outbox where status='queued' and media_path is not null and created_at>now()-interval '1 hour');
$job$);
select cron.schedule('supportflow-inbox-media-cleanup','*/15 * * * *',$job$
 select net.http_get(
  url := 'https://support-flow-ai-phase3-b-full-resto.vercel.app/api/internal/cleanup-inbox-media',
  headers := jsonb_build_object('Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='supportflow_worker_cron_secret')),
  timeout_milliseconds := 65000
 );
$job$);
-- Expose attachment capability only after both jobs are successfully scheduled.
update supportflow_private.inbox_media_config set enabled=true where singleton;
commit;
