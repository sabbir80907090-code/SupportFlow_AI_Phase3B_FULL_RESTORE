-- PRODUCTION ONLY, after the website sync identity/lease migration and worker deploy.
-- Staging must use its own approved URL and Vault secret.
select cron.schedule('supportflow-website-product-sync','* * * * *',$job$
 select net.http_get(
  url := 'https://support-flow-ai-phase3-b-full-resto.vercel.app/api/internal/sync-websites',
  headers := jsonb_build_object('Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='supportflow_worker_cron_secret')),
  timeout_milliseconds := 65000
 ) where exists(select 1 from public.website_sync_connections
  where status='active' and next_sync_at <= now() and (sync_lease_until is null or sync_lease_until<=now()));
$job$);
