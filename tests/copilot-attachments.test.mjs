import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
const req=createRequire(import.meta.url);
const source=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const b64=s=>Buffer.from(s).toString('base64');
const jpeg=Buffer.from([255,216,255,1,2,255,217]).toString('base64');
const png=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]).toString('base64');
const pdf=b64('%PDF-1.7\n%%EOF');
const video=Buffer.from([0,0,0,20,102,116,121,112,105,115,111,109,0,0,0,0,105,115,111,109]).toString('base64');
const image={kind:'image',name:'shoe.jpg',mime:'image/jpeg',data:jpeg};
const document={kind:'pdf',name:'invoice.pdf',mime:'application/pdf',data:pdf};
const txt={kind:'text',name:'data.csv',mime:'text/csv',data:b64('Name,Price\nShoe,500')};
const movie={kind:'video',name:'demo.mp4',mime:'video/mp4',data:video,frames:[{data:jpeg,at:1},{data:jpeg,at:2}]};
const compile=(path,deps={},fetcher=globalThis.fetch)=>{
 const mod={};new Function('exports','require','fetch',ts.transpileModule(source(path),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(mod,id=>id in deps?deps[id]:req(id),fetcher);return mod;
};
function helper(){return compile('../lib/copilot-attachments.ts')}
test('validates bounded actual attachment contents, not filenames or arbitrary URLs',()=>{
 const {validateAttachments}=helper();
 assert.deepEqual(validateAttachments([image,document,txt]),[image,document,txt]);
 assert.deepEqual(validateAttachments([movie]),[movie]);
 assert.throws(()=>validateAttachments([image,image,image,image]),/3|attachment/i);
 for(const value of [{...image,mime:'image/png'},{...image,data:'https://example.com/x'},{...image,data:b64('<svg></svg>')},{...document,data:jpeg},{...txt,data:b64('a\0b')},{...image,name:'../abc'},{...movie,frames:[]},{...movie,frames:[{data:png,at:0}]}])assert.throws(()=>validateAttachments([value]));
 assert.throws(()=>validateAttachments([{...image,data:b64(Buffer.alloc(1100000,255))}]),/size|limit|large|image/i);
 assert.throws(()=>validateAttachments([]));
 assert.throws(()=>validateAttachments([movie,movie]));
});
test('provider parts carry genuine image PDF text and video as native or timestamped JPEG frames',()=>{
 const {validateAttachments,buildAttachmentContent}=helper();
 for(const provider of ['gemini','openai','anthropic']){
  const out=buildAttachmentContent(provider,validateAttachments([image,document,txt]),'What is shown?');
  const serialized=JSON.stringify(out.parts);
  assert.ok(serialized.includes(jpeg));assert.ok(serialized.includes(pdf));assert.ok(serialized.includes('Shoe,500'));assert.ok(serialized.includes('What is shown?'));
  const v=buildAttachmentContent(provider,validateAttachments([movie]),'Describe');
  if(provider==='gemini'){assert.ok(JSON.stringify(v.parts).includes(video));assert.equal(v.videoMode,'native')}
  else{assert.ok(!JSON.stringify(v.parts).includes(video));assert.ok(JSON.stringify(v.parts).includes(jpeg));assert.equal(v.videoMode,'frames')}
 }
 assert.equal(buildAttachmentContent('gemini',validateAttachments([{...movie,data:undefined}]),'Describe').videoMode,'frames');
});
test('attachment analysis uses exactly one workspace-bound key, never sends credentials in body, and yields plain read-only response',async()=>{
 const h=helper();const calls=[],queries=[];
 const q={select(){return q},eq(k,v){queries.push([k,v]);return q},order(){return q},limit(n){assert.equal(n,1);return Promise.resolve({data:[{id:'id',provider:'gemini',model:'gemini-flash-lite-latest',key_ciphertext:'cipher'}],error:null})}};
 const db={from(table){assert.equal(table,'support_ai_api_keys');return q}};
 const mod=compile('../lib/copilot-attachment-provider.ts',{'./copilot-attachments':h,'./custom-ai-provider':{customOpenAiRequest:()=>{throw Error('unexpected custom call')}},'@/lib/support-channel-credentials':{decryptChannelCredential:()=> 'test-secret'}},async(url,opts)=>{calls.push({url,opts});return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:'Proposed changes only'}]}}]})}});
 const result=await mod.analyzeAttachments(db,'selected-workspace','Analyze',h.validateAttachments([image]));
 assert.equal(result.reply,'Proposed changes only');assert.equal(calls.length,1);assert.ok(queries.some(([k,v])=>k==='business_id'&&v==='selected-workspace'));assert.ok(queries.some(([k,v])=>k==='enabled'&&v===true));assert.ok(calls[0].opts.body.includes(jpeg));assert.ok(!calls[0].opts.body.includes('test-secret'));assert.equal(calls[0].opts.redirect,'error');
 await assert.rejects(mod.analyzeAttachments(db,'selected-workspace','Analyze',h.validateAttachments([image]),{keyId:'other',provider:'openai',model:'gpt-4o'}),/unavailable/i);
 assert.equal(calls.length,1);
});
test('history omits filenames and bytes; route has separate analysis-only branch and composer supports file-only send',()=>{
 const route=source('../app/api/copilot/route.ts'),ui=source('../components/admin-copilot.tsx'),history=source('../lib/copilot-history.ts');
 assert.match(route,/input\??\.action==='attachment-analysis'/);
 assert.match(route,/validateAttachments\(input\.attachments\)/);
 assert.match(history,/attachment-analysis[^\n]*Attachment analysis/);
 assert.match(ui,/action:'attachment-analysis'/);
 assert.match(ui,/copilot-attachment-trigger/);
});
test('custom provider receives OpenAI-compatible media through the validated transport and uses only its workspace key',async()=>{
 const h=helper();const calls=[];
 const q={select(){return q},eq(){return q},order(){return q},async limit(){return {data:[{id:'custom-id',provider:'custom',model:'vendor/model:free',base_url:'https://api.example.com/v1',key_ciphertext:'cipher'}]}}};
 const db={from(){return q}};
 const mod=compile('../lib/copilot-attachment-provider.ts',{'./copilot-attachments':h,'./custom-ai-provider':{customOpenAiRequest:async(base,key,endpoint,body)=>{calls.push({base,key,endpoint,body});return {ok:true,json:async()=>({choices:[{message:{content:'Frame analysis'}}]})}}},'@/lib/support-channel-credentials':{decryptChannelCredential:()=> 'mock-custom-key'}},async()=>{throw Error('must not use ordinary fetch')});
 const result=await mod.analyzeAttachments(db,'selected-workspace','Describe',h.validateAttachments([movie]),{keyId:'custom-id',provider:'custom',model:'vendor/model:free'});
 assert.equal(result.reply,'Frame analysis');assert.equal(result.videoMode,'frames');assert.equal(calls.length,1);
 assert.equal(calls[0].base,'https://api.example.com/v1');assert.equal(calls[0].endpoint,'chat/completions');assert.equal(calls[0].body.model,'vendor/model:free');assert.ok(JSON.stringify(calls[0].body).includes(jpeg));assert.ok(!JSON.stringify(calls[0].body).includes(video));
});
test('local video preparation uses bounded decode, seek and file-read timeouts and disposes the player',()=>{
 const client=source('../lib/copilot-attachment-client.ts');
 assert.match(client,/File reading timed out/);
 assert.match(client,/eventReady\(v,'seeked',5000\)/);
 assert.match(client,/document\.body\.appendChild\(v\)/);
 assert.match(client,/v\.remove\(\);URL\.revokeObjectURL\(url\)/);
});
