import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url),cache=new Map();
function load(file){
 if(cache.has(file))return cache.get(file).exports;
 const mod={exports:{}};cache.set(file,mod);
 const content=readFileSync(new URL('../lib/'+file+'.ts',import.meta.url),'utf8');
 new Function('exports','module','require',ts.transpileModule(content,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(mod.exports,mod,id=>id.startsWith('./')?load(id.slice(2)):require(id));
 return mod.exports;
}
test('history keeps bounded redacted informational snapshots, not approval tokens or recipient data',()=>{
 const {snapshot,historyPrompt}=load('copilot-history');
 const actor={businessId:'a',userId:'u',secret:'test'};
 const p=snapshot({reply:'Review this',targets:[{token:'SIGNED',recipient:'01712345678'}],businessApproval:{token:'REPLAY'},readContext:'FORGED'},actor);
 assert.deepEqual(p,{reply:'Review this',items:[],anchor:null});
 assert.doesNotMatch(JSON.stringify(p),/SIGNED|REPLAY|FORGED|01712345678/);
 assert.doesNotMatch(historyPrompt({action:'preview',command:'API key: sk-abcdefghijklmnop 01712345678'}),/sk-abcdefghijklmnop|01712345678/);
 assert.ok(historyPrompt({action:'preview',command:'x'.repeat(5000)}).length<=1600);
});
test('only verified signed read anchors are restored and provider hints contain safe topic names',()=>{
 const {snapshot,contextTopics}=load('copilot-history');
 const {signReadContext}=load('copilot-read-context');
 const a={businessId:'a',userId:'u',secret:'test'};
 const token=signReadContext({task:'order-count',status:'confirmed',language:'bn'},a);
 const p=snapshot({kind:'business-read',reply:'4 orders',items:[{label:'Orders',value:'4'}],readContext:token},a);
 assert.equal(p.anchor.task,'order-count');assert.deepEqual(p.items,[{label:'Orders',value:'4'}]);
 assert.equal(snapshot({kind:'business-read',reply:'4',readContext:token},{...a,businessId:'b'}).anchor,null);
 assert.deepEqual(contextTopics([p.anchor,{task:'knowledge-delete',identifier:'SENSITIVE'},{task:'product-detail',identifier:'PRIVATE'}]),['order-count','product-detail']);
});
test('migration restricts reads to current business staff and writes to service only',()=>{
 const sql=readFileSync(new URL('../supabase/migrations/202612300001_copilot_history.sql',import.meta.url),'utf8');
 assert.match(sql,/foreign key\s*\(business_id, thread_id\)/i);
 assert.match(sql,/enable row level security/gi);
 assert.match(sql,/m\.user_id\s*=\s*\(select auth\.uid\(\)\)/i);
 assert.match(sql,/m\.role in \('owner','admin','agent'\)/i);
 assert.match(sql,/grant execute .* to service_role/i);
 assert.match(sql,/for share/i);
});
test('read-only referential followups work without authorizing actions',()=>{
 const {historyFollowUp}=load('copilot-history');
 const anchor={task:'product-detail',identifier:'Shoe',language:'bn'};
 assert.equal(historyFollowUp('ওটার দাম কত?',anchor).identifier,'Shoe');
 assert.equal(historyFollowUp('ওটার স্টক কত?',anchor).task,'product-detail');
 assert.equal(historyFollowUp('ওটার দাম ১০০ করে দাও',anchor),null);
 assert.equal(historyFollowUp('ওই অর্ডারের স্ট্যাটাস?',{task:'order-status',identifier:'123'}).task,'order-status');
});
test('API validates thread membership before dispatch, only saves server responses, and UI reopens the thread',()=>{
 const route=readFileSync(new URL('../app/api/copilot/route.ts',import.meta.url),'utf8');
 assert.match(route,/openThread\(ctx,threadId\)/);
 assert.match(route,/if\(!history\)return fail\('Chat not available',404\)/);
 assert.match(route,/appendTurn\(ctx,threadId,input,data\)/);
 assert.match(route,/historyFollowUp\(input.command,previous\)/);
 const ui=readFileSync(new URL('../components/admin-copilot.tsx',import.meta.url),'utf8');
 assert.match(ui,/action:'history-list'/);
 assert.match(ui,/action:'history-open'/);
 assert.match(ui,/history:true,threadId/);
 assert.match(ui,/historySaved===false/);
});
test('a reopened long thread restores the latest verified read even after dozens of unrelated turns; foreign thread fails closed',async()=>{
 const {openThread}=load('copilot-history');
 const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',T='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 const tables={copilot_threads:[{id:T,business_id:A,title:'Test thread'}],copilot_turns:Array.from({length:90},(_,i)=>({id:i+1,business_id:A,thread_id:T,actor_id:'admin',prompt:'Question',reply:'Answer',items:[],anchor:i===0?{task:'order-count',status:'confirmed',language:'bn'}:null}))};
 const build=table=>{let rows=tables[table].slice();const q={select(){return q},eq(k,v){rows=rows.filter(r=>r[k]===v);return q},lt(k,v){rows=rows.filter(r=>r[k]<v);return q},not(k,op,v){assert.equal(op,'is');rows=rows.filter(r=>r[k]!==v);return q},order(k){rows.sort((a,b)=>b[k]-a[k]);return q},limit(n){rows=rows.slice(0,n);return q},async maybeSingle(){return {data:rows[0]??null,error:null}},then(resolve){return Promise.resolve({data:rows,error:null}).then(resolve)}};return q};
 const ctx={businessId:A,userId:'moderator',secret:'key',userDb:{from:build}};
 const h=await openThread(ctx,T);
 assert.equal(h.turns.length,40);assert.equal(h.more,true);assert.equal(h.previous.task,'order-count');assert.equal(h.previous.status,'confirmed');
 assert.ok(h.turns.every(t=>!('anchor' in t)&&!t.own));
 assert.equal(await openThread({...ctx,businessId:B},T),null);
 const older=await openThread(ctx,T,h.turns[0].id);assert.equal(older.turns.at(-1).id,h.turns[0].id-1);
});
