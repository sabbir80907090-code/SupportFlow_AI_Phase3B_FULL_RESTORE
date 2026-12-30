begin;
insert into auth.users(id) values ('91000000-0000-0000-0000-000000000001'),('91000000-0000-0000-0000-000000000002'),('91000000-0000-0000-0000-000000000003'),('91000000-0000-0000-0000-000000000004');
insert into public.businesses(id,name,owner_id) values ('91000000-0000-0000-0000-000000000011','Test shop','91000000-0000-0000-0000-000000000001'),('91000000-0000-0000-0000-000000000012','Foreign shop','91000000-0000-0000-0000-000000000004');
insert into public.business_members(business_id,user_id,role) values
('91000000-0000-0000-0000-000000000011','91000000-0000-0000-0000-000000000001','owner'),
('91000000-0000-0000-0000-000000000011','91000000-0000-0000-0000-000000000002','agent'),
('91000000-0000-0000-0000-000000000011','91000000-0000-0000-0000-000000000003','admin'),
('91000000-0000-0000-0000-000000000012','91000000-0000-0000-0000-000000000004','owner');
insert into public.website_sync_connections(id,business_id,website_url,created_by) values ('91000000-0000-0000-0000-000000000021','91000000-0000-0000-0000-000000000011','https://shop.example/','91000000-0000-0000-0000-000000000001');
insert into public.orders(id,business_id,product_details,status,source_channel,total_amount) values
 ('91000000-0000-0000-0000-000000000101','91000000-0000-0000-0000-000000000011','Manual pending','pending',null,100),
 ('91000000-0000-0000-0000-000000000102','91000000-0000-0000-0000-000000000011','Telegram pending','pending','telegram',100),
 ('91000000-0000-0000-0000-000000000103','91000000-0000-0000-0000-000000000011','Courier failed','confirmed','messenger',100),
 ('91000000-0000-0000-0000-000000000104','91000000-0000-0000-0000-000000000011','Courier delivered','confirmed','whatsapp',100),
 ('91000000-0000-0000-0000-000000000105','91000000-0000-0000-0000-000000000011','Courier uncertain','confirmed',null,100),
 ('91000000-0000-0000-0000-000000000106','91000000-0000-0000-0000-000000000011','Courier recently submitting','confirmed',null,100),
 ('91000000-0000-0000-0000-000000000107','91000000-0000-0000-0000-000000000011','Rejected order','rejected',null,100),
 ('91000000-0000-0000-0000-000000000108','91000000-0000-0000-0000-000000000011','Courier old submitting','confirmed',null,100),
 ('91000000-0000-0000-0000-000000000109','91000000-0000-0000-0000-000000000012','Foreign pending','pending',null,100);
insert into public.orders(business_id,product_details,status,source_channel,total_amount,website_connection_id,external_order_id,payment_status,website_order_items)
 values('91000000-0000-0000-0000-000000000011','Website checkout','pending','website',100,'91000000-0000-0000-0000-000000000021','checkout-1','paid','[]');
insert into public.support_conversations(id,business_id,channel,sender_id,assigned_to) values
 ('91000000-0000-0000-0000-000000000201','91000000-0000-0000-0000-000000000011','telegram','customer-1',null),
 ('91000000-0000-0000-0000-000000000202','91000000-0000-0000-0000-000000000011','website','customer-2','91000000-0000-0000-0000-000000000002'),
 ('91000000-0000-0000-0000-000000000203','91000000-0000-0000-0000-000000000011','messenger','customer-3','91000000-0000-0000-0000-000000000003'),
 ('91000000-0000-0000-0000-000000000204','91000000-0000-0000-0000-000000000011','whatsapp','customer-4',null),
 ('91000000-0000-0000-0000-000000000205','91000000-0000-0000-0000-000000000012','telegram','customer-5',null);
insert into public.support_messages(business_id,conversation_id,event_id,direction,text,created_at)
 select business_id,id,'inbound-1','inbound','Fake customer private text',now()-interval '2 minutes' from public.support_conversations where sender_id like 'customer-%';
insert into public.support_messages(business_id,conversation_id,event_id,direction,text,created_at)
 values ('91000000-0000-0000-0000-000000000011','91000000-0000-0000-0000-000000000204','answered','outbound','Fake confirmed reply',now()-interval '1 minute');
-- Multiple inbound messages still count as one conversation; queued delivery is not a confirmed reply.
insert into public.support_messages(business_id,conversation_id,event_id,direction,text) values
 ('91000000-0000-0000-0000-000000000011','91000000-0000-0000-0000-000000000201','inbound-2','inbound','Another message');
insert into public.support_outbox(business_id,conversation_id,channel,recipient,text,request_id,status)
 select business_id,id,channel,sender_id,'Fake queued message',gen_random_uuid(),case sender_id when 'customer-4' then 'sent' when 'customer-2' then 'queued' else 'needs_review' end from public.support_conversations where sender_id like 'customer-%';
insert into public.business_products(business_id,name,stock_quantity,is_active) values
 ('91000000-0000-0000-0000-000000000011','Out',0,true),('91000000-0000-0000-0000-000000000011','Low',5,true),
 ('91000000-0000-0000-0000-000000000011','Known okay',6,true),('91000000-0000-0000-0000-000000000011','Unknown',null,true),
 ('91000000-0000-0000-0000-000000000011','Inactive zero',0,false),('91000000-0000-0000-0000-000000000012','Foreign low',0,true);
insert into public.courier_shipments(business_id,order_id,provider,mode,booking_state,tracking_state,merchant_invoice_id,tracking_id) values
 ('91000000-0000-0000-0000-000000000011','91000000-0000-0000-0000-000000000103','pathao','manual','manual','failed','test-1','track-1'),
 ('91000000-0000-0000-0000-000000000011','91000000-0000-0000-0000-000000000104','pathao','manual','manual','delivered','test-2','track-2'),
 ('91000000-0000-0000-0000-000000000011','91000000-0000-0000-0000-000000000107','pathao','manual','manual','failed','test-3','track-3');
insert into public.courier_shipments(business_id,order_id,provider,mode,booking_state,tracking_state,merchant_invoice_id,cod_amount,declared_value,weight_grams,delivery_area_id,pickup_store_id,recipient_name,recipient_phone,recipient_address,updated_at) values
 ('91000000-0000-0000-0000-000000000011','91000000-0000-0000-0000-000000000105','redx','api','needs_review','unknown','test-4',0,100,100,1,1,'Fixture Recipient','01700000000','Fake address',now()),
 ('91000000-0000-0000-0000-000000000011','91000000-0000-0000-0000-000000000106','redx','api','submitting','unknown','test-5',0,100,100,1,1,'Fixture Recipient','01700000000','Fake address',now()),
 ('91000000-0000-0000-0000-000000000011','91000000-0000-0000-0000-000000000108','redx','api','submitting','unknown','test-6',0,100,100,1,1,'Fixture Recipient','01700000000','Fake address',now()-interval '3 minutes');
set local role authenticated;
select set_config('request.jwt.claim.sub','91000000-0000-0000-0000-000000000001',true);
do $$declare result jsonb;b uuid:='91000000-0000-0000-0000-000000000011';begin
 result:=public.business_notification_snapshot(b);
 if (result-'pending_revision')<>jsonb_build_object('pending_orders',3,'unanswered_chats',3,'message_delivery_checks',2,'failed_deliveries',3,'low_stock',2) then raise exception 'Incorrect owner counts %',result;end if;
 if public.business_courier_attention_ids(b)<>array['91000000-0000-0000-0000-000000000103','91000000-0000-0000-0000-000000000105','91000000-0000-0000-0000-000000000108']::uuid[] then raise exception 'Courier drill-down predicate mismatch';end if;
 begin perform public.business_courier_attention_ids('91000000-0000-0000-0000-000000000012');raise exception 'Cross-tenant courier drill-down';exception when insufficient_privilege then null;end;
 if result->>'pending_revision' !~ '^[a-f0-9]{64}$' or result<>public.business_notification_snapshot(b) then raise exception 'Unstable repeated snapshot';end if;
 perform set_config('notify.before',result->>'pending_revision',true);
 begin perform public.business_notification_snapshot('91000000-0000-0000-0000-000000000012');raise exception 'Cross-tenant access';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','91000000-0000-0000-0000-000000000002',true);
do $$declare result jsonb;begin
 result:=public.business_notification_snapshot('91000000-0000-0000-0000-000000000011');
 if (result-'pending_revision')<>jsonb_build_object('pending_orders',3,'unanswered_chats',2,'message_delivery_checks',1,'failed_deliveries',0,'low_stock',2) then raise exception 'Incorrect agent-scoped counts %',result;end if;
 begin perform public.business_courier_attention_ids('91000000-0000-0000-0000-000000000011');raise exception 'Agent accessed courier drill-down';exception when insufficient_privilege then null;end;
 begin perform count(*) from public.courier_shipments;raise exception 'Agent read shipment rows';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','91000000-0000-0000-0000-000000000003',true);
do $$begin if public.business_notification_snapshot('91000000-0000-0000-0000-000000000011')->>'failed_deliveries'<>'3' then raise exception 'Admin not authorized for courier aggregate';end if;end$$;
reset role;
update public.orders set status='confirmed' where id='91000000-0000-0000-0000-000000000101';
insert into public.orders(business_id,product_details,status) values ('91000000-0000-0000-0000-000000000011','New pending same count','pending');
update public.courier_shipments set tracking_state='delivered' where order_id='91000000-0000-0000-0000-000000000103';
update public.support_outbox set status='sent' where business_id='91000000-0000-0000-0000-000000000011' and conversation_id='91000000-0000-0000-0000-000000000201';
insert into public.support_messages(business_id,conversation_id,event_id,direction,text,created_at) values('91000000-0000-0000-0000-000000000011','91000000-0000-0000-0000-000000000201','answered-after','outbound','Sent reply',now()+interval '1 second');
update public.business_products set stock_quantity=20 where business_id='91000000-0000-0000-0000-000000000011' and name='Out';
set local role authenticated;
select set_config('request.jwt.claim.sub','91000000-0000-0000-0000-000000000001',true);
do $$declare result jsonb;begin
 result:=public.business_notification_snapshot('91000000-0000-0000-0000-000000000011');
 if public.business_courier_attention_ids('91000000-0000-0000-0000-000000000011')<>array['91000000-0000-0000-0000-000000000105','91000000-0000-0000-0000-000000000108']::uuid[] then raise exception 'Resolved courier IDs still in drill-down';end if;
 if (result-'pending_revision')<>jsonb_build_object('pending_orders',3,'unanswered_chats',2,'message_delivery_checks',1,'failed_deliveries',2,'low_stock',1) or result->>'pending_revision'=current_setting('notify.before') then raise exception 'Resolution/replacement snapshot failed %',result;end if;
end$$;
reset role;
insert into public.orders(business_id,product_details) select '91000000-0000-0000-0000-000000000011','Bulk test '||n from generate_series(1,125) n;
set local role authenticated;
do $$begin if public.business_notification_snapshot('91000000-0000-0000-0000-000000000011')->>'pending_orders'<>'100' then raise exception 'Count cap not enforced';end if;end$$;
reset role;
set local role anon;
do $$begin begin perform public.business_notification_snapshot('91000000-0000-0000-0000-000000000011');raise exception 'Anonymous access';exception when insufficient_privilege then null;end;end$$;
reset role;
select 'PASS: all-source counts; one chat per conversation; known stock only; owner/admin/agent scope; courier failures and uncertain bookings; repeated/different same-count hashes; resolution; cap and tenant isolation' as result;
rollback;
