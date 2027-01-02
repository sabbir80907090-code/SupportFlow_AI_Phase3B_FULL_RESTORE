import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url);
function moduleFrom(path,imports={}){
 const mod={exports:{}};
 const code=ts.transpileModule(readFileSync(new URL(path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('exports','module','require',code)(mod.exports,mod,id=>imports[id]??require(id));
 return mod.exports;
}
const input=moduleFrom('../lib/website-order-input.ts');
const adapter=()=>moduleFrom('../lib/website-platform-orders.ts',{'./website-order-input':input});
const woo={id:101,currency:'BDT',status:'processing',date_paid:null,payment_method:'cod',total:'259.75',billing:{first_name:'Buyer',last_name:'Name',phone:'+8801700000001',email:'buyer@example.test',address_1:'Old street'},shipping:{first_name:'Receiver',last_name:'Name',address_1:'New road',city:'Dhaka',postcode:'1000',country:'BD'},line_items:[{name:'Shirt',quantity:2,price:100,subtotal:'200.00',total:'190.00',sku:'S-1'},{name:'Gift',quantity:1,price:'0.00',sku:''}]};
const shop={id:820982911946154508,admin_graphql_api_id:'gid://shopify/Order/820982911946154508',currency:'USD',presentment_currency:'CAD',total_price:'29.95',current_total_price:'27.95',total_price_set:{shop_money:{amount:'29.95',currency_code:'USD'},presentment_money:{amount:'40.00',currency_code:'CAD'}},financial_status:'partially_paid',email:'checkout@example.test',customer:{first_name:'Buyer',last_name:'Name',default_address:{address1:'Old profile address'}},shipping_address:{name:'Recipient Name',phone:'+1 (555) 123-4567',address1:'New avenue',address2:'Unit 2',city:'Seattle',province:'WA',zip:'98101',country:'United States'},billing_address:{name:'Buyer Name',address1:'Billing address'},line_items:[{name:'Hat - Blue',title:'Hat',quantity:2,price:'12.00',price_set:{shop_money:{amount:'12.00',currency_code:'USD'},presentment_money:{amount:'15.00',currency_code:'CAD'}},sku:'H-BLU'}]};
test('WooCommerce maps native checkout snapshot, delivery address and prices; COD processing remains unpaid',()=>{
 const {normalizeNativeWebsiteOrder}=adapter();
 assert.deepEqual(normalizeNativeWebsiteOrder('woocommerce',woo),{externalOrderId:'101',customer:{name:'Receiver Name',phone:'+8801700000001',email:'buyer@example.test',address:'New road, Dhaka, 1000, BD'},items:[{name:'Shirt',quantity:2,unitPrice:100,sku:'S-1'},{name:'Gift',quantity:1,unitPrice:0}],currency:'BDT',totalAmount:259.75,paymentStatus:'unpaid'});
});
test('Shopify uses exact GID digits beyond JS safe integer and shop currency, not presentment currency or current total',()=>{
 const {normalizeNativeWebsiteOrder}=adapter();
 assert.deepEqual(normalizeNativeWebsiteOrder('shopify',shop),{externalOrderId:'820982911946154508',customer:{name:'Recipient Name',phone:'+15551234567',email:'checkout@example.test',address:'New avenue, Unit 2, Seattle, WA, 98101, United States'},items:[{name:'Hat - Blue',quantity:2,unitPrice:12,sku:'H-BLU'}],currency:'USD',totalAmount:29.95,paymentStatus:'partially_paid'});
});
test('missing optional fields stay unknown; do not use customer default address as a delivery address',()=>{
 const {normalizeNativeWebsiteOrder}=adapter();
 const result=normalizeNativeWebsiteOrder('shopify',{id:42,currency:'USD',total_price:'4.50',customer:{first_name:'Ada',default_address:{address1:'Not selected for delivery'}},line_items:[{title:'Pen',price:'4.50',quantity:1}]});
 assert.deepEqual(result.customer,{name:'Ada',phone:null,email:null,address:null});
 assert.equal(result.paymentStatus,'unknown');
 assert.deepEqual(result.items,[{name:'Pen',quantity:1,unitPrice:4.5}]);
});
test('optional invalid phone format is omitted with no invented digits, and valid fallback checkout phone can be used',()=>{
 const {normalizeNativeWebsiteOrder}=adapter();
 const order={...shop,shipping_address:{...shop.shipping_address,phone:'555-555-SHIP'},phone:'+1 555 222 3333'};
 assert.equal(normalizeNativeWebsiteOrder('shopify',order).customer.phone,'+15552223333');
 assert.equal(normalizeNativeWebsiteOrder('shopify',{...order,phone:null}).customer.phone,null);
});
test('WooCommerce payment only marked paid for valid explicitly reported payment date; ambiguous statuses remain unknown',()=>{
 const {normalizeNativeWebsiteOrder}=adapter();
 for(const [change,expected] of [[{payment_method:'card',date_paid:'2026-12-30T13:00:00'},'paid'],[{payment_method:'card',date_paid_gmt:'2026-12-30T13:00:00Z'},'paid'],[{payment_method:'card',date_paid:'not a date'},'unknown'],[{payment_method:'card',status:'completed'},'unknown'],[{date_paid:'2026-12-30T13:00:00'},'unpaid'],[{status:'completed',date_paid:'2026-12-30T13:00:00'},'unknown'],[{status:'on-hold',date_paid:'2026-12-30T13:00:00'},'pending'],[{payment_method:'card',status:'on-hold'},'pending'],[{status:'failed'},'failed'],[{status:'refunded'},'refunded'],[{status:'pending'},'unpaid']]){
  assert.equal(normalizeNativeWebsiteOrder('woocommerce',{...woo,...change}).paymentStatus,expected);
 }
});
test('Shopify handles restricted and explicit financial status without inventing settlement',()=>{
 const {normalizeNativeWebsiteOrder}=adapter();
 for(const [status,expected] of [['paid','paid'],['authorized','authorized'],['pending','pending'],['partially_refunded','partially_refunded'],['refunded','refunded'],['voided','unknown'],['future','unknown'],[null,'unknown']])assert.equal(normalizeNativeWebsiteOrder('shopify',{...shop,financial_status:status}).paymentStatus,expected);
});
test('reject missing customer name instead of fabricating identity, missing required price/total, unsafe ID and mixed currency',()=>{
 const {normalizeNativeWebsiteOrder}=adapter();
 for(const candidate of [null,[],{...shop,customer:null,shipping_address:null,billing_address:null},{...shop,admin_graphql_api_id:null},{...shop,id:42},{...shop,id:42,admin_graphql_api_id:'gid://shopify/Product/42'},{...shop,total_price:'',total_price_set:null},{...shop,total_price:'29.951',total_price_set:null},{...shop,total_price:'1e2',total_price_set:null},{...shop,total_price:'29.95',total_price_set:{shop_money:{amount:'29.95',currency_code:'CAD'}}},{...shop,total_price:'1.00'},{...shop,line_items:[{name:'Hat',quantity:2,price:undefined}]},{...shop,line_items:[{name:'Hat',quantity:0,price:'12.00'}]},{...shop,line_items:[{name:'Hat',quantity:1,price_set:{presentment_money:{amount:'1.00',currency_code:'CAD'}}}]},{...shop,line_items:[{...shop.line_items[0],price_set:{shop_money:{amount:'12.00',currency_code:'CAD'}}}]},{...shop,line_items:Array(21).fill(shop.line_items[0])}])assert.throws(()=>normalizeNativeWebsiteOrder('shopify',candidate));
 for(const candidate of [{...woo,id:-1},{...woo,status:'checkout-draft'},{...woo,status:'draft'},{...woo,total:'NaN'},{...woo,total:'1000000000000'},{...woo,total:'-1.00'},{...woo,line_items:[{name:'Hat',quantity:2,total:'12.00'}]}])assert.throws(()=>normalizeNativeWebsiteOrder('woocommerce',candidate));
});
test('exact signed raw bytes required: wrong keys, edits, missing signature, malformed/ambiguous base64 rejected',()=>{
 const {verifyNativeWebsiteSignature}=adapter();
 const raw=Buffer.from('{\n "name": "শার্ট", "qty": 1\n}');
 const secret='test-fixture-secret';
 const hmac=createHmac('sha256',secret).update(raw).digest('base64');
 for(const platform of ['shopify','woocommerce']){
  assert.equal(verifyNativeWebsiteSignature(platform,raw,hmac,secret),true);
  assert.equal(verifyNativeWebsiteSignature(platform,Buffer.from(JSON.stringify(JSON.parse(raw))),hmac,secret),false);
  assert.equal(verifyNativeWebsiteSignature(platform,raw,hmac,'wrong-secret'),false);
  assert.equal(verifyNativeWebsiteSignature(platform,raw,hmac,''),false);
  for(const bad of [null,'',hmac.slice(0,-1),hmac+'=',hmac+','+hmac,' '+hmac,hmac.replace(/=$/,'_'),'a'.repeat(43)+'='])assert.equal(verifyNativeWebsiteSignature(platform,raw,bad,secret),false);
 }
});
