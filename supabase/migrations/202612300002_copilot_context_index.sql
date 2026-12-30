begin;
create index copilot_turns_latest_verified_anchor on public.copilot_turns(business_id,thread_id,id desc) where anchor is not null;
commit;
