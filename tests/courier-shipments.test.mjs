import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
import {NextRequest,NextResponse} from 'next/server.js';
const require=createRequire(import.meta.url);
function moduleFrom(path,imports={}){
 const mod={exports:{}},code=ts.transpileModule(readFileSync(new URL(path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('exports','module','require',code)(mod.exports,mod,id=>imports[id]??require(id));
 return mod.exports;
}
const redx=moduleFrom('../lib/courier-redx.ts'),config=moduleFrom('../lib/courier-config.ts'),input=moduleFrom('../lib/website-order-input.ts');
const business='11111111-1111-4111-8111-111111111111',orderId='22222222-2222-4222-8222-222222222222',actor='33333333-3333-4333-8333-333333333333',shipmentId='44444444-4444-4444-8444-444444444444';
const draft=redx.normalizeRedxDraft({recipientName:'Synthetic customer',recipientPhone:'+880 1700-000000',recipientAddress:'Fixture address Dhaka',deliveryAreaId:12,pickupStoreId:7,weightGrams:500,codAmount:350,declaredValue:500,closedBox:true,instruction:''});
const selection={deliveryArea:'Synthetic area',pickupStore:'Synthetic store',pickupAreaId:1},quote={deliveryCharge:60,codCharge:4};
const invoice='BC-44444444444444448444444444444444',trackingId='TEST-123';
test('draft requires explicit COD including zero, recipient information, positive weight, known area/store IDs and closed box preference',()=>{
 assert.equal(draft.recipientPhone,'01700000000');
 assert.equal(redx.normalizeRedxDraft({...draft,codAmount:0}).codAmount,0);
 for(const invalid of [{...draft,codAmount:undefined},{...draft,codAmount:-1},{...draft,codAmount:1.123},{...draft,recipientPhone:'123'},{...draft,recipientName:''},{...draft,recipientAddress:''},{...draft,weightGrams:0},{...draft,pickupStoreId:0},{...draft,closedBox:'yes'},{...draft,provider:'other'}])assert.throws(()=>redx.normalizeRedxDraft(invalid));
});
test('REDX choices/fee/booking use only documented official endpoints and minimal fields with secret header; validate actual tracking response',async()=>{
 const calls=[];
 const reply=(body,status=200)=>Response.json(body,{status});
 const fetcher=async(url,opts)=>{calls.push({url,opts});if(url.endsWith('/areas'))return reply({areas:[{id:12,name:selection.deliveryArea,division_name:'Dhaka'}]});if(url.endsWith('/pickup/stores'))return reply({pickup_stores:[{id:7,name:selection.pickupStore,area_id:1,area_name:'Fixture',address:'Fixture pickup'}]});if(url.includes('/charge/charge_calculator?'))return reply(quote);if(url.endsWith('/parcel'))return reply({tracking_id:trackingId});throw Error('Unexpected endpoint');};
 const choices=await redx.getRedxChoices('test-token',fetcher);
 assert.deepEqual(redx.resolveRedxSelection(draft,choices),selection);
 assert.deepEqual(await redx.getRedxQuote('test-token',draft,selection,fetcher),quote);
 assert.deepEqual(await redx.createRedxParcel('test-token',invoice,draft,selection,fetcher),{trackingId});
 assert.ok(calls.every(c=>c.url.startsWith('https://openapi.redx.com.bd/v1.0.0-beta/')&&c.opts.headers['API-ACCESS-TOKEN']==='Bearer test-token'&&c.opts.redirect==='error'));
 const booking=calls.find(c=>c.opts.method==='POST');assert.equal(calls.filter(c=>c.opts.method==='POST').length,1);
 assert.deepEqual(JSON.parse(booking.opts.body),{customer_name:draft.recipientName,customer_phone:draft.recipientPhone,delivery_area:selection.deliveryArea,delivery_area_id:12,customer_address:draft.recipientAddress,merchant_invoice_id:invoice,cash_collection_amount:'350',parcel_weight:'500',value:'500',is_closed_box:true,pickup_store_id:7});
 for(const response of [{}, {tracking_id:null},{tracking_id:'../evil'},{tracking_id:'ok'}])await assert.rejects(redx.createRedxParcel('test-token',invoice,draft,selection,async()=>reply(response,response.tracking_id==='ok'?500:200)));
});
test('REDX tracking must match both tracking number and merchant invoice, never infer local payment from provider paid',async()=>{
 const fetcher=async(url,opts)=>{assert.match(url,/\/parcel\/info\/TEST-123$/);assert.equal(opts.method,'GET');return Response.json({parcel:{tracking_id:trackingId,merchant_invoice_id:invoice,status:'paid',charge:50,customer_name:'never returned'}})};
 assert.deepEqual(await redx.readRedxParcel('token',trackingId,invoice,fetcher),{trackingId,providerStatus:'paid',trackingState:'unknown',charge:50});
 assert.equal(redx.redxTrackingState('agent-returning'),'returning');assert.equal(redx.redxTrackingState('delivered'),'delivered');
 await assert.rejects(redx.readRedxParcel('token',trackingId,invoice,async()=>Response.json({parcel:{tracking_id:trackingId,merchant_invoice_id:'different',status:'delivered'}})));
});
test('signed review is actor/workspace/order/draft/price bound and expires',()=>{
 const now=1760000000000,ctx={business,orderId,actor,connectionUpdatedAt:'version'};const token=redx.signedCourierQuote(ctx,draft,selection,quote,'secret',now);
 assert.equal(redx.validCourierQuote(token,ctx,draft,selection,quote,'secret',now+1000),true);
 for(const args of [[{...ctx,actor:'other'},draft,selection,quote,'secret',now],[ctx,{...draft,codAmount:0},selection,quote,'secret',now],[ctx,draft,selection,{...quote,codCharge:0},'secret',now],[ctx,draft,selection,quote,'other secret',now],[ctx,draft,selection,quote,'secret',now+300000]])assert.equal(redx.validCourierQuote(token,...args),false);
});
test('booking route gates access/quote, reserves before provider, blocks duplicate and makes uncertain response nonretryable',async()=>{
 let authorized=true,shipment=null,providerCalls=0,failProvider=false,orderStatus='confirmed',method='cod',sourcePaid=null,events=[];
 const order={id:orderId,business_id:business,order_number:'1',status:'confirmed',total_amount:500,currency:'BDT',local_payment_method:'cod',payment_status:null,fulfillment_status:'packing'};
 const db={
  from(table){
   const filters={};
   return {select(){return this},eq(k,v){filters[k]=v;return this},maybeSingle(){events.push(['read',table,filters]);assert.equal(filters.business_id,business);if(table==='orders')return Promise.resolve({data:filters.id===orderId?{...order,status:orderStatus,local_payment_method:method,payment_status:sourcePaid}:null,error:null});if(table==='courier_shipments')return Promise.resolve({data:shipment,error:null});if(table==='courier_connections')return Promise.resolve({data:{credentials_ciphertext:'encrypted',updated_at:'version'},error:null});throw Error('unexpected query');}};
  },
  async rpc(name,args){events.push(['rpc',name,args]);assert.equal(args.p_business_id,business);
   if(name==='reserve_courier_shipment'){assert.equal(args.p_order_id,orderId);assert.equal(args.p_actor,actor);if(shipment)return {data:{error:'exists'}};shipment={id:shipmentId,merchant_invoice_id:invoice,booking_state:'submitting',provider:'redx',mode:'api'};return {data:{id:shipmentId,merchantInvoiceId:invoice},error:null};}
   if(name==='finish_courier_booking'){assert.equal(args.p_shipment_id,shipmentId);shipment={...shipment,booking_state:args.p_tracking_id?'booked':'needs_review',tracking_id:args.p_tracking_id};return {data:true,error:null};}
   throw Error('unexpected rpc');
  }
 };
 const adapter={...redx,getRedxChoices:async()=>({areas:[{id:12,name:selection.deliveryArea,division:'Dhaka'}],stores:[{id:7,name:selection.pickupStore,areaId:1,areaName:'Fixture',address:'Fixture'}]}),getRedxQuote:async()=>quote,createRedxParcel:async(token,receivedInvoice)=>{assert.equal(shipment.booking_state,'submitting');assert.equal(receivedInvoice,invoice);providerCalls++;events.push(['provider']);if(failProvider)throw Error('timeout');return {trackingId}}};
 const route=moduleFrom('../app/api/couriers/shipments/route.ts',{'next/server':{NextResponse},'@/lib/courier-auth':{authorizeCourierManager:async()=>authorized?{businessId:business,userId:actor,db}:null},'@/lib/support-channel-credentials':{decryptChannelCredential:(_,binding)=>{assert.equal(binding,'courier:'+business+':redx');return JSON.stringify({access_token:'test-token'})}},'@/lib/courier-config':config,'@/lib/website-order-input':input,'@/lib/courier-redx':adapter});
 const request=body=>new NextRequest('https://fixture.invalid/api/couriers/shipments?businessId='+business+'&orderId='+orderId,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 const old=process.env.SUPPORTFLOW_CREDENTIAL_ENCRYPTION_KEY;process.env.SUPPORTFLOW_CREDENTIAL_ENCRYPTION_KEY='test-signature-secret';
 try{
  authorized=false;assert.equal((await route.POST(request({action:'quote',draft}))).status,403);assert.equal(events.length,0);authorized=true;
  orderStatus='pending';assert.equal((await route.POST(request({action:'quote',draft}))).status,422);orderStatus='confirmed';
  method='unknown';assert.equal((await route.POST(request({action:'quote',draft}))).status,422);method='cod';
  sourcePaid='paid';assert.equal((await route.POST(request({action:'quote',draft}))).status,422);sourcePaid=null;
  const reviewResponse=await route.POST(request({action:'quote',draft}));assert.equal(reviewResponse.status,200);const review=await reviewResponse.json();assert.equal(providerCalls,0);
  assert.equal((await route.POST(request({action:'book',...review}))).status,409);
  assert.equal((await route.POST(request({action:'book',confirm:true,...review,draft:{...draft,codAmount:1}}))).status,409);
  assert.equal((await route.POST(request({action:'book',confirm:true,...review}))).status,201);
  assert.equal(providerCalls,1);assert.equal(shipment.booking_state,'booked');assert.ok(events.findIndex(x=>x[1]==='reserve_courier_shipment')<events.findIndex(x=>x[0]==='provider'));
  assert.equal((await route.POST(request({action:'book',confirm:true,...review}))).status,409);assert.equal(providerCalls,1);
  shipment=null;failProvider=true;const quote2=await (await route.POST(request({action:'quote',draft}))).json();
  assert.equal((await route.POST(request({action:'book',confirm:true,...quote2}))).status,409);assert.equal(shipment.booking_state,'needs_review');
  assert.equal((await route.POST(request({action:'book',confirm:true,...quote2}))).status,409);assert.equal(providerCalls,2);
 }finally{if(old===undefined)delete process.env.SUPPORTFLOW_CREDENTIAL_ENCRYPTION_KEY;else process.env.SUPPORTFLOW_CREDENTIAL_ENCRYPTION_KEY=old;}
});
