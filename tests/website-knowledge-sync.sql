begin;
insert into auth.users(id) values ('90000000-0000-0000-0000-000000000001'),('90000000-0000-0000-0000-000000000002');
insert into public.businesses(id,name,owner_id) values ('90000000-0000-0000-0000-000000000011','Shop','90000000-0000-0000-0000-000000000001'),('90000000-0000-0000-0000-000000000012','Other','90000000-0000-0000-0000-000000000002');
insert into public.business_members(business_id,user_id,role) values ('90000000-0000-0000-0000-000000000011','90000000-0000-0000-0000-000000000001','owner');
insert into public.website_sync_connections(id,business_id,website_url,created_by) values
 ('90000000-0000-0000-0000-000000000021','90000000-0000-0000-0000-000000000011','https://shop.example/','90000000-0000-0000-0000-000000000001');
insert into public.knowledge_articles(business_id,title,category,content) values ('90000000-0000-0000-0000-000000000011','Manual shipping','Shipping','Manual rates override website rates.');
do $$begin
 if (select sync_knowledge from public.website_sync_connections where id='90000000-0000-0000-0000-000000000021') then raise exception 'Existing product-only connection unexpectedly enabled knowledge';end if;
end$$;
set local role service_role;
do $$
declare b uuid:='90000000-0000-0000-0000-000000000011';c uuid:='90000000-0000-0000-0000-000000000021';r uuid;v jsonb;articles jsonb;article_id uuid;
begin
 r:=(public.claim_website_sync_run(b,c,true)->>'run_id')::uuid;
 articles:=jsonb_build_array(jsonb_build_object('source_url','https://shop.example/pages/return-policy','title','Return policy','category','Policies','content','Returns are accepted for unused products in original packaging within fourteen days of delivery.'));
 if public.sync_website_knowledge(b,c,r,articles,null)->>'status'<>'stopped' then raise exception 'Disabled connection wrote knowledge';end if;
 if not public.set_website_knowledge_sync(b,c,true) then raise exception 'Enable failed';end if;
 if public.sync_website_knowledge(b,c,r,articles,null)->>'status'<>'stopped' then raise exception 'Old lease not invalidated';end if;
 r:=(public.claim_website_sync_run(b,c,true)->>'run_id')::uuid;
 v:=public.sync_website_knowledge(b,c,r,articles,null);if v->>'created'<>'1' then raise exception 'Knowledge creation failed %',v;end if;
 select id into article_id from public.knowledge_articles where business_id=b and title='Return policy';
 if article_id is null or not exists(select 1 from public.knowledge_articles where id=article_id and website_managed and source_filename='https://shop.example/pages/return-policy') then raise exception 'Missing article provenance';end if;
 v:=public.sync_website_knowledge(b,c,r,articles,null);if v->>'created'<>'0' or v->>'updated'<>'0' then raise exception 'Repeated sync duplicated article';end if;
 v:=public.sync_website_knowledge(b,c,r,jsonb_set(articles,'{0,content}',to_jsonb('Returns are accepted for unused products in original packaging within thirty days of delivery.'::text)),null);
 if v->>'updated'<>'1' then raise exception 'Verified content update failed %',v;end if;
 update public.knowledge_articles set content='Staff edited: returns are reviewed individually.' where id=article_id;
 v:=public.sync_website_knowledge(b,c,r,articles,null);
 if v->>'skipped'<>'1' or (select website_managed from public.knowledge_articles where id=article_id) or (select content from public.knowledge_articles where id=article_id)<>'Staff edited: returns are reviewed individually.' then raise exception 'Staff edit overwritten';end if;
 v:=public.sync_website_knowledge(b,c,r,jsonb_set(articles,'{0,source_url}',to_jsonb('https://foreign.example/pages/return-policy'::text)),null);
 if v->>'skipped'<>'1' then raise exception 'Cross-origin article inserted';end if;
 if public.sync_website_knowledge('90000000-0000-0000-0000-000000000012',c,r,articles,null)->>'status'<>'stopped' then raise exception 'Cross-tenant connection accepted';end if;
 v:=public.sync_website_knowledge(b,c,r,jsonb_set(jsonb_set(articles,'{0,title}',to_jsonb('Manual shipping'::text)),'{0,source_url}',to_jsonb('https://shop.example/shipping'::text)),null);
 if v->>'skipped'<>'1' or (select count(*) from public.knowledge_articles where business_id=b)<>2 then raise exception 'Manual article duplicated';end if;
 delete from public.knowledge_articles where id=article_id;
 v:=public.sync_website_knowledge(b,c,r,articles,null);
 if v->>'skipped'<>'1' or exists(select 1 from public.knowledge_articles where business_id=b and title='Return policy') then raise exception 'Deleted article restored';end if;
 if not public.set_website_knowledge_sync(b,c,false) then raise exception 'Disable failed';end if;
 if public.sync_website_knowledge(b,c,r,articles,null)->>'status'<>'stopped' then raise exception 'Disabled run allowed to write';end if;
end$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','90000000-0000-0000-0000-000000000001',true);
do $$begin
 begin perform public.sync_website_knowledge('90000000-0000-0000-0000-000000000011','90000000-0000-0000-0000-000000000021',gen_random_uuid(),'[]'::jsonb,null);raise exception 'Browser called worker';exception when insufficient_privilege then null;end;
 begin perform public.set_website_knowledge_sync('90000000-0000-0000-0000-000000000011','90000000-0000-0000-0000-000000000021',true);raise exception 'Browser toggled worker';exception when insufficient_privilege then null;end;
 begin perform count(*) from public.website_knowledge_sources;raise exception 'Browser read internal source registry';exception when insufficient_privilege then null;end;
 begin insert into public.knowledge_articles(business_id,title,content,website_managed) values('90000000-0000-0000-0000-000000000011','spoof','Fake source',true);raise exception 'Browser forged website source metadata';exception when insufficient_privilege then null;end;
 update public.knowledge_articles set content='Staff may edit existing manual knowledge normally.' where business_id='90000000-0000-0000-0000-000000000011' and title='Manual shipping';
 if not found then raise exception 'Manual edit blocked';end if;
 if exists(select 1 from public.knowledge_articles where business_id='90000000-0000-0000-0000-000000000012') then raise exception 'Foreign tenant visible';end if;
end$$;
reset role;
select 'PASS: default off, lease/tenant/origin isolation, source provenance, idempotent update, manual edit and delete preservation, browser permission fences' as result;
rollback;
