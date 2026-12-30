-- Disposable transaction; no courier requests are made.
begin;
select set_config('test.owner',gen_random_uuid()::text,true),set_config('test.admin',gen_random_uuid()::text,true),set_config('test.agent',gen_random_uuid()::text,true),set_config('test.other',gen_random_uuid()::text,true);
insert into auth.users(id) values(current_setting('test.owner')::uuid),(current_setting('test.admin')::uuid),(current_setting('test.agent')::uuid),(current_setting('test.other')::uuid);
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.owner'),true);
select set_config('test.business',public.create_business('Courier fixture A')::text,true);
select set_config('request.jwt.claim.sub',current_setting('test.other'),true);
select set_config('test.otherbusiness',public.create_business('Courier fixture B')::text,true);
set local role service_role;
insert into public.business_members(business_id,user_id,role) values(current_setting('test.business')::uuid,current_setting('test.admin')::uuid,'admin'),(current_setting('test.business')::uuid,current_setting('test.agent')::uuid,'agent');
insert into public.courier_connections(business_id,provider,pickup_name,pickup_phone,pickup_address,credentials_ciphertext) values(current_setting('test.business')::uuid,'redx','Fixture store','01700000000','Fixture pickup location','fake-encrypted');
select set_config('test.version',(select updated_at::text from public.courier_connections where business_id=current_setting('test.business')::uuid),true);
select set_config('test.order1',gen_random_uuid()::text,true),set_config('test.order2',gen_random_uuid()::text,true),set_config('test.order3',gen_random_uuid()::text,true),set_config('test.order4',gen_random_uuid()::text,true),set_config('test.order5',gen_random_uuid()::text,true),set_config('test.order6',gen_random_uuid()::text,true);
insert into public.orders(id,business_id,product_details,total_amount,currency,status,local_payment_method,fulfillment_status) values
 (current_setting('test.order1')::uuid,current_setting('test.business')::uuid,'Fixture A',500,'BDT','confirmed','cod','packing'),
 (current_setting('test.order2')::uuid,current_setting('test.business')::uuid,'Fixture B',500,'BDT','confirmed','cod','packing'),
 (current_setting('test.order3')::uuid,current_setting('test.business')::uuid,'Fixture C',500,'BDT','pending','cod','not_started'),
 (current_setting('test.order4')::uuid,current_setting('test.business')::uuid,'Fixture D',500,'BDT','confirmed','prepaid','packing'),
 (current_setting('test.order5')::uuid,current_setting('test.business')::uuid,'Fixture E',500,'BDT','confirmed','cod','cancelled'),
 (current_setting('test.order6')::uuid,current_setting('test.otherbusiness')::uuid,'Fixture F',500,'BDT','confirmed','cod','packing');
insert into public.order_payment_events(business_id,order_id,request_id,event_type,amount,currency,actor_id) values
 (current_setting('test.business')::uuid,current_setting('test.order1')::uuid,gen_random_uuid(),'received',100,'BDT',current_setting('test.admin')::uuid),
 (current_setting('test.business')::uuid,current_setting('test.order1')::uuid,gen_random_uuid(),'cod_collected',50,'BDT',current_setting('test.admin')::uuid),
 (current_setting('test.business')::uuid,current_setting('test.order1')::uuid,gen_random_uuid(),'cod_remitted',20,'BDT',current_setting('test.admin')::uuid),
 (current_setting('test.business')::uuid,current_setting('test.order1')::uuid,gen_random_uuid(),'cod_fee',5,'BDT',current_setting('test.admin')::uuid);
select set_config('test.review','{"recipientName":"Fixture receiver","recipientPhone":"01700000000","recipientAddress":"Fixture address","deliveryAreaId":12,"pickupStoreId":7,"weightGrams":500,"codAmount":350,"declaredValue":500,"estimatedDeliveryCharge":60,"estimatedCodCharge":4,"expectedTotal":500,"expectedMethod":"cod","expectedSourcePayment":null,"expectedFulfillment":"packing"}',true);
do $$ declare r jsonb; p jsonb:=current_setting('test.review')::jsonb; b uuid:=current_setting('test.business')::uuid; a uuid:=current_setting('test.admin')::uuid; v timestamptz:=current_setting('test.version')::timestamptz; begin
 r:=public.reserve_courier_shipment(b,current_setting('test.order1')::uuid,current_setting('test.agent')::uuid,v,p);
 if r->>'error' is distinct from 'unauthorized' then raise exception 'Agent allowed';end if;
 r:=public.reserve_courier_shipment(b,current_setting('test.order6')::uuid,a,v,p);
 if r->>'error' is distinct from 'not_found' then raise exception 'Cross-tenant order';end if;
 r:=public.reserve_courier_shipment(b,current_setting('test.order3')::uuid,a,v,p);
 if r->>'error' is distinct from 'ineligible' then raise exception 'Pending order booked';end if;
 r:=public.reserve_courier_shipment(b,current_setting('test.order5')::uuid,a,v,p);
 if r->>'error' is distinct from 'ineligible' then raise exception 'Cancelled fulfillment booked';end if;
 r:=public.reserve_courier_shipment(b,current_setting('test.order4')::uuid,a,v,p||'{"expectedMethod":"prepaid"}');
 if r->>'error' is distinct from 'cod_ineligible' then raise exception 'Prepaid accepted positive COD';end if;
 r:=public.reserve_courier_shipment(b,current_setting('test.order1')::uuid,a,v,p||'{"codAmount":351}');
 if r->>'error' is distinct from 'cod_ineligible' then raise exception 'COD exceeds outstanding';end if;
 r:=public.reserve_courier_shipment(b,current_setting('test.order1')::uuid,a,v-interval '1 minute',p);
 if r->>'error' is distinct from 'connection_changed' then raise exception 'Stale connection';end if;
 r:=public.reserve_courier_shipment(b,current_setting('test.order1')::uuid,a,v,p);
 if r->>'id' is null or r->>'merchantInvoiceId' is null then raise exception 'Reservation failed: %',r;end if;
 perform set_config('test.ship1',r->>'id',true);
 if public.reserve_courier_shipment(b,current_setting('test.order1')::uuid,a,v,p)->>'error' is distinct from 'exists' then raise exception 'Duplicate reservation';end if;
 if public.finish_courier_booking(current_setting('test.otherbusiness')::uuid,(r->>'id')::uuid,'WRONG') then raise exception 'Cross-tenant finish';end if;
 if not public.finish_courier_booking(b,(r->>'id')::uuid,null) then raise exception 'Could not flag uncertain';end if;
 if not exists(select 1 from public.courier_shipments where id=(r->>'id')::uuid and booking_state='needs_review' and tracking_id is null) then raise exception 'Uncertain state lost';end if;
 if public.reserve_courier_shipment(b,current_setting('test.order1')::uuid,a,v,p)->>'error' is distinct from 'exists' then raise exception 'Uncertain retry accepted';end if;
 if public.finish_courier_booking(b,(r->>'id')::uuid,'DUPLICATE') then raise exception 'Existing uncertain finish mutated';end if;
 r:=public.reserve_courier_shipment(b,current_setting('test.order2')::uuid,a,v,p);
 if not public.finish_courier_booking(b,(r->>'id')::uuid,'TRACK-001') then raise exception 'Booking finish failed';end if;
 if public.finish_courier_booking(b,(r->>'id')::uuid,'TRACK-002') then raise exception 'Second finish changed tracking';end if;
 begin update public.orders set local_payment_method='prepaid' where id=current_setting('test.order2')::uuid;raise exception 'Booked payment method changed';exception when check_violation then null;end;
 r:=public.register_manual_courier_shipment(b,current_setting('test.order5')::uuid,a,'pathao','MANUAL-1','returned');
 if r->>'id' is null then raise exception 'Manual record for previously closed order failed';end if;
 if public.register_manual_courier_shipment(b,current_setting('test.order5')::uuid,a,'steadfast','OTHER','booked')->>'error' is distinct from 'exists' then raise exception 'Manual duplicate';end if;
 if not exists(select 1 from public.orders where id=current_setting('test.order1')::uuid and status='confirmed' and fulfillment_status='packing' and delivery_name is null) then raise exception 'Courier modified original order';end if;
 if (select count(*) from public.order_payment_events where business_id=b)<>4 then raise exception 'Courier changed ledger';end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.admin'),true);
do $$ begin
 begin perform * from public.courier_shipments;raise exception 'Browser courier data allowed';exception when insufficient_privilege then null;end;
 begin perform public.reserve_courier_shipment(current_setting('test.business')::uuid,current_setting('test.order1')::uuid,current_setting('test.admin')::uuid,current_setting('test.version')::timestamptz,current_setting('test.review')::jsonb);raise exception 'Browser booking allowed';exception when insufficient_privilege then null;end;
end $$;
select 'PASS: courier reserve authorization, tenant/order isolation, exact COD balance, noneligible statuses, durable duplicate/uncertain state, manual tracking, local order/payment untouched' as result;
rollback;
