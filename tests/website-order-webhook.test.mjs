import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const js=ts.transpileModule(readFileSync(new URL('../lib/website-order-input.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText;
const {normalizeWebsiteOrder,readWebsiteOrderToken,hashWebsiteOrderToken,readBoundedJson}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
const order={externalOrderId:'web-101',customer:{name:'Test customer',phone:'+880 1700-000000',email:'test@example.com',address:'Test Road, Dhaka'},items:[{name:'Product A',quantity:2,unitPrice:99.5,sku:'A-1'},{name:'Product B',quantity:1,unitPrice:0}],currency:'bdt',totalAmount:249,paymentStatus:'paid'};
test('normalizes a complete multi-item checkout order and keeps reported total separate from product prices',()=>{
 const value=normalizeWebsiteOrder(order);
 assert.equal(value.currency,'BDT');
 assert.equal(value.customer.phone,'+8801700000000');
 assert.equal(value.items.length,2);
 assert.equal(value.totalAmount,249);
 assert.equal(value.paymentStatus,'paid');
 assert.equal(value.externalOrderId,'web-101');
});
test('missing optional contact and payment fields stay null/unknown, not fabricated',()=>{
 const value=normalizeWebsiteOrder({externalOrderId:'2',customer:{name:'Guest'},items:[{name:'Test',quantity:1,unitPrice:10}],currency:'USD',totalAmount:10});
 assert.deepEqual(value.customer,{name:'Guest',phone:null,email:null,address:null});
 assert.equal(value.paymentStatus,'unknown');
});
test('reject unknown or dangerous fields, invalid values, status override and payment secrets',()=>{
 for(const candidate of [
 {...order,status:'confirmed'},{...order,businessId:'attacker'},{...order,connectionId:'attacker'},
 {...order,customer:{...order.customer,cardNumber:'not allowed'}},{...order,customer:{...order.customer,phone:'123abc'}},{...order,customer:{...order.customer,email:'invalid'}},{...order,customer:{name:''}},
 {...order,externalOrderId:''},{...order,externalOrderId:'x\nY'},{...order,paymentStatus:'approved'},{...order,paymentMethod:'not needed'},{...order,currency:'BD'},
 {...order,totalAmount:-1},{...order,totalAmount:1.001},{...order,items:[]},{...order,items:[{name:'Test',quantity:1.5,unitPrice:10}]},{...order,items:[{name:'Test',quantity:1,unitPrice:1.001}]},{...order,items:[{name:'Test',quantity:1,unitPrice:10,taxCard:'secret'}]}
 ])assert.throws(()=>normalizeWebsiteOrder(candidate),JSON.stringify(candidate));
});
test('accepts only bearer header with a 256-bit order-specific token',()=>{
 const token='bcwo_'+'a'.repeat(43);
 assert.equal(readWebsiteOrderToken('Bearer '+token),token);
 assert.match(hashWebsiteOrderToken(token),/^[0-9a-f]{64}$/);
 for(const value of [null,'Bearer '+token+'X','Basic '+token,token,'Bearer sf_'+'a'.repeat(43)])assert.equal(readWebsiteOrderToken(value),null);
});
test('bounded JSON refuses non-JSON, malformed and oversize stream bodies before parsing',async()=>{
 assert.deepEqual(await readBoundedJson(new Request('https://example.test',{method:'POST',headers:{'content-type':'application/json'},body:'{"ok":true}'}),100),{ok:true});
 await assert.rejects(readBoundedJson(new Request('https://example.test',{method:'POST',body:'{}'}),100),/JSON/);
 await assert.rejects(readBoundedJson(new Request('https://example.test',{method:'POST',headers:{'content-type':'application/json'},body:'{'}),100),/JSON/);
 await assert.rejects(readBoundedJson(new Request('https://example.test',{method:'POST',headers:{'content-type':'application/json'},body:'a'.repeat(101)}),100),/large/);
});

import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
function moduleFrom(path,imports={}){
 const mod={exports:{}};
 const code=ts.transpileModule(readFileSync(new URL(path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('exports','module','require',code)(mod.exports,mod,id=>imports[id]??require(id));
 return mod.exports;
}
const inputModule=moduleFrom('../lib/website-order-input.ts');
const site='11111111-1111-4111-8111-111111111111',business='22222222-2222-4222-8222-222222222222',user='33333333-3333-4333-8333-333333333333';
const token='bcwo_'+'a'.repeat(43);
const jsonRequest=(body,auth)=>new Request('https://example.test/api/website/orders/webhook/'+site,{method:'POST',headers:{'content-type':'application/json',...(auth?{authorization:auth}:{}),'x-business-id':business},body:JSON.stringify(body)});
const nextServer={'NextResponse':{json:(data,init)=>Response.json(data,init)}};
test('webhook route authenticates header, sends only normalized payload and token hash to service RPC, returns no PII',async()=>{
 const calls=[];
 const db={rpc:async(name,args)=>{calls.push([name,args]);return {data:{orderId:'1000001',status:'pending',duplicate:false},error:null}}};
 const route=moduleFrom('../app/api/website/orders/webhook/[connectionId]/route.ts',{'next/server':nextServer,'@/lib/website-order-input':inputModule,'@/lib/telegram-server':{adminDb:()=>db}});
 const oldUrl=process.env.NEXT_PUBLIC_SUPABASE_URL,oldKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
 try{
  process.env.NEXT_PUBLIC_SUPABASE_URL='https://fixture.invalid';process.env.SUPABASE_SERVICE_ROLE_KEY='fixture';
  const params={params:Promise.resolve({connectionId:site})};
  let response=await route.POST(jsonRequest(order,null),params);
  assert.equal(response.status,401);assert.equal(calls.length,0);
  response=await route.POST(jsonRequest({...order,businessId:business},'Bearer '+token),params);
  assert.equal(response.status,400);assert.equal(calls.length,0);
  response=await route.POST(jsonRequest(order,'Bearer '+token),params);
  assert.equal(response.status,201);assert.equal(response.headers.get('cache-control'),'no-store');
  assert.deepEqual(await response.json(),{orderId:'1000001',status:'pending',duplicate:false});
  assert.equal(calls.length,1);assert.equal(calls[0][0],'intake_website_order');
  assert.deepEqual(calls[0][1],{p_connection_id:site,p_token_hash:hashWebsiteOrderToken(token),p_input:normalizeWebsiteOrder(order)});
  for(const [result,status] of [[{error:'unauthorized'},401],[{error:'conflict'},409],[{orderId:'1000001',status:'confirmed',duplicate:true},200]]){
   db.rpc=async()=>({data:result,error:null});
   response=await route.POST(jsonRequest(order,'Bearer '+token),params);
   assert.equal(response.status,status);
  }
 }finally{
  if(oldUrl===undefined)delete process.env.NEXT_PUBLIC_SUPABASE_URL;else process.env.NEXT_PUBLIC_SUPABASE_URL=oldUrl;
  if(oldKey===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=oldKey;
 }
});

test('setup route restricts owner/admin, scopes sites and credential metadata, reveals only newly generated secret',async()=>{
 let role='agent';const queries=[],calls=[];
 const db={
  auth:{getUser:async()=>({data:{user:{id:user}},error:null})},
  from(table){
   const q={table,selected:'',filters:[],select(columns){this.selected=columns;return this},eq(key,value){this.filters.push([key,value]);return this},neq(key,value){this.filters.push([key,value]);return this},order(){return this},maybeSingle(){queries.push(this);return Promise.resolve({data:{role},error:null})},then(resolve){queries.push(this);resolve({data:table==='website_sync_connections'?[{id:site,website_url:'https://fixture.invalid/',status:'active'}]:[{connection_id:site,updated_at:'now'}],error:null})}};
   return q;
  },
  async rpc(name,args){calls.push([name,args]);return {data:true,error:null}}
 };
 const route=moduleFrom('../app/api/website/orders/setup/route.ts',{'next/server':nextServer,'@/lib/website-order-input':inputModule,'@/lib/telegram-server':{adminDb:()=>db},'@/lib/support-channel-credentials':{encryptChannelCredential(){throw Error('unexpected encryption')}}});
 const oldUrl=process.env.NEXT_PUBLIC_SUPABASE_URL,oldKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
 const headers={'authorization':'Bearer session-fixture','x-business-id':business,'content-type':'application/json'};
 const get=()=>new Request('https://example.test/api/website/orders/setup',{headers});
 const post=(body)=>new Request('https://example.test/api/website/orders/setup',{method:'POST',headers,body:JSON.stringify(body)});
 try{
  process.env.NEXT_PUBLIC_SUPABASE_URL='https://fixture.invalid';process.env.SUPABASE_SERVICE_ROLE_KEY='fixture';
  assert.equal((await route.GET(get())).status,403);
  assert.equal((await route.POST(post({connectionId:site,action:'rotate'}))).status,403);
  assert.equal(calls.length,0);
  role='admin';
  const response=await route.GET(get());
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{connections:[{id:site,websiteUrl:'https://fixture.invalid/',status:'active',enabled:true,updatedAt:'now',platform:'custom'}]});
  const creds=queries.find(q=>q.table==='website_order_credentials');
  assert.equal(creds.selected,'connection_id,updated_at,platform');assert.ok(creds.filters.some(([k,v])=>k==='business_id'&&v===business));
  const siteRead=queries.find(q=>q.table==='website_sync_connections');
  assert.ok(siteRead.filters.some(([k,v])=>k==='business_id'&&v===business));
  assert.equal((await route.POST(post({connectionId:site,action:'rotate',businessId:'wrong'}))).status,400);
  const created=await route.POST(post({connectionId:site,action:'rotate'}));assert.equal(created.status,200);
  const createdBody=await created.json();assert.match(createdBody.secret,/^bcwo_[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(calls[0],['configure_website_order_platform',{p_business_id:business,p_connection_id:site,p_actor_id:user,p_token_hash:hashWebsiteOrderToken(createdBody.secret),p_platform:'custom',p_signing_ciphertext:null}]);
  const disabled=await (await route.POST(post({connectionId:site,action:'disable'}))).json();
  assert.equal(disabled.enabled,false);assert.equal('secret' in disabled,false);assert.equal(calls[1][1].p_token_hash,null);
 }finally{
  if(oldUrl===undefined)delete process.env.NEXT_PUBLIC_SUPABASE_URL;else process.env.NEXT_PUBLIC_SUPABASE_URL=oldUrl;
  if(oldKey===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=oldKey;
 }
});
