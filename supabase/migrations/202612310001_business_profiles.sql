-- Internal one-profile-per-workspace directory. No anonymous/public read path.
begin;
create table public.business_profiles(
 business_id uuid primary key references public.businesses(id) on delete cascade,
 display_name text not null check(char_length(trim(display_name)) between 1 and 120),
 category text not null default '' check(char_length(category)<=80),
 bio text not null default '' check(char_length(bio)<=1000),
 phone text not null default '' check(char_length(phone)<=60),
 email text not null default '' check(char_length(email)<=254),
 address text not null default '' check(char_length(address)<=300),
 hours text not null default '' check(char_length(hours)<=160),
 website text not null default '',
 facebook text not null default '',
 instagram text not null default '',
 linkedin text not null default '',
 youtube text not null default '',
 whatsapp text not null default '',
 updated_at timestamptz not null default now(),
 constraint profile_link_lengths check(greatest(char_length(website),char_length(facebook),char_length(instagram),char_length(linkedin),char_length(youtube),char_length(whatsapp))<=500),
 constraint profile_https_links check(
  (website='' or website ~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?([/?#][^[:space:][:cntrl:]]*)?$') and
  (facebook='' or facebook ~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?([/?#][^[:space:][:cntrl:]]*)?$') and
  (instagram='' or instagram ~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?([/?#][^[:space:][:cntrl:]]*)?$') and
  (linkedin='' or linkedin ~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?([/?#][^[:space:][:cntrl:]]*)?$') and
  (youtube='' or youtube ~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?([/?#][^[:space:][:cntrl:]]*)?$') and
  (whatsapp='' or whatsapp ~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?([/?#][^[:space:][:cntrl:]]*)?$')
 )
);
alter table public.business_profiles enable row level security;
revoke all on public.business_profiles from public,anon,authenticated,service_role;
grant select,insert,update on public.business_profiles to authenticated;
grant select on public.business_profiles to service_role;
create policy business_profile_member_read on public.business_profiles for select to authenticated using(
 exists(select 1 from public.business_members m where m.business_id=business_profiles.business_id and m.user_id=(select auth.uid()) and m.role in ('owner','admin','agent'))
);
create policy business_profile_admin_insert on public.business_profiles for insert to authenticated with check(
 exists(select 1 from public.business_members m where m.business_id=business_profiles.business_id and m.user_id=(select auth.uid()) and m.role in ('owner','admin'))
);
create policy business_profile_admin_update on public.business_profiles for update to authenticated using(
 exists(select 1 from public.business_members m where m.business_id=business_profiles.business_id and m.user_id=(select auth.uid()) and m.role in ('owner','admin'))
) with check(
 exists(select 1 from public.business_members m where m.business_id=business_profiles.business_id and m.user_id=(select auth.uid()) and m.role in ('owner','admin'))
);
create function public.business_profile_update_stamp() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.business_id<>old.business_id then raise exception 'Cannot change profile workspace'; end if;
 new.updated_at=now(); return new;
end $$;
revoke all on function public.business_profile_update_stamp() from public,anon,authenticated;
create trigger business_profile_update_stamp before update on public.business_profiles for each row execute function public.business_profile_update_stamp();

-- Two fixed private JPEG slots per workspace, each at most 1 MB. No arbitrary object paths.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('business-profile-images','business-profile-images',false,1048576,array['image/jpeg']);
create policy business_profile_images_read on storage.objects for select to authenticated using(
 bucket_id='business-profile-images' and exists(select 1 from public.business_members m where m.user_id=(select auth.uid()) and m.role in ('owner','admin','agent') and name in (m.business_id::text||'/logo.jpg',m.business_id::text||'/cover.jpg'))
);
create policy business_profile_images_insert on storage.objects for insert to authenticated with check(
 bucket_id='business-profile-images' and exists(select 1 from public.business_members m where m.user_id=(select auth.uid()) and m.role in ('owner','admin') and name in (m.business_id::text||'/logo.jpg',m.business_id::text||'/cover.jpg'))
);
create policy business_profile_images_update on storage.objects for update to authenticated using(
 bucket_id='business-profile-images' and exists(select 1 from public.business_members m where m.user_id=(select auth.uid()) and m.role in ('owner','admin') and name in (m.business_id::text||'/logo.jpg',m.business_id::text||'/cover.jpg'))
) with check(
 bucket_id='business-profile-images' and exists(select 1 from public.business_members m where m.user_id=(select auth.uid()) and m.role in ('owner','admin') and name in (m.business_id::text||'/logo.jpg',m.business_id::text||'/cover.jpg'))
);
create policy business_profile_images_delete on storage.objects for delete to authenticated using(
 bucket_id='business-profile-images' and exists(select 1 from public.business_members m where m.user_id=(select auth.uid()) and m.role in ('owner','admin') and name in (m.business_id::text||'/logo.jpg',m.business_id::text||'/cover.jpg'))
);
commit;
