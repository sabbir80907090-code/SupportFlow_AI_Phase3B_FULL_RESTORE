-- Disposable database only, all test records rolled back.
begin;
select set_config('ops.owner',gen_random_uuid()::text,true),set_config('ops.agent',gen_random_uuid()::text,true),set_config('ops.other',gen_random_uuid()::text,true),
 set_config('ops.business',gen_random_uuid()::text,true),set_config('ops.foreign',gen_random_uuid()::text,true),set_config('ops.order',gen_random_uuid()::text,true),
 set_config('ops.other_order',gen_random_uuid()::text,true),set_config('ops.request',gen_random_uuid()::text,true);
insert into auth.users(id) values(current_setting('ops.owner')::uuid),(current_setting('ops.agent')::uuid),(current_setting('ops.other')::uuid);
insert into public.businesses(id,name,owner_id) values(current_setting('ops.business')::uuid,'QA Operations',current_setting('ops.owner')::uuid),(current_setting('ops.foreign')::uuid,'QA Other',current_setting('ops.other')::uuid);
insert into public.business_members(business_id,user_id,role) values(current_setting('ops.business')::uuid,current_setting('ops.owner')::uuid,'owner'),(current_setting('ops.business')::uuid,current_setting('ops.agent')::uuid,'agent'),(current_setting('ops.foreign')::uuid,current_setting('ops.other')::uuid,'owner');
insert into public.orders(id,business_id,product_details,total_amount,status) values(current_setting('ops.order')::uuid,current_setting('ops.business')::uuid,'QA Widget',1000,'pending'),(current_setting('ops.other_order')::uuid,current_setting('ops.foreign')::uuid,'QA Other',50,'confirmed');
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('ops.owner'),true);
do $$ declare b uuid:=current_setting('ops.business')::uuid;o uuid:=current_setting('ops.order')::uuid;r uuid:=current_setting('ops.request')::uuid;s jsonb;begin
 if (select fulfillment_status from public.orders where id=o)<>'not_started' then raise exception 'legacy order mutated';end if;
 begin perform public.set_order_fulfillment(b,o,'packing','not_started');raise exception 'pending order fulfillment accepted' using errcode='XX000';exception when check_violation then null;end;
 perform public.decide_order(o,'confirmed');
 perform public.set_order_fulfillment(b,o,'packing','not_started');
 perform public.set_order_fulfillment(b,o,'packing','not_started');
 begin perform public.set_order_fulfillment(b,o,'delivered','packing');raise exception 'illegal transition accepted' using errcode='XX000';exception when check_violation then null;end;
 perform public.set_order_fulfillment(b,o,'shipped','packing');
 perform public.set_order_fulfillment(b,o,'delivered','shipped');
 if (select status from public.orders where id=o)<>'confirmed' then raise exception 'approval status overwritten';end if;
 perform public.set_order_payment_method(b,o,'cod');
 perform public.record_order_payment(b,o,r,'received',100);
 perform public.record_order_payment(b,o,r,'received',100);
 begin perform public.record_order_payment(b,o,r,'received',200);raise exception 'changed retry accepted' using errcode='XX000';exception when unique_violation then null;end;
 perform public.record_order_payment(b,o,gen_random_uuid(),'cod_collected',900);
 begin perform public.record_order_payment(b,o,gen_random_uuid(),'received',1);raise exception 'overpayment accepted' using errcode='XX000';exception when check_violation then null;end;
 begin perform public.record_order_payment(b,o,gen_random_uuid(),'cod_remitted',901);raise exception 'excess remittance accepted' using errcode='XX000';exception when check_violation then null;end;
 perform public.record_order_payment(b,o,gen_random_uuid(),'cod_remitted',600);
 s:=public.get_order_payment_summary(b,o);
 if s->>'state'<>'paid' or (s->>'courierDue')::numeric<>300 or (s->>'receivedByBusiness')::numeric<>700 or (s->>'outstanding')::numeric<>0 then raise exception 'wrong payment summary %',s;end if;
 perform public.record_order_payment(b,o,gen_random_uuid(),'cod_fee',20);
 s:=public.get_order_payment_summary(b,o);
 if (s->>'courierDue')::numeric<>280 or (s->>'receivedByBusiness')::numeric<>700 then raise exception 'wrong courier fee settlement %',s;end if;
 perform public.record_order_payment(b,o,gen_random_uuid(),'refund',50);
 s:=public.get_order_payment_summary(b,o);
 if s->>'state'<>'partially_refunded' or (s->>'receivedByBusiness')::numeric<>650 or (s->>'outstanding')::numeric<>50 then raise exception 'wrong refund summary %',s;end if;
 begin perform public.set_order_payment_method(b,o,'prepaid');raise exception 'method changed after ledger' using errcode='XX000';exception when check_violation then null;end;
 perform public.set_order_fulfillment(b,o,'returned','delivered');
 if (select count(*) from public.order_fulfillment_events where order_id=o)<>4 then raise exception 'duplicate fulfillment event or missing event';end if;
 if (select count(*) from public.order_payment_events where order_id=o)<>5 then raise exception 'duplicate payment or missing event';end if;
 begin perform public.get_order_payment_summary(current_setting('ops.foreign')::uuid,current_setting('ops.other_order')::uuid);raise exception 'foreign order read accepted' using errcode='XX000';exception when insufficient_privilege then null;end;
 begin insert into public.order_payment_events(business_id,order_id,request_id,event_type,amount) values(b,o,gen_random_uuid(),'received',1);raise exception 'direct write accepted' using errcode='XX000';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub',current_setting('ops.agent'),true);
do $$ begin
 begin perform public.get_order_payment_summary(current_setting('ops.business')::uuid,current_setting('ops.order')::uuid);raise exception 'agent read ledger' using errcode='XX000';exception when insufficient_privilege then null;end;
 if (select count(*) from public.order_payment_events)<>0 then raise exception 'agent read events';end if;
 begin perform public.set_order_payment_method(current_setting('ops.business')::uuid,current_setting('ops.order')::uuid,'cod');raise exception 'agent mutation' using errcode='XX000';exception when insufficient_privilege then null;end;
end $$;
reset role;
select 'PASS: local fulfillment transitions, immutable payment/COD history, scopes, retry, remittance, refund and legacy approval' as result;
rollback;
