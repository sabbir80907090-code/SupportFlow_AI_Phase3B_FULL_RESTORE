-- REVIEW ONLY: apply via migration tooling after staging baseline has been restored
-- and separate approval is granted. Do not merge/deploy app before DB migration.
begin;
-- No secret values, existing assignments, RLS or grants are changed.
-- Legacy keys continue to serve both routes until their owner sets a purpose.
alter table public.support_ai_api_keys
 add column purpose text not null default 'shared'
  check (purpose in ('shared','customer_chatbot','admin_copilot','backup')),
 add column last_health_status text
  check (last_health_status in ('ready','rate_limited','auth_error','unavailable','invalid_response','http_error','credential_invalid')),
 add column last_health_at timestamptz,
 add column cooldown_until timestamptz;
-- Historical usage came from customer chatbot jobs; Copilot calls have no job.
alter table public.support_ai_usage
 add column purpose text not null default 'customer_chatbot'
  check (purpose in ('customer_chatbot','admin_copilot')),
 alter column job_id drop not null;
alter table public.support_ai_usage add constraint support_ai_usage_purpose_job_check
 check ((purpose='customer_chatbot' and job_id is not null) or
        (purpose='admin_copilot' and job_id is null));
-- Keep the existing effective default-price catalog, overrides, UTC/month filtering
-- and response fields. Add only a per-purpose breakdown and include Copilot usage.
create or replace function public.get_bartacare_ai_usage_summary(p_business_id uuid,p_since timestamptz)
returns jsonb language sql stable security invoker set search_path='' as $$
 with usage_rows as (
  select u.*,coalesce(r.input_usd_per_million,d.input_usd_per_million) as input_rate,
   coalesce(r.output_usd_per_million,d.output_usd_per_million) as output_rate,
   case when u.input_tokens is not null and u.output_tokens is not null
    and coalesce(r.input_usd_per_million,d.input_usd_per_million) is not null
    and coalesce(r.output_usd_per_million,d.output_usd_per_million) is not null
   then (u.input_tokens::numeric*coalesce(r.input_usd_per_million,d.input_usd_per_million)
       +u.output_tokens::numeric*coalesce(r.output_usd_per_million,d.output_usd_per_million))/1000000
   else null end as estimated_usd
  from public.support_ai_usage u
  left join public.support_ai_usage_rates r
   on r.business_id=u.business_id and r.provider=u.provider and r.model=u.model
  left join public.support_ai_default_rates d
   on d.provider=u.provider and d.model=u.model
  where u.business_id=p_business_id and u.created_at>=p_since
 ),
 totals as (
  select count(*) as calls,
   coalesce(sum(input_tokens),0) as input_tokens,
   coalesce(sum(output_tokens),0) as output_tokens,
   coalesce(sum(total_tokens),0) as total_tokens,
   count(*) filter(where input_tokens is null or output_tokens is null) as missing_token_calls,
   count(*) filter(where estimated_usd is null) as unpriced_calls,
   coalesce(sum(estimated_usd),0) as estimated_usd
  from usage_rows
 ),
 models as (
  select provider,model,count(*) as calls,
   coalesce(sum(input_tokens),0) as input_tokens,
   coalesce(sum(output_tokens),0) as output_tokens,
   coalesce(sum(total_tokens),0) as total_tokens,
   count(*) filter(where estimated_usd is null) as unpriced_calls,
   coalesce(sum(estimated_usd),0) as estimated_usd
  from usage_rows group by provider,model
 ),
 routes as (
  select purpose,count(*) as calls,
   coalesce(sum(total_tokens),0) as total_tokens,
   count(*) filter(where estimated_usd is null) as unpriced_calls,
   coalesce(sum(estimated_usd),0) as estimated_usd
  from usage_rows group by purpose
 ),
 daily as (
  select (created_at at time zone 'UTC')::date as day,count(*) as calls,
   coalesce(sum(input_tokens),0) as input_tokens,
   coalesce(sum(output_tokens),0) as output_tokens,
   coalesce(sum(estimated_usd),0) as estimated_usd
  from usage_rows group by 1
 )
 select jsonb_build_object(
  'totals',(select to_jsonb(t) from totals t),
  'models',coalesce((select jsonb_agg(to_jsonb(m) order by m.calls desc) from models m),'[]'::jsonb),
  'routes',coalesce((select jsonb_agg(to_jsonb(r) order by r.purpose) from routes r),'[]'::jsonb),
  'daily',coalesce((select jsonb_agg(to_jsonb(d) order by d.day) from daily d),'[]'::jsonb)
 )
$$;
revoke all on function public.get_bartacare_ai_usage_summary(uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.get_bartacare_ai_usage_summary(uuid,timestamptz) to service_role;
commit;
