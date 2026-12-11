-- Reconstructs the verified live schema for fresh databases.
-- Production already records version 20261023172340. Do not replay this file there.
-- Apply after database/supportflow_core.sql on a fresh Supabase database.
begin;

create table public.support_ai_settings (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  system_prompt text not null default '',
  constraint support_ai_settings_prompt_length check (char_length(system_prompt) <= 8000)
);

alter table public.support_ai_settings enable row level security;
revoke all on public.support_ai_settings from public, anon, authenticated;
grant select, insert, update on public.support_ai_settings to authenticated;
grant all on public.support_ai_settings to service_role;

create policy support_ai_settings_read on public.support_ai_settings
  for select to authenticated using (exists (
    select 1 from public.business_members m
    where m.business_id = support_ai_settings.business_id
      and m.user_id = (select auth.uid())
  ));

create policy support_ai_settings_insert on public.support_ai_settings
  for insert to authenticated with check (exists (
    select 1 from public.business_members m
    where m.business_id = support_ai_settings.business_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ));

create policy support_ai_settings_update on public.support_ai_settings
  for update to authenticated using (exists (
    select 1 from public.business_members m
    where m.business_id = support_ai_settings.business_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  )) with check (exists (
    select 1 from public.business_members m
    where m.business_id = support_ai_settings.business_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ));

commit;
