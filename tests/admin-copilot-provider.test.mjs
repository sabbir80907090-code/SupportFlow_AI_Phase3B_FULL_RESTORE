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
