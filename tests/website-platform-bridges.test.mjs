import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHmac} from 'node:crypto';
import ts from 'typescript';
const code=ts.transpileModule(readFileSync(new URL('../lib/website-order-input.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText;
const {normalizeWebsiteOrder}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const {mapMagentoOrder,mapOpenCartOrder,magentoOrdersUrl,oauthAuthorization,openCartOrderSql,openCartProductSql,runBridge,postOrder,validateConfig}=await import('../public/integrations/bartacare-store-bridge.mjs');
const magento={
 entity_id:41,increment_id:'0000041',store_id:1,customer_firstname:'Guest',customer_lastname:'Buyer',customer_email:'buyer@example.test',
 order_currency_code:'BDT',grand_total:1100,total_paid:1100,total_refunded:0,
 billing_address:{firstname:'Bill',lastname:'Buyer',telephone:'01700111222'},
 extension_attributes:{shipping_assignments:[{shipping:{address:{firstname:'Ship',lastname:'Buyer',telephone:'+880 1700-111222',street:['House 1','Main Road'],city:'Dhaka',country_id:'BD'}}}]},
 items:[{item_id:1,name:'Shoes',sku:'SIZE-42',qty_ordered:2,price:500,row_total:1000},{item_id:2,parent_item_id:1,name:'Shoes child',qty_ordered:2,price:0}]
};
const openCart={
 order_id:17,store_id:0,order_status_id:1,firstname:'Order',lastname:'Buyer',email:'buyer@example.test',telephone:'01700111222',
 shipping_firstname:'Ship',shipping_lastname:'Buyer',shipping_address_1:'House 1',shipping_city:'Dhaka',shipping_country:'Bangladesh',
 currency_code:'BDT',currency_value:'2.00000000',total:'525.0000'
};
const products=[{order_product_id:1,order_id:17,name:'Shoes',quantity:'2',price:'250.0000'}];
test('Magento maps one logical line not configurable child, shipping contact, currency and explicit received payment',()=>{
 const p=normalizeWebsiteOrder(mapMagentoOrder(magento));
 assert.deepEqual(p,{externalOrderId:'magento:41',customer:{name:'Ship Buyer',phone:'+8801700111222',email:'buyer@example.test',address:'House 1, Main Road, Dhaka, BD'},items:[{name:'Shoes',quantity:2,unitPrice:500,sku:'SIZE-42'}],currency:'BDT',totalAmount:1100,paymentStatus:'paid'});
});
test('Magento dynamic bundle price includes charged child rows only once',()=>{
 const p=normalizeWebsiteOrder(mapMagentoOrder({...magento,items:[{item_id:1,name:'Bundle',qty_ordered:2,price:0,row_total:0},{item_id:2,parent_item_id:1,name:'One',qty_ordered:4,price:50,row_total:200},{item_id:3,parent_item_id:1,name:'Two',qty_ordered:2,price:100,row_total:200}]}));
 assert.deepEqual(p.items,[{name:'Bundle',quantity:2,unitPrice:200}]);
 assert.equal(normalizeWebsiteOrder(mapMagentoOrder({...magento,total_paid:null})).paymentStatus,'unknown');
});
test('OpenCart converts stored base prices to checkout currency and never assumes status means payment',()=>{
 const p=normalizeWebsiteOrder(mapOpenCartOrder(openCart,products));
 assert.deepEqual(p,{externalOrderId:'opencart:17',customer:{name:'Ship Buyer',phone:'01700111222',email:'buyer@example.test',address:'House 1, Dhaka, Bangladesh'},items:[{name:'Shoes',quantity:2,unitPrice:500}],currency:'BDT',totalAmount:1050,paymentStatus:'unknown'});
 assert.throws(()=>mapOpenCartOrder({...openCart,order_status_id:0},products),/checkout/);
 assert.throws(()=>mapOpenCartOrder({...openCart,currency_value:0},products),/currency/);
});
test('bridge fails closed on malformed quantity/oversized orders; absent contacts stay null',()=>{
 const p=normalizeWebsiteOrder(mapOpenCartOrder({...openCart,shipping_firstname:'',shipping_lastname:'',telephone:'',email:'',shipping_address_1:'',shipping_city:'',shipping_country:''},products));
 assert.deepEqual(p.customer,{name:'Order Buyer',phone:null,email:null,address:null});
 assert.throws(()=>mapOpenCartOrder(openCart,[{...products[0],quantity:1.2}]),/quantity/);
 assert.throws(()=>mapOpenCartOrder(openCart,Array.from({length:21},(_,i)=>({...products[0],order_product_id:i+1}))),/items/);
});
test('Magento read-only query is paginated and scoped by store and configured start date',()=>{
 const u=magentoOrdersUrl({storeUrl:'https://store.example.test/shop',storeCode:'default',storeId:1,since:'2027-01-02 10:00:00'},25);
 assert.equal(u.pathname,'/shop/rest/default/V1/orders');
 const filters=Array.from(u.searchParams.entries()).filter(([k])=>k.includes('[filter_groups]')&&k.endsWith('[field]')).map(([,v])=>v);
 assert.deepEqual(filters,['store_id','created_at','entity_id']);
 assert.equal(u.searchParams.get('searchCriteria[filter_groups][2][filters][0][value]'),'25');
 assert.equal(u.searchParams.get('searchCriteria[sortOrders][0][field]'),'entity_id');
 assert.equal(u.searchParams.get('searchCriteria[pageSize]'),'50');
 assert.equal(u.searchParams.get('searchCriteria[currentPage]'),'1');
 assert.ok(u.searchParams.get('fields').includes('items['));
 assert.ok(!u.searchParams.get('fields').includes('payment'));
});
test('OAuth 1.0a HMAC-SHA256 signs decoded search criteria and never exposes secrets in header',()=>{
 const u=new URL('https://store.example.test/rest/default/V1/orders?z=two+words&a=1');
 const c={consumerKey:'consumer',consumerSecret:'consumer-secret',accessToken:'access',accessTokenSecret:'token-secret'};
 const h=oauthAuthorization(u,c,{nonce:'fixed',timestamp:1234});
 const pct=s=>encodeURIComponent(s).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
 const params='a=1&oauth_consumer_key=consumer&oauth_nonce=fixed&oauth_signature_method=HMAC-SHA256&oauth_timestamp=1234&oauth_token=access&oauth_version=1.0&z=two%20words';
 const sig=createHmac('sha256','consumer-secret&token-secret').update(['GET','https://store.example.test/rest/default/V1/orders',params].map(pct).join('&')).digest('base64');
 assert.ok(h.includes('oauth_signature="'+pct(sig)+'"'));assert.ok(!h.includes('secret'));
});
test('OpenCart SELECT only, scoped to store ID and completed checkout, validated SQL identifiers',()=>{
 const c={tablePrefix:'oc_',storeId:0,since:'2027-01-02 10:00:00'};
 const q=openCartOrderSql(c,23);
 assert.match(q,/^SELECT /);assert.match(q,/FROM `oc_order`/);assert.match(q,/order_status_id > 0/);assert.match(q,/store_id = 0/);assert.match(q,/order_id > 23/);assert.match(q,/LIMIT 50/);
 const p=openCartProductSql(c,[2,4]);
 assert.match(p,/^SELECT /);assert.match(p,/FROM `oc_order_product`/);assert.match(p,/order_id IN \(2,4\)/);
 assert.throws(()=>openCartOrderSql({...c,tablePrefix:'oc_`; DROP TABLE '},23));
});
const sourceOrder=(id,payload)=>({id,payload});
const makeState=()=>({version:1,source:'fixture',scanAfterId:0,delivered:{},pending:{}});
test('exact pending snapshot retries after response loss and never resends already delivered changed source',async()=>{
 const state=makeState();const sent=[];let fail=true;
 const payload1=mapMagentoOrder(magento),payload2=mapMagentoOrder({...magento,entity_id:42});
 let orders=[sourceOrder(41,payload1),sourceOrder(42,payload2)];
 const snapshots=[];
 const deps={state,save:async()=>snapshots.push(structuredClone(state)),
  page:async(after)=>orders.filter(o=>o.id>after),
  map:async(o)=>o.payload,
  send:async(p)=>{sent.push(structuredClone(p));if(fail&&p.externalOrderId==='magento:41')throw Error('response lost');},
  maxPages:1};
 let result=await runBridge(deps);
 assert.equal(result.failed,1);assert.equal(result.delivered,1);
 assert.deepEqual(state.pending['41'],payload1);assert.ok(state.delivered['42']);
 assert.ok(snapshots.some(s=>s.pending['41']?.externalOrderId==='magento:41'));
 orders=[sourceOrder(41,{...payload1,totalAmount:1200}),sourceOrder(42,{...payload2,totalAmount:1300})];
 fail=false;
 result=await runBridge(deps);
 assert.equal(result.delivered,1);
 assert.deepEqual(sent,[payload1,payload2,payload1]);
 assert.equal(Object.keys(state.pending).length,0);
});
test('completed cycle rescans lower IDs to catch OpenCart order that becomes eligible later',async()=>{
 const state=makeState();const sent=[];
 let orders=[sourceOrder(17,mapOpenCartOrder(openCart,products))];
 const deps={state,save:async()=>{},page:async(after)=>orders.filter(o=>o.id>after),map:async(o)=>o.payload,send:async(p)=>sent.push(p),maxPages:1};
 await runBridge(deps);
 orders=[sourceOrder(16,mapOpenCartOrder({...openCart,order_id:16},products.map(p=>({...p,order_id:16})))),...orders];
 await runBridge(deps);
 assert.deepEqual(sent.map(p=>p.externalOrderId),['opencart:17','opencart:16']);
});
test('dry run never sends or saves any customer data',async()=>{
 const state=makeState(),original=structuredClone(state);
 const r=await runBridge({state,save:async()=>assert.fail('saved'),page:async()=>[sourceOrder(41,mapMagentoOrder(magento))],map:async(o)=>o.payload,send:async()=>assert.fail('sent'),dryRun:true,maxPages:1});
 assert.equal(r.previewed,1);assert.deepEqual(state,original);
});
test('webhook POST uses bearer secret, never follows redirects, and accepts only successful contract responses',async()=>{
 const c={webhookUrl:'https://bc.example.test/api/website/orders/webhook/11111111-1111-4111-8111-111111111111',webhookToken:'bcwo_'+'a'.repeat(43)};
 let seen;
 await postOrder(c,mapMagentoOrder(magento),async(url,init)=>{seen={url,init};return Response.json({orderId:'1',status:'pending',duplicate:false},{status:201})});
 assert.equal(seen.init.method,'POST');assert.equal(seen.init.redirect,'error');assert.equal(seen.init.headers.Authorization,'Bearer '+c.webhookToken);
 assert.equal(JSON.parse(seen.init.body).externalOrderId,'magento:41');
 for(const status of [200,401,409])await assert.rejects(postOrder(c,mapMagentoOrder(magento),async()=>Response.json({error:'not okay'},{status})),/Webhook/);
});
test('config validates HTTPS paths and minimum scoped fields before any network access',()=>{
 const c={platform:'magento',storeUrl:'https://store.example.test',storeCode:'default',storeId:1,since:'2027-01-02 10:00:00',stateFile:'/srv/private/state.json',webhookUrl:'https://bc.example.test/api/website/orders/webhook/11111111-1111-4111-8111-111111111111',webhookToken:'bcwo_'+'a'.repeat(43),consumerKey:'a',consumerSecret:'b',accessToken:'c',accessTokenSecret:'d'};
 assert.equal(validateConfig(c).platform,'magento');
 assert.throws(()=>validateConfig({...c,webhookUrl:'http://bc.example.test/api/website/orders/webhook/11111111-1111-4111-8111-111111111111'}),/HTTPS/);
 assert.throws(()=>validateConfig({...c,storeUrl:'https://username:password@store.example.test'}),/HTTPS/);
 assert.throws(()=>validateConfig({...c,storeId:undefined}),/storeId/);
});
test('credential failure preserves first snapshot and stops submissions',async()=>{
 const state=makeState();const sent=[];
 const payload1=mapMagentoOrder(magento),payload2=mapMagentoOrder({...magento,entity_id:42});
 const result=await runBridge({state,save:async()=>{},page:async()=>[sourceOrder(41,payload1),sourceOrder(42,payload2)],map:async(o)=>o.payload,
  send:async p=>{sent.push(p);const e=Error('auth');e.credentialFailed=true;throw e;},maxPages:1});
 assert.equal(result.credentialFailed,true);assert.equal(result.failed,1);
 assert.deepEqual(sent,[payload1]);assert.deepEqual(state.pending['41'],payload1);
 assert.equal(state.scanAfterId,0);assert.equal(Object.keys(state.delivered).length,0);
});
test('private OpenCart CLI dry run executes SELECT-only fake mysql responses, never creates state or posts',async()=>{
 const {mkdtemp,writeFile,chmod,rm,readdir}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const {spawnSync}=await import('node:child_process');
 const {fileURLToPath}=await import('node:url');
 const dir=await mkdtemp(join(tmpdir(),'bc-bridge-'));
 try{
  const mysql=join(dir,'mysql'),optionFile=join(dir,'mysql.cnf'),configFile=join(dir,'config.json'),stateFile=join(dir,'state.json');
  // A synthetic mysql client: validates the actual command lines, then emits the
  // same JSON_OBJECT rows that the real read-only SELECT would return.
  await writeFile(mysql,'#!/usr/bin/env node\n'+
    'const a=process.argv.slice(2); if(!a[0].startsWith("--defaults-file=")||a.some(x=>x.includes("password=")))process.exit(7);'+
    'const q=a.find(x=>x.startsWith("--execute=")); if(!q?.startsWith("--execute=SELECT JSON_OBJECT"))process.exit(8);'+
    'if(q.includes("FROM `oc_order_product`")&&q.includes("order_id IN (17)"))console.log('+JSON.stringify(JSON.stringify(products[0]))+');'+
    'else if(q.includes("FROM `oc_order`")&&q.includes("store_id = 0")&&q.includes("order_status_id > 0"))console.log('+JSON.stringify(JSON.stringify(openCart))+');else process.exit(9);\n',{mode:0o700});
  await chmod(mysql,0o700);await writeFile(optionFile,'[client]\nuser=fixture\n',{mode:0o600});
  await writeFile(configFile,JSON.stringify({platform:'opencart',mysqlOptionFile:optionFile,tablePrefix:'oc_',storeId:0,since:'2027-01-02 10:00:00',webhookUrl:'https://fixture.invalid/api/website/orders/webhook/11111111-1111-4111-8111-111111111111',webhookToken:'bcwo_'+'a'.repeat(43),stateFile}),{mode:0o600});
  const script=fileURLToPath(new URL('../public/integrations/bartacare-store-bridge.mjs',import.meta.url));
  const r=spawnSync(process.execPath,[script,configFile,'--dry-run'],{encoding:'utf8',env:{...process.env,PATH:dir+':'+process.env.PATH},timeout:20_000});
  assert.equal(r.status,0,r.stderr);
  const result=JSON.parse(r.stdout);
  assert.equal(result.previewed,1);assert.equal(result.invalid,0);assert.equal(result.delivered,0);
  assert.ok(!r.stdout.includes('Buyer')&&!r.stdout.includes('buyer@example.test'));
  assert.ok(!(await readdir(dir)).includes('state.json'));
  await chmod(configFile,0o644);
  const invalid=spawnSync(process.execPath,[script,configFile,'--dry-run'],{encoding:'utf8',timeout:10_000});
  assert.equal(invalid.status,1);assert.ok(!invalid.stderr.includes('bcwo_'));
 }finally{await rm(dir,{recursive:true,force:true});}
});
