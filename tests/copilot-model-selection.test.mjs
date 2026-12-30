import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url);
const load=(file,imports={},fetcher=fetch)=>{const out={};const code=ts.transpileModule(readFileSync(new URL('../lib/'+file+'.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('exports','require','fetch',code)(out,id=>imports[id]??require(id),fetcher);return out;};
const actor={businessId:'11111111-1111-4111-8111-111111111111',userId:'22222222-2222-4222-8222-222222222222',secret:'test-secret'};
const selected={keyId:'33333333-3333-4333-8333-333333333333',provider:'openai',model:'gpt-model-returned-by-provider'};
test('model selection is bound to the current business, actor, discovered key and exact model; forged and expired tokens are rejected',()=>{
 const {signModelSelection,readModelSelection,canChooseCopilotModel}=load('copilot-model-selection');
 const token=signModelSelection(selected,actor,1000);
 assert.deepEqual(readModelSelection(token,actor,1500),selected);
 assert.throws(()=>readModelSelection(token,{...actor,businessId:'other'},1500));
 assert.throws(()=>readModelSelection(token,{...actor,userId:'other'},1500));
 assert.throws(()=>readModelSelection(token+'x',actor,1500));
 assert.throws(()=>readModelSelection(token,actor,1000+24*60*60*1000));
 assert.throws(()=>signModelSelection({...selected,model:'../not-a-model'},actor));
 assert.equal(canChooseCopilotModel('admin'),true);assert.equal(canChooseCopilotModel('owner'),true);assert.equal(canChooseCopilotModel('agent'),false);
});
test('explicit choice uses only the selected enabled API key and exact discovered model, never a different model or provider on error',async()=>{
 const helper=load('admin-copilot');
 const filters=[],requests=[];
 const q={select(){return q},eq(k,v){filters.push([k,v]);return q},order(){return q},async limit(n){assert.equal(n,1);return {data:[{id:selected.keyId,provider:'openai',model:'old-configured-model',key_ciphertext:'test-cipher'}],error:null}}};
 const db={from(){return q}};
 const raw=JSON.stringify({action:'clarify',text:'Please specify the order.'});
 const provider=load('admin-copilot-provider',{'@/lib/admin-copilot':helper,'@/lib/support-channel-credentials':{decryptChannelCredential:(cipher,id)=>{assert.equal(id,selected.keyId);return 'fake-key'}}},async(url,opts)=>{requests.push(JSON.parse(opts.body));return {ok:true,json:async()=>({choices:[{message:{content:raw}}]})}});
 await provider.interpretCommand(db,actor.businessId,'Please explain the order',false,[],selected);
 assert.ok(filters.some(([k,v])=>k==='business_id'&&v===actor.businessId));
 assert.ok(filters.some(([k,v])=>k==='enabled'&&v===true));
 assert.ok(filters.some(([k,v])=>k==='id'&&v===selected.keyId));
 assert.equal(requests.length,1);assert.equal(requests[0].model,selected.model);
 let errors=0;const failed=load('admin-copilot-provider',{'@/lib/admin-copilot':helper,'@/lib/support-channel-credentials':{decryptChannelCredential:()=> 'fake-key'}},async()=>{errors++;return {ok:false}});
 await assert.rejects(failed.interpretCommand(db,actor.businessId,'Please explain the order',false,[],selected),/Selected model/);
 assert.equal(errors,1);
});
test('each API key suggests only its real discovered models, strongest tier first, maximum four',()=>{
 const {rankCopilotChoices}=load('copilot-model-selection');
 assert.deepEqual(rankCopilotChoices('gemini',['gemini-2.5-flash-lite','gemini-3-flash','gemini-2.5-pro','gemini-3-pro','gemini-2.0-flash']),['gemini-3-pro','gemini-2.5-pro','gemini-3-flash','gemini-2.0-flash']);
 assert.deepEqual(rankCopilotChoices('anthropic',['claude-haiku-4-5','claude-sonnet-4-5','claude-opus-4-5']),['claude-opus-4-5','claude-sonnet-4-5','claude-haiku-4-5']);
 assert.deepEqual(rankCopilotChoices('openai',['gpt-5-mini']),['gpt-5-mini']);
 assert.deepEqual(rankCopilotChoices('openai',[]),[]);
 assert.equal(rankCopilotChoices('openai',['gpt-5-mini','gpt-5','gpt-5-pro','gpt-4.1','gpt-4.1-mini']).length,4);
 assert.equal(rankCopilotChoices('openai',['gpt-5-mini','gpt-5','gpt-5-pro'])[0],'gpt-5-pro');
});
test('AI setup and Copilot suggestions both use actual discovery, do not preload model names, and require the selected model when saving',()=>{
 const setup=readFileSync(new URL('../components/gemini-key-manager.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(setup,/const models:Record<Provider,string\[\]>/);
 assert.match(setup,/models=\{available\[k\.id\]\?\?\[\]\}/);
 assert.match(setup,/suggestedModels\.includes\(newModel\)/);
 for(const file of ['../app/api/ai/keys/models/route.ts','../app/api/ai/keys/suggest-models/route.ts']){
  const route=readFileSync(new URL(file,import.meta.url),'utf8');
  assert.match(route,/rankCopilotChoices\(.*result\.models\)/);
 }
 const keyRoute=readFileSync(new URL('../app/api/ai/keys/route.ts',import.meta.url),'utf8');
 assert.match(keyRoute,/!discovered\.models\.includes\(model\)/);
 assert.match(keyRoute,/!available\.models\.includes\(model\)/);
});
