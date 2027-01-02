import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url);
const compiled=path=>ts.transpileModule(readFileSync(new URL(path,import.meta.url),'utf8'),{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
const helpers={};
new Function('exports','require',compiled('../lib/admin-copilot.ts'))(helpers,require);
const answer={action:'business-read',tool:'product-count',filter:'all',workspace:'maxxn'};
const command='কয় টি product আছে maxxn এ';
test('all three configured AI providers can select a validated read tool without receiving database data or keys in prompts',async()=>{
 for(const provider of ['gemini','openai','anthropic']){
  const queries=[],calls=[];
  const q={
   select(fields){queries.push(['select',fields]);return q},
   eq(field,value){queries.push(['eq',field,value]);return q},
   order(){return q},
   limit(){return Promise.resolve({data:[{id:'test-only',provider,model:'mock-model',key_ciphertext:'mock-cipher'}],error:null})}
  };
  const mockedDb={from(table){queries.push(['table',table]);return q}};
  const raw=JSON.stringify(answer);
  const response=provider==='gemini'?{candidates:[{content:{parts:[{text:raw}]}}]}:provider==='openai'?{choices:[{message:{content:raw}}]}:{content:[{type:'text',text:raw}]};
  const mod={};
  const fakeFetch=async(url,opts)=>{calls.push({url,opts});return {ok:true,json:async()=>response}};
  new Function('exports','require','fetch',compiled('../lib/admin-copilot-provider.ts'))(mod,id=>id==='@/lib/admin-copilot'?helpers:id==='@/lib/support-channel-credentials'?{decryptChannelCredential:(cipher,id)=>{assert.equal(cipher,'mock-cipher');assert.equal(id,'test-only');return 'mock-secret';}}:require(id),fakeFetch);
  const result=await mod.interpretCommand(mockedDb,'selected-workspace',command);
  assert.deepEqual(result,{action:'business-read',tool:'product-count',filter:'all',workspace:'maxxn',language:'bn'});
  assert.ok(queries.some(q=>q[0]==='eq'&&q[1]==='business_id'&&q[2]==='selected-workspace'));
  assert.ok(queries.some(q=>q[0]==='eq'&&q[1]==='enabled'&&q[2]===true));
  assert.equal(queries.filter(q=>q[0]==='table').length,1);
  assert.equal(calls.length,1);
  assert.match(calls[0].opts.body,/business-read/);
  assert.match(calls[0].opts.body,/product-count/);
  assert.ok(calls[0].opts.body.includes(command));
  assert.ok(!calls[0].opts.body.includes('mock-cipher'));
  assert.ok(!calls[0].opts.body.includes('mock-secret'));
  assert.ok(Object.values(calls[0].opts.headers).some(v=>String(v).includes('mock-secret')));
 }
});

test('selected model failures identify rate limits, access, timeout and invalid output without leaking error bodies',async()=>{
 const selection={keyId:'test-only',provider:'gemini',model:'mock-model'};
 const q={select(){return q},eq(){return q},order(){return q},async limit(){return {data:[{id:selection.keyId,provider:'gemini',model:'mock-model',key_ciphertext:'mock-cipher'}]}}};
 const db={from(){return q}};
 const cases=[
  [async()=>({ok:false,status:429,json:async()=>({error:{message:'private-secret'}})}),/quota|rate limit/i],
  [async()=>({ok:false,status:403}),/access|permission/i],
  [async()=>({ok:false,status:404}),/unavailable|not available/i],
  [async()=>{throw new DOMException('private-secret','TimeoutError')},/timed out/i],
  [async()=>({ok:true,json:async()=>({candidates:[{content:{parts:[]},finishReason:'MAX_TOKENS'}]})}),/incomplete|output limit/i],
  [async()=>({ok:true,json:async()=>({candidates:[{content:{parts:[{text:'private-secret'}]}}]})}),/invalid|interpret safely/i]
 ];
 for(const [fakeFetch,pattern] of cases){
  const mod={};
  new Function('exports','require','fetch',compiled('../lib/admin-copilot-provider.ts'))(mod,id=>id==='@/lib/admin-copilot'?helpers:id==='@/lib/support-channel-credentials'?{decryptChannelCredential:()=> 'mock-secret'}:require(id),fakeFetch);
  await assert.rejects(mod.interpretCommand(db,'selected-workspace','Explain this request',false,[],selection),e=>{assert.match(e.message,pattern);assert.doesNotMatch(e.message,/private-secret|mock-secret/);return true});
 }
});

test('model can propose only explicit, copied business writes and no arbitrary fields',()=>{
 const raw={action:'business-write',tool:'product-add',workspace:null,value:'নীল জুতা',amount:'১২০০',stock:'২০'};
 const command='নীল জুতা, দাম ১২০০ টাকা, স্টক ২০, যোগ করো';
 const intent=helpers.parseIntent(JSON.stringify(raw),command);
 assert.equal(intent.action,'business-write');
 assert.deepEqual(intent.input,{task:'product-add',language:'bn',value:'নীল জুতা',amount:'১২০০',stock:'২০'});
 assert.throws(()=>helpers.parseIntent(JSON.stringify({...raw,amount:'900'}),command));
 assert.throws(()=>helpers.parseIntent(JSON.stringify({...raw,business_id:'foreign'}),command));
 assert.throws(()=>helpers.parseIntent(JSON.stringify({...raw,tool:'delete_all'}),command));
 const title={action:'business-write',tool:'order-confirm',workspace:null,identifier:'100001'};
 assert.equal(helpers.parseIntent(JSON.stringify(title),'অর্ডার 100001 কনফার্ম করে দাও').input.identifier,'100001');
 assert.throws(()=>helpers.parseIntent(JSON.stringify({...title,identifier:'10000'}),'অর্ডার 100001 কনফার্ম করে দাও'));
});

test('all supported management proposals preserve exact values, scope and missing details',()=>{
 const parse=(tool,fields,command)=>helpers.parseIntent(JSON.stringify({action:'business-write',tool,workspace:null,...fields}),command);
 assert.deepEqual(parse('price',{identifier:'Blue shoe',value:'1200'},'Make Blue shoe price 1200').input,{task:'price',language:'en',identifier:'Blue shoe',value:'1200'});
 assert.equal(parse('product-edit',{identifier:'Blue shoe',stock:'0'},'Blue shoe stock should be 0').input.stock,'0');
 assert.equal(parse('order-create',{details:'Blue shoe x 1',amount:'1200'},'Create order for Blue shoe x 1, total 1200').input.details,'Blue shoe x 1');
 assert.equal(parse('order-cancel',{identifier:'#1234'},'Cancel order #1234').input.identifier,'#1234');
 assert.equal(parse('knowledge-add',{value:'Delivery',details:'Dhaka 80 taka'},'Add knowledge Delivery: Dhaka 80 taka').input.details,'Dhaka 80 taka');
 assert.equal(parse('knowledge-edit',{identifier:'Delivery',value:'Delivery policy',details:'Dhaka 90 taka'},'Edit Delivery to Delivery policy: Dhaka 90 taka').input.value,'Delivery policy');
 assert.equal(parse('knowledge-delete',{identifier:'Delivery'},'Delete knowledge Delivery').input.identifier,'Delivery');
 assert.equal(parse('ai-enabled',{value:'false'},'AI বন্ধ করো').input.value,'false');
 assert.throws(()=>parse('ai-enabled',{value:'true'},'AI বন্ধ করো'));
 assert.equal(parse('ai-prompt',{details:'Respond in Bengali'},'Set AI instructions: Respond in Bengali').input.details,'Respond in Bengali');
 assert.equal(parse('product-add',{value:'Green cap'},'Add Green cap').input.amount,undefined);
});
