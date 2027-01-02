import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createHmac } from 'node:crypto';
import ts from 'typescript';
const require=createRequire(import.meta.url);
function load(path,imports={}){
 const mod={exports:{}};
 const code=ts.transpileModule(readFileSync(new URL(path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('exports','module','require',code)(mod.exports,mod,id=>imports[id]??require(id));
 return mod.exports;
}
const input=load('../lib/website-order-input.ts');
const cipher=load('../lib/support-channel-credentials.ts');
const site='11111111-1111-4111-8111-111111111111',business='22222222-2222-4222-8222-222222222222',actor='33333333-3333-4333-8333-333333333333';
const normalized={externalOrderId:'123',customer:{name:'Fixture',phone:null,email:null,address:null},items:[{name:'Widget',quantity:1,unitPrice:25}],currency:'BDT',totalAmount:25,paymentStatus:'unknown'};
const next={'NextResponse':class extends Response { static json(data,init){return Response.json(data,init)} }};
const headers={'authorization':'Bearer fixture','x-business-id':business,'content-type':'application/json'};
function env(fn){return async()=>{const keys=['NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPPORTFLOW_CREDENTIAL_ENCRYPTION_KEY'];const old=keys.map(k=>process.env[k]);Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:'https://fixture.invalid',SUPABASE_SERVICE_ROLE_KEY:'fixture',SUPPORTFLOW_CREDENTIAL_ENCRYPTION_KEY:Buffer.alloc(32,9).toString('base64')});try{await fn()}finally{keys.forEach((k,i)=>old[i]===undefined?delete process.env[k]:process.env[k]=old[i]);}}}
test('platform setup binds a fresh internal token hash and encrypted native key; client never gets the internal credential',env(async()=>{
 const calls=[];let role='owner';
 const db={auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},from:()=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:{role},error:null})}),rpc:async(name,args)=>{calls.push([name,args]);return {data:true,error:null}}};
 const route=load('../app/api/website/orders/setup/route.ts',{'next/server':next,'@/lib/website-order-input':input,'@/lib/telegram-server':{adminDb:()=>db},'@/lib/support-channel-credentials':cipher});
 const request=body=>route.POST(new Request('https://fixture.invalid',{method:'POST',headers,body:JSON.stringify(body)}));
 let r=await request({connectionId:site,action:'rotate',platform:'woocommerce'});
 assert.equal(r.status,200);let body=await r.json();assert.equal(body.platform,'woocommerce');assert.ok(body.secret);
 let [name,args]=calls[0];assert.equal(name,'configure_website_order_platform');assert.equal(args.p_platform,'woocommerce');assert.equal(args.p_token_hash.length,64);assert.notEqual(args.p_token_hash,input.hashWebsiteOrderToken(body.secret));assert.equal(cipher.decryptChannelCredential(args.p_signing_ciphertext,'website-order:'+business+':'+site+':woocommerce'),body.secret);
 const signingKey='shopify-fixture-key-0123456789abcdef';
 r=await request({connectionId:site,action:'rotate',platform:'shopify',signingSecret:signingKey});
 assert.equal(r.status,200);body=await r.json();assert.equal(body.platform,'shopify');assert.equal('secret'in body,false);assert.equal(cipher.decryptChannelCredential(calls[1][1].p_signing_ciphertext,'website-order:'+business+':'+site+':shopify'),signingKey);
 assert.equal((await request({connectionId:site,action:'rotate',platform:'shopify'})).status,400);
 assert.equal((await request({connectionId:site,action:'rotate',platform:'garbage'})).status,400);
 r=await request({connectionId:site,action:'rotate',platform:'magento'});assert.equal(r.status,200);body=await r.json();assert.equal(calls[2][1].p_token_hash,input.hashWebsiteOrderToken(body.secret));assert.equal(calls[2][1].p_signing_ciphertext,null);
 role='agent';assert.equal((await request({connectionId:site,action:'rotate',platform:'opencart'})).status,403);assert.equal(calls.length,3);
}));
test('native endpoint verifies signatures over original bytes; invalid topics and WooCommerce activation ping never create orders',env(async()=>{
 const calls=[];const secret='test-hmac-secret-0123456789abcdef',hash='a'.repeat(64);
 let platform='woocommerce',credential=true;
 const db={from:()=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:credential?{business_id:business,platform,token_hash:hash,signing_ciphertext:cipher.encryptChannelCredential(secret,'website-order:'+business+':'+site+':'+platform)}:null,error:null})}),rpc:async(name,args)=>{calls.push([name,args]);return {data:{orderId:'10001',status:'pending',duplicate:false},error:null}}};
 const adapters={verifyNativeWebsiteSignature:(_p,raw,signature,key)=>signature===createHmac('sha256',key).update(raw).digest('base64'),normalizeNativeWebsiteOrder:(_p,payload)=>{assert.equal(payload.id,123);return normalized;}};
 const route=load('../app/api/website/orders/webhook/[connectionId]/native/route.ts',{'next/server':next,'@/lib/website-order-input':input,'@/lib/telegram-server':{adminDb:()=>db},'@/lib/support-channel-credentials':cipher,'@/lib/website-platform-orders':adapters});
 const params={params:Promise.resolve({connectionId:site})};
 const raw='{ "id": 123 }',signature=createHmac('sha256',secret).update(raw).digest('base64');
 const send=(body,h)=>route.POST(new Request('https://fixture.invalid',{method:'POST',headers:h,body}),params);
 let r=await send(raw,{'content-type':'application/json','x-wc-webhook-topic':'order.created','x-wc-webhook-signature':signature});assert.equal(r.status,200);assert.equal(calls.length,1);assert.deepEqual(calls[0],['intake_website_order',{p_connection_id:site,p_token_hash:hash,p_input:normalized}]);
 r=await send('{"id":123}',{'content-type':'application/json','x-wc-webhook-topic':'order.created','x-wc-webhook-signature':signature});assert.equal(r.status,401);assert.equal(calls.length,1);
 r=await send(raw,{'content-type':'application/json','x-wc-webhook-topic':'order.updated','x-wc-webhook-signature':signature});assert.equal(r.status,400);assert.equal(calls.length,1);
 r=await send('webhook_id=123',{'content-type':'application/x-www-form-urlencoded'});assert.equal(r.status,204);assert.equal(calls.length,1);
 platform='shopify';r=await send(raw,{'content-type':'application/json','x-shopify-topic':'orders/create','x-shopify-hmac-sha256':signature});assert.equal(r.status,200);assert.equal(calls.length,2);
 credential=false;r=await send('webhook_id=123',{'content-type':'application/x-www-form-urlencoded'});assert.equal(r.status,204);assert.equal(calls.length,2);r=await send(raw,{'content-type':'application/json','x-shopify-topic':'orders/create','x-shopify-hmac-sha256':signature});assert.equal(r.status,401);assert.equal(calls.length,2);
}));
