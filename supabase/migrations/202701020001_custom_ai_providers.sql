-- Additive custom OpenAI-compatible provider support. Existing official keys
-- remain unchanged. The existing server-only table ACL and RLS are preserved.
begin;
alter table public.support_ai_api_keys
 add column provider_name text,
 add column base_url text,
 drop constraint support_ai_api_keys_provider_check,
 add constraint support_ai_api_keys_provider_check check(provider in ('gemini','openai','anthropic','custom')),
 add constraint support_ai_api_keys_custom_metadata check (
  (provider='custom' and provider_name is not null and length(btrim(provider_name)) between 1 and 80
    and base_url is not null and length(base_url)<=2048 and base_url ~ '^https://[^/?#@[:space:]]+(/[^?#[:space:]]*)?$')
  or (provider<>'custom' and provider_name is null and base_url is null)
 );
alter table public.support_ai_usage
 drop constraint support_ai_usage_provider_check,
 add constraint support_ai_usage_provider_check check(provider in ('gemini','openai','anthropic','custom'));
-- No custom default prices: providers sharing a model name may quote different
-- rates. Existing pricing tables and permissions remain unchanged.
notify pgrst,'reload schema';
commit;
