import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {EventEmitter} from 'node:events';
import {Readable} from 'node:stream';
import ts from 'typescript';
const require=createRequire(import.meta.url);
function load(file,imports={}){
 const source=readFileSync(new URL(file,import.meta.url),'utf8'),module={exports:{}};
 new Function('exports','module','require',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(module.exports,module,id=>imports[id]??require(id));
 return module.exports;
}
const custom=load('../lib/custom-ai-provider.ts');
test('custom base URL allows a public HTTPS host and explicit version path only',()=>{
 assert.equal(custom.normalizeCustomBaseUrl('https://api.example.com/v1/'),'https://api.example.com/v1');
 for(const url of ['http://api.example.com/v1','https://127.0.0.1/v1','https://[::1]/v1','https://localhost/v1','https://api.example.com:8443/v1','https://u:p@api.example.com/v1','https://api.example.com/v1?token=x','https://api.example.com/v1#x','https://api.example.com/a/../v1','https://api.example.com/v1/%2f','https://api.example.com/v1?','https://api.example.com/v1#'])assert.throws(()=>custom.normalizeCustomBaseUrl(url),url);
});
test('private, loopback, special-purpose, mapped, multicast and documentation IPs never pass',()=>{
 for(const ip of ['0.0.0.0','127.0.0.1','10.0.0.1','169.254.169.254','172.16.0.1','192.168.0.1','100.64.0.1','192.0.2.3','192.88.99.1','198.18.0.1','203.0.113.1','224.0.0.1','255.255.255.255','::','::1','::ffff:8.8.8.8','fc00::1','fe80::abcd','ff00::1','2001:db8::1','2002:c0a8:1::','2001:0000::1','3fff::1'])assert.equal(custom.isPublicCustomAddress(ip),false,ip);
 assert.equal(custom.isPublicCustomAddress('8.8.8.8'),true);assert.equal(custom.isPublicCustomAddress('2606:4700:4700::1111'),true);
});
function deps(v4=['8.8.8.8'],v6=[],status=200,payload='{"data":[{"id":"vendor/model-v1"}]}'){
 const calls=[];return {calls,resolve4:async()=>v4,resolve6:async()=>v6,request(url,opts,onResponse){
  calls.push({url,opts});const req=new EventEmitter();req.destroy=(e)=>{if(e)req.emit('error',e)};req.end=(body)=>{calls.at(-1).body=body;const res=Readable.from([Buffer.from(payload)]);res.statusCode=status;res.headers={'content-type':'application/json',location:'https://evil.example.com'};onResponse(res);};return req;
 }};
}
test('both DNS families checked, original TLS hostname and validated IP pinned; no redirects',async()=>{
 const bad=deps(['8.8.8.8'],['::1']);
 await assert.rejects(custom.customOpenAiRequest('https://api.example.com/v1','test-key','models',undefined,1000,bad));assert.equal(bad.calls.length,0);
 const mock=deps();
 const response=await custom.customOpenAiRequest('https://api.example.com/v1','test-key','models',undefined,1000,mock);
 assert.equal(response.ok,true);assert.deepEqual(await response.json(),{data:[{id:'vendor/model-v1'}]});
 const call=mock.calls[0];assert.equal(call.url.href,'https://api.example.com/v1/models');assert.equal(call.opts.servername,'api.example.com');assert.equal(call.opts.agent,false);assert.equal(call.opts.headers.authorization,'Bearer test-key');
 call.opts.lookup('api.example.com',{},(e,ip,family)=>{assert.equal(e,null);assert.equal(ip,'8.8.8.8');assert.equal(family,4)});
 const redirect=deps(['8.8.8.8'],[],302);
 await assert.rejects(custom.customOpenAiRequest('https://api.example.com/v1','test-key','models',undefined,1000,redirect));assert.equal(redirect.calls.length,1);
 const oversized=deps(['8.8.8.8'],[],200,'x'.repeat(2_000_001));
 await assert.rejects(custom.customOpenAiRequest('https://api.example.com/v1','test-key','models',undefined,1000,oversized));
});

test('custom namespaced model identifiers remain exact and token selection stays tenant/actor bound',()=>{
 const models=load('../lib/copilot-model-selection.ts');
 const actor={businessId:'a',userId:'b',secret:'test-secret'};
 const selection={keyId:'33333333-3333-4333-8333-333333333333',provider:'custom',model:'vendor/model-v1:free'};
 assert.equal(custom.validCustomModel(selection.model),true);
 assert.deepEqual(models.rankCopilotChoices('custom',['vendor/model-v1:free','vendor/other','../bad']),['vendor/model-v1:free','vendor/other']);
 const signed=models.signModelSelection(selection,actor,1000);
 assert.deepEqual(models.readModelSelection(signed,actor,2000),selection);
 assert.throws(()=>models.readModelSelection(signed,{...actor,businessId:'foreign'},2000));
 assert.throws(()=>models.signModelSelection({...selection,model:'vendor/../bad'},actor));
 const detect=load('../lib/ai-provider-detection.ts');
 assert.equal(detect.detectAiProvider('sk-ordinary-key'),'openai');
 assert.equal(detect.detectAiProvider('sk-ant-example'),'anthropic');
 assert.equal(detect.detectAiProvider('AIza-example'),'gemini');
 assert.equal(detect.detectAiProvider('sk-bl-example'),null);
 assert.equal(detect.isKnownCustomKey('sk-bl-example'),true);
});
test('create custom key verifies discovered exact text model and saves metadata and encrypted key only under authenticated workspace',async()=>{
 const calls=[],writes=[];let allowed=true,verifyOk=true,verifyError=null;
 const database={from(table){
  assert.equal(table,'support_ai_api_keys');
  return {select(){return this},eq(k,v){assert.equal(k,'business_id');assert.equal(v,'workspace');return Promise.resolve({count:1,error:null})},insert(input){writes.push(input);return Promise.resolve({error:null})}};
 }};
 const fail=(error,status=400)=>Response.json({error},{status});
 const route=load('../app/api/ai/keys/route.ts',{
  'next/server':{NextResponse:Response},
  '@/lib/support-telegram-connect':{authorizedBusiness:async()=>allowed?{database,businessId:'workspace'}:null,failure:fail},
  '@/lib/support-channel-credentials':{encryptChannelCredential:(value,id)=>{calls.push(['encrypt',value,id]);return 'encrypted-only'}},
  '@/lib/ai-provider-detection':load('../lib/ai-provider-detection.ts'),
  '@/lib/support-ai-model-discovery':{discoverAiModels:async(provider,key,limit,url)=>{calls.push(['discover',provider,key,url]);return {models:['vendor/model'],recommended:'vendor/model'}}},
  '@/lib/custom-ai-provider':{...custom,verifyCustomTextModel:async(url,key,model)=>{calls.push(['verify',url,key,model]);if(verifyError)throw verifyError;if(!verifyOk)throw Error('fixture verification failed');}}
 });
 const body={label:'Custom',provider:'custom',providerName:'Example provider',baseUrl:'https://api.example.com/v1/\u00a0',apiKey:'sk-custom-secret',model:'vendor/model',businessId:'foreign'};
 const post=input=>route.POST(new Request('https://app.example.com/api/ai/keys',{method:'POST',body:JSON.stringify(input)}));
 allowed=false;assert.equal((await post(body)).status,401);assert.equal(calls.length,0);allowed=true;
 assert.equal((await post({...body,provider:'openai',apiKey:'sk-bl-test-example'})).status,400);assert.equal(calls.length,0);
 assert.equal((await post({...body,baseUrl:'https://localhost/v1'})).status,400);assert.equal(calls.length,0);
 assert.equal((await post({...body,model:'vendor/not-returned'})).status,400);assert.deepEqual(calls.map(c=>c[0]),['discover']);calls.length=0;
 verifyOk=false;assert.equal((await post(body)).status,400);assert.equal(writes.length,0);assert.deepEqual(calls.map(c=>c[0]),['discover','verify']);calls.length=0;verifyOk=true;
 verifyError=new custom.CustomAiVerificationError('The provider reports insufficient credits.');const refused=await post(body);assert.equal(refused.status,400);assert.equal((await refused.json()).error,'The provider reports insufficient credits.');assert.equal(writes.length,0);calls.length=0;verifyError=null;
 const response=await post(body);assert.equal(response.status,200);assert.deepEqual(await response.json(),{ok:true});
 assert.deepEqual(calls.slice(0,2),[['discover','custom','sk-custom-secret','https://api.example.com/v1'],['verify','https://api.example.com/v1','sk-custom-secret','vendor/model']]);
 assert.equal(writes[0].business_id,'workspace');assert.equal(writes[0].provider_name,'Example provider');assert.equal(writes[0].base_url,'https://api.example.com/v1');assert.equal(writes[0].key_ciphertext,'encrypted-only');assert.equal(JSON.stringify(writes).includes('sk-custom-secret'),false);
});

test('selected custom Copilot model uses only its configured pinned endpoint and parses text without fallback',async()=>{
 const calls=[],filters=[];
 const key={id:'33333333-3333-4333-8333-333333333333',provider:'custom',model:'vendor/default',key_ciphertext:'encrypted',base_url:'https://api.example.com/v1'};
 const q={select(){return this},eq(k,v){filters.push([k,v]);return this},order(){return this},async limit(n){assert.equal(n,1);return {data:[key],error:null}}};
 const helper=load('../lib/admin-copilot.ts');
 let succeed=true;
 const copilot=load('../lib/admin-copilot-provider.ts',{'@/lib/support-channel-credentials':{decryptChannelCredential:(cipher,id)=>{assert.equal(id,key.id);assert.equal(cipher,'encrypted');return 'synthetic-key';}},'@/lib/admin-copilot':helper,'@/lib/custom-ai-provider':{customOpenAiRequest:async(url,secret,endpoint,body)=>{calls.push({url,secret,endpoint,body});return succeed?Response.json({choices:[{message:{content:JSON.stringify({action:'clarify',text:'Please clarify.'})}}]}):new Response(null,{status:503});}}});
 const selection={keyId:key.id,provider:'custom',model:'vendor/selected:free'};
 const result=await copilot.interpretCommand({from(){return q}},'workspace','Please explain',false,[],selection);
 assert.equal(result.action,'clarify');assert.equal(calls.length,1);assert.equal(calls[0].url,key.base_url);assert.equal(calls[0].endpoint,'chat/completions');assert.equal(calls[0].body.model,selection.model);assert.equal(calls[0].body.max_tokens,1024);
 assert.ok(filters.some(([k,v])=>k==='business_id'&&v==='workspace'));
 succeed=false;await assert.rejects(copilot.interpretCommand({from(){return q}},'workspace','Please explain',false,[],selection),/Selected model/);assert.equal(calls.length,2);
 const usage=load('../lib/support-ai-usage.ts');assert.deepEqual(usage.providerTokenUsage('custom',{usage:{prompt_tokens:3,completion_tokens:4,total_tokens:7}}),{inputTokens:3,outputTokens:4,totalTokens:7});
});

test('additive migration extends exact provider checks without granting browser access; official rows keep null metadata',()=>{
 const sql=readFileSync(new URL('../supabase/migrations/202701020001_custom_ai_providers.sql',import.meta.url),'utf8');
 assert.match(sql,/drop constraint support_ai_api_keys_provider_check/);
 assert.match(sql,/drop constraint support_ai_usage_provider_check/);
 assert.match(sql,/provider in \('gemini','openai','anthropic','custom'\)/);
 assert.match(sql,/provider<>'custom' and provider_name is null and base_url is null/);
 assert.doesNotMatch(sql,/\b(?:grant|delete from|drop table)\b/i);
 assert.equal(custom.validCustomModel('@cf/meta/llama-3.1'),true);
});

test('official mode auto-detects without a manual provider dropdown and refuses unknown keys until Custom is chosen',()=>{
 const ui=readFileSync(new URL('../components/gemini-key-manager.tsx',import.meta.url),'utf8');
 assert.match(ui,/const providerReady=customMode\|\|Boolean\(detectedProvider\)/);
 assert.doesNotMatch(ui,/aria-label="Choose API provider"/);
 assert.match(ui,/suggestLoading\|\|knownCustom\|\|!providerReady/);
});

test('Custom API base URL tolerates surrounding clipboard whitespace but rejects embedded whitespace and unsafe syntax',()=>{
 const clean='https://api.bazaarlink.ai/v1';
 for(const url of [clean,' '+clean+' ','\u00a0'+clean+'\u00a0','\t'+clean+'\n','\ufeff'+clean+'\ufeff'])assert.equal(custom.normalizeCustomBaseUrl(url),clean);
 for(const url of ['https://api.bazaarlink.ai/v 1','https://api.bazaarlink.ai/\u00a0v1','https://api.bazaarlink.ai/v1?x=1 ',' https://user@api.bazaarlink.ai/v1',' https://127.0.0.1/v1 ','https://api.bazaarlink.ai/v1#fragment\n','https://api.bazaarlink.ai/..\/v1','https://api.bazaarlink.ai/v1\\x'])assert.throws(()=>custom.normalizeCustomBaseUrl(url),JSON.stringify(url));
});

test('Find models normalizes a pasted Custom URL before sending the test credential to the provider',async()=>{
 const calls=[];
 const route=load('../app/api/ai/keys/suggest-models/route.ts',{
  'next/server':{NextResponse:Response},
  '@/lib/support-telegram-connect':{authorizedBusiness:async()=>({businessId:'fixture'}),failure:(error,status=400)=>Response.json({error},{status})},
  '@/lib/ai-provider-detection':load('../lib/ai-provider-detection.ts'),
  '@/lib/custom-ai-provider':custom,
  '@/lib/support-ai-model-discovery':{discoverAiModels:async(provider,key,limit,url)=>{calls.push({provider,key,url});return {models:['qwen/qwen3.7-flash:free'],recommended:'qwen/qwen3.7-flash:free'}}},
  '@/lib/copilot-model-selection':load('../lib/copilot-model-selection.ts')
 });
 const body={provider:'custom',providerName:'BazaarLink',baseUrl:'https://api.bazaarlink.ai/v1\u00a0',apiKey:'fixture-key'};
 const post=payload=>route.POST(new Request('https://fixture.invalid/api/ai/keys/suggest-models',{method:'POST',body:JSON.stringify(payload)}));
 const res=await post(body);
 assert.equal(res.status,200);assert.deepEqual((await res.json()).models,['qwen/qwen3.7-flash:free']);
 assert.deepEqual(calls,[{provider:'custom',key:'fixture-key',url:'https://api.bazaarlink.ai/v1'}]);
 assert.equal((await post({...body,baseUrl:'https://api.bazaarlink.ai/v1?token=fixture '})).status,400);
 assert.equal(calls.length,1);
});

test('verification reports safe actionable upstream status and never displays provider-supplied error text',async()=>{
 const sensitive='provider untrusted raw error sk-secret-fixture';
 for(const [status,pattern] of [[401,/API key.*rejected/i],[402,/credit|budget/i],[403,/permission|access/i],[404,/model.*available/i],[429,/rate limit|quota/i],[432,/quota/i],[503,/unavailable/i],[400,/request.*rejected/i]]){
  await assert.rejects(custom.verifyCustomTextResponse(new Response(sensitive,{status})),error=>pattern.test(error.message)&&!error.message.includes(sensitive));
 }
 await assert.rejects(custom.verifyCustomTextResponse(Response.json({error:{code:'insufficient_credits',message:sensitive}})),/credit|budget/i);
 await assert.rejects(custom.verifyCustomTextResponse(Response.json({error:{code:'unknown',message:sensitive}})),error=>!error.message.includes(sensitive));
 await assert.rejects(custom.verifyCustomTextResponse(Response.json({choices:[{finish_reason:'length',message:{content:null,reasoning:'private thought'}}]})),/output limit/i);
 await custom.verifyCustomTextResponse(Response.json({choices:[{message:{content:'OK'}}]}));
});
