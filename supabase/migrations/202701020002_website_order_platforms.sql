-- Platform-aware webhook credentials. Existing normalized bearer credentials remain valid.
begin;
alter table public.website_order_credentials
 add column platform text not null default 'custom'
  check (platform in ('custom','woocommerce','shopify','magento','opencart')),
 add column signing_ciphertext text,
 add constraint website_order_signing_shape check (
  (platform in ('woocommerce','shopify') and signing_ciphertext is not null
    and length(signing_ciphertext) between 20 and 1024 and signing_ciphertext ~ '^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$')
  or (platform in ('custom','magento','opencart') and signing_ciphertext is null)
 );
-- Service only. Keep the same lock/recheck ordering as the original configuration
-- and intake functions. Native signing keys are encrypted server-side; the distinct
-- random internal token hash is invalidated atomically on every rotation/switch.
create function public.configure_website_order_platform(
 p_business_id uuid,p_connection_id uuid,p_actor_id uuid,p_token_hash text,
 p_platform text,p_signing_ciphertext text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare site public.website_sync_connections;
begin
 if p_platform is null or p_platform not in ('custom','woocommerce','shopify','magento','opencart')
  or (p_token_hash is not null and p_token_hash !~ '^[0-9a-f]{64}$')
  or (p_token_hash is null and p_signing_ciphertext is not null)
  or (p_token_hash is not null and ((p_platform in ('woocommerce','shopify')) is distinct from (p_signing_ciphertext is not null)))
 then raise exception 'Invalid credential configuration' using errcode='22023';end if;
 perform 1 from public.business_members where business_id=p_business_id and user_id=p_actor_id and role in('owner','admin') for share;
 if not found then return false;end if;
 select * into site from public.website_sync_connections where business_id=p_business_id and id=p_connection_id for update;
 if not found or site.status='disconnected' then return false;end if;
 if p_token_hash is null then
  delete from public.website_order_credentials where business_id=p_business_id and connection_id=p_connection_id;
 else
  insert into public.website_order_credentials(business_id,connection_id,token_hash,platform,signing_ciphertext)
  values(p_business_id,p_connection_id,p_token_hash,p_platform,p_signing_ciphertext)
  on conflict(connection_id) do update set token_hash=excluded.token_hash,platform=excluded.platform,
   signing_ciphertext=excluded.signing_ciphertext,updated_at=now()
   where website_order_credentials.business_id=excluded.business_id;
 end if;
 return true;
end $$;
revoke all on function public.configure_website_order_platform(uuid,uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.configure_website_order_platform(uuid,uuid,uuid,text,text,text) to service_role;
-- Legacy clients retain normalized bearer behavior; never leave stale native metadata.
create or replace function public.configure_website_order_webhook(p_business_id uuid,p_connection_id uuid,p_actor_id uuid,p_token_hash text)
returns boolean language sql security invoker set search_path='' as $$
 select public.configure_website_order_platform(p_business_id,p_connection_id,p_actor_id,p_token_hash,'custom',null)
$$;
revoke all on function public.configure_website_order_webhook(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.configure_website_order_webhook(uuid,uuid,uuid,text) to service_role;
notify pgrst,'reload schema';
commit;
