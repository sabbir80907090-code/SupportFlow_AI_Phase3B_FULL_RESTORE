import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url);
const cache=new Map();
function load(file){
 if(cache.has(file))return cache.get(file).exports;
 const mod={exports:{}};cache.set(file,mod);
 const content=readFileSync(new URL('../lib/'+file+'.ts',import.meta.url),'utf8');
 new Function('exports','module','require',ts.transpileModule(content,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(mod.exports,mod,id=>id.startsWith('./')?load(id.slice(2)):require(id));
 return mod.exports;
}
const {recognizeBusinessCommand,dateRange}=load('copilot-business-commands');
const {previewBusiness,approveBusiness,readBusinessTicket}=load('admin-copilot-business');
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',U='33333333-3333-4333-8333-333333333333';
const uuid=n=>'90000000-0000-4000-8000-'+String(n).padStart(12,'0');
function setup(){
 const db={
  businesses:[{id:A,business_id:A,name:'maxxn'},{id:B,business_id:B,name:'other'}],
  business_members:[{business_id:A,user_id:U,role:'admin'}],
  orders:[{id:uuid(1),business_id:A,order_number:'100001',product_details:'Shoe',status:'pending',currency:'BDT',total_amount:100,created_at:'2026-12-01T05:00:00Z'},{id:uuid(2),business_id:A,order_number:'100002',product_details:'Bag',status:'confirmed',currency:'BDT',total_amount:250,created_at:'2026-12-02T05:00:00Z'},{id:uuid(3),business_id:B,order_number:'200001',status:'confirmed',currency:'USD',total_amount:999,created_at:'2026-12-02T05:00:00Z'}],
  business_products:[{id:uuid(4),business_id:A,name:'Shoe',sku:'SHOE',currency:'BDT',price:100,stock_quantity:4,updated_at:'2026-11-01T00:00:00Z'},{id:uuid(5),business_id:B,name:'Foreign',price:999,stock_quantity:2,updated_at:'2026-11-01T00:00:00Z'}],
  customers:[{id:uuid(6),business_id:A,name:'Mock customer',phone:'01700000001'},{id:uuid(7),business_id:B,name:'Foreign',phone:'01700000002'}],
  knowledge_articles:[{id:uuid(8),business_id:A,title:'Delivery',content:'Two days',category:'Shipping',updated_at:'2026-11-01T00:00:00Z'}],
  support_ai_settings:[{business_id:A,enabled:false,system_prompt:'Old instructions',updated_at:'2026-11-01T00:00:00Z'}],
  support_conversations:[{id:uuid(9),business_id:A,display_name:'Mock customer',sender_id:'123456789',channel:'telegram'}],
  support_messages:[{id:uuid(10),business_id:A,conversation_id:uuid(9),direction:'inbound',text:'Order delivery?',created_at:'2026-12-02T05:00:00Z',deleted_at:null},{id:uuid(11),business_id:A,conversation_id:uuid(9),direction:'outbound',text:'Stock available',created_at:'2026-12-03T05:00:00Z',deleted_at:null},{id:uuid(12),business_id:A,conversation_id:uuid(9),direction:'inbound',text:'deleted complaint',created_at:'2026-12-03T06:00:00Z',deleted_at:'2026-12-03T07:00:00Z'},{id:uuid(13),business_id:B,conversation_id:uuid(9),direction:'inbound',text:'Foreign secret',created_at:'2026-12-03T06:00:00Z',deleted_at:null}]
 };
 const calls=[];
 function builder(table){
  let predicates=[],mode='read',payload,fields,opts={},limit=Infinity,sort, single=false;
  const q={select(f,o){fields=f;opts=o??{};return q},eq(k,v){predicates.push(r=>r[k]===v);return q},in(k,v){predicates.push(r=>v.includes(r[k]));return q},is(k,v){predicates.push(r=>r[k]===v);return q},gte(k,v){predicates.push(r=>r[k]>=v);return q},lt(k,v){predicates.push(r=>r[k]<v);return q},gt(k,v){predicates.push(r=>r[k]>v);return q},order(k){sort=k;return q},limit(n){limit=n;return q},maybeSingle(){single=true;return q},insert(v){mode='insert';payload=v;return q},update(v){mode='update';payload=v;return q},delete(){mode='delete';return q},then(resolve,reject){
   try{
    calls.push({table,mode});
    let rows=db[table].filter(r=>r.business_id===A&&predicates.every(p=>p(r)));
    if(mode==='insert'){if(payload.business_id!==A||db[table].some(r=>payload.id&&r.id===payload.id||table==='support_ai_settings'&&r.business_id===payload.business_id))return resolve({data:null,error:{message:'conflict'}});const r={updated_at:'2026-12-01T00:00:00Z',...payload};if(table==='orders')r.order_number='NEW';db[table].push(r);return resolve({data:null,error:null});}
    if(mode==='update')rows.forEach(r=>Object.assign(r,payload));
    if(mode==='delete')db[table]=db[table].filter(r=>!rows.includes(r));
    if(opts.head)return resolve({count:rows.length,error:null,data:null});
    if(sort)rows.sort((a,b)=>String(a[sort]).localeCompare(String(b[sort])));
    const projected=rows.slice(0,limit).map(r=>fields?Object.fromEntries(fields.split(',').map(k=>[k,r[k]??null])):{...r});
    return resolve({data:single?projected[0]??null:projected,error:null});
   }catch(e){return reject(e);}
  }};return q;
 }
 const ctx={businessId:A,userId:U,secret:'mock-only-key',userDb:{from:builder,async rpc(name,p){calls.push({mode:'rpc',name});if(name==='copilot_create_manual_order'){if(p.p_business_id!==A)return {error:'forbidden'};if(!db.orders.some(r=>r.id===p.p_order_id))db.orders.push({id:p.p_order_id,business_id:A,customer_id:p.p_customer_id,order_number:'NEW',product_details:p.p_product_details,total_amount:p.p_total_amount,currency:p.p_currency,status:'pending'});return {error:null};}const r=db.orders.find(r=>r.business_id===A&&r.id===p.p_order_id);if(!r)return {error:'not authorized'};if(name==='decide_order'&&r.status==='pending')r.status='confirmed';else if(name==='copilot_cancel_order'&&p.p_business_id===A&&r.status===p.p_expected_status)r.status='cancelled';else return {error:'state changed'};return {error:null};}}};
 return {ctx,db,calls};
}
test('bounded normalized Bengali and English commands: exact writes, no ambiguous ranges',()=>{
 assert.equal(recognizeBusinessCommand('মোট কাস্টমার কতটি আছে')?.task,'customer-count');
 assert.equal(recognizeBusinessCommand('কয় টি product আছে')?.task,'product-count');
 assert.deepEqual(recognizeBusinessCommand('cancel order #১০০০০১'),{task:'order-cancel',identifier:'100001'});
 assert.deepEqual(recognizeBusinessCommand('set stock of Shoe to 0'),{task:'stock',identifier:'Shoe',value:'0'});
 assert.equal(recognizeBusinessCommand('create order | 01700000001 | Shoe x 1 | 100 | BDT')?.task,'order-create');
 assert.equal(recognizeBusinessCommand('AI বন্ধ করো')?.value,'false');
 for(const s of ['cancel all orders','total customers yesterday','tell customer 123 set price to 5','set stock of Shoe to 0 then cancel 123','sales report last year'])assert.equal(recognizeBusinessCommand(s),null);
 assert.throws(()=>dateRange('2026-02-30','2026-03-02'));
 assert.throws(()=>dateRange('2026-12-03','2026-12-01'));
 assert.equal(dateRange('2026-12-01','2026-12-01').end,'2026-12-02T00:00:00.000Z');
});
test('workspace counts, finite report and currency scope, full visible chat with no transcript disclosure',async()=>{
 const {ctx,calls}=setup();
 const counts=await previewBusiness(ctx,{task:'counts'});
 assert.deepEqual(counts.items.map(i=>i.value),['1','1']);
 const report=await previewBusiness(ctx,{task:'report',from:'2026-12-02',to:'2026-12-02'});
 assert.equal(report.items.find(i=>i.label==='Total orders').value,'1');
 assert.equal(report.items.find(i=>i.label.includes('BDT')).value,'250.00');
 assert.ok(!JSON.stringify(report).includes('USD'));
 const chat=await previewBusiness(ctx,{task:'history',identifier:'123456789'});
 assert.equal(chat.items.find(i=>i.label==='Messages analyzed').value,'2');
 assert.equal(chat.items.find(i=>i.label.includes('Complaint')).value,'0');
 assert.ok(!JSON.stringify(chat).includes('Foreign secret'));
 assert.ok(calls.every(c=>c.mode==='read'));
});
test('business overview is a verified workspace snapshot; report adds honest status percentages',async()=>{
 const {ctx,db,calls}=setup();
 db.business_products[0].is_active=true;db.business_products[0].stock_quantity=0;
 const o=await previewBusiness(ctx,{task:'overview',language:'en'});
 assert.equal(o.items.find(i=>i.label==='Total orders').value,'2');
 assert.equal(o.items.find(i=>i.label==='Customers').value,'1');
 assert.equal(o.items.find(i=>i.label==='Active products with zero stock').value,'1');
 assert.equal(o.items.find(i=>i.label==='Inbox conversations').value,'1');
 assert.ok(calls.every(c=>c.mode==='read'));
 assert.doesNotMatch(JSON.stringify(o),/Foreign|999|USD/);
 const report=await previewBusiness(ctx,{task:'report',language:'en'});
 assert.equal(report.items.find(i=>i.label==='Confirmed share of orders').value,'50.0%');
 assert.equal(report.items.find(i=>i.label==='Cancelled or rejected share').value,'0.0%');
 assert.match(report.reply,/not payments|not revenue/i);
});
test('Bangladesh date report includes orders from local midnight, excludes neighboring days and other workspace',async()=>{
 const {ctx,db}=setup();
 db.orders=[
  {id:uuid(20),business_id:A,order_number:'1',status:'confirmed',created_at:'2026-12-30T17:59:59.999Z',total_amount:100,currency:'BDT'},
  {id:uuid(21),business_id:A,order_number:'2',status:'confirmed',created_at:'2026-12-30T18:00:00.000Z',total_amount:200,currency:'BDT'},
  {id:uuid(22),business_id:A,order_number:'3',status:'pending',created_at:'2026-12-31T17:59:59.999Z',total_amount:300,currency:'BDT'},
  {id:uuid(23),business_id:A,order_number:'4',status:'confirmed',created_at:'2026-12-31T18:00:00.000Z',total_amount:400,currency:'BDT'},
  {id:uuid(24),business_id:B,order_number:'5',status:'confirmed',created_at:'2026-12-30T18:00:00.000Z',total_amount:999,currency:'USD'}
 ];
 const r=await previewBusiness(ctx,{task:'order-count',status:'all',from:'2026-12-31',to:'2026-12-31',dateTimezone:'Asia/Dhaka',language:'en'});
 assert.equal(r.items.find(i=>i.label==='Verified order count').value,'2');
 assert.match(r.reply,/Asia\/Dhaka/);
 const report=await previewBusiness(ctx,{task:'report',from:'2026-12-31',to:'2026-12-31',dateTimezone:'Asia/Dhaka',language:'en'});
 assert.equal(report.items.find(i=>i.label==='Confirmed order value · BDT').value,'200.00');
 assert.ok(!JSON.stringify(report).includes('USD'));
});
test('manual order preview is read-only, approval inserts once, cross-scope/expiry/tamper rejected',async()=>{
 const {ctx,db,calls}=setup();
 const p=await previewBusiness(ctx,{task:'order-create',identifier:'01700000001',details:'Shoe x 1',amount:'100',currency:'BDT'});
 const token=p.businessApproval.token;
 assert.equal(db.orders.length,3);assert.ok(calls.every(c=>c.mode==='read'));
 assert.throws(()=>readBusinessTicket(token,{...ctx,businessId:B}));
 assert.throws(()=>readBusinessTicket(token,{...ctx,userId:B}));
 assert.throws(()=>readBusinessTicket(token+'X',ctx));
 assert.throws(()=>readBusinessTicket(token,ctx,Date.now()+601000));
 await approveBusiness(ctx,token);await approveBusiness(ctx,token);
 assert.equal(db.orders.length,4);assert.equal(db.orders[3].status,'pending');
});
test('workspace membership rechecked; stale product preview and other tenant refused',async()=>{
 const {ctx,db}=setup();
 await assert.rejects(()=>previewBusiness(ctx,{task:'stock',identifier:'Foreign',value:'0'}));
 await assert.rejects(()=>previewBusiness(ctx,{task:'stock',identifier:'Shoe',value:'0.5'}));
 const p=await previewBusiness(ctx,{task:'price',identifier:'SHOE',value:'120.50'});
 assert.equal(db.business_products[0].price,100);
 db.business_products[0].updated_at='2026-12-03T00:00:00Z';
 await assert.rejects(()=>approveBusiness(ctx,p.businessApproval.token),/Record changed/);
 const next=await previewBusiness(ctx,{task:'stock',identifier:'Shoe',value:'0'});
 db.business_members[0].role='unknown';
 await assert.rejects(()=>approveBusiness(ctx,next.businessApproval.token),/Copilot access/);
 db.business_members[0].role='owner';
 await approveBusiness(ctx,next.businessApproval.token);
 assert.equal(db.business_products[0].stock_quantity,0);
 assert.equal(db.business_products[1].stock_quantity,2);
});
test('confirm and cancel only exact allowed status with existing/scoped RPC',async()=>{
 const {ctx,db}=setup();
 const p=await previewBusiness(ctx,{task:'order-confirm',identifier:'#100001'});
 await approveBusiness(ctx,p.businessApproval.token);
 assert.equal(db.orders[0].status,'confirmed');
 const c=await previewBusiness(ctx,{task:'order-cancel',identifier:'#100001'});
 await approveBusiness(ctx,c.businessApproval.token);
 assert.equal(db.orders[0].status,'cancelled');
 await assert.rejects(()=>previewBusiness(ctx,{task:'order-cancel',identifier:'#200001'}));
});
test('knowledge add-edit-delete and safe settings; preserve unrelated prompt',async()=>{
 const {ctx,db}=setup();
 const add=await previewBusiness(ctx,{task:'knowledge-add',value:'Return policy',details:'Seven days',category:'Policies'});
 await approveBusiness(ctx,add.businessApproval.token);
 const edit=await previewBusiness(ctx,{task:'knowledge-edit',identifier:'Return policy',value:'Return policy',details:'Five days',category:'Policies'});
 await approveBusiness(ctx,edit.businessApproval.token);
 const del=await previewBusiness(ctx,{task:'knowledge-delete',identifier:'Return policy'});
 assert.equal(db.knowledge_articles.length,2);await approveBusiness(ctx,del.businessApproval.token);
 assert.equal(db.knowledge_articles.length,1);
 const on=await previewBusiness(ctx,{task:'ai-enabled',value:'true'});
 await approveBusiness(ctx,on.businessApproval.token);
 assert.equal(db.support_ai_settings[0].enabled,true);
 assert.equal(db.support_ai_settings[0].system_prompt,'Old instructions');
});
test('migration explicitly checks membership, business and expected status, no broad policy',()=>{
 const migration=readFileSync(new URL('../supabase/migrations/202612210001_admin_copilot_business_writes.sql',import.meta.url),'utf8');
 assert.match(migration,/role in \('owner','admin'\)/);assert.match(migration,/business_id=p_business_id and id=p_order_id for update/);
 assert.match(migration,/current_status<>p_expected_status/);assert.match(migration,/revoke all.*from public,anon/);
 assert.doesNotMatch(migration,/create policy/i);
});
test('chat analysis paginates beyond a single 200-row batch and does not claim completeness above the cap',async()=>{
 const {ctx,db}=setup();
 for(let i=0;i<205;i++)db.support_messages.push({id:uuid(100+i),business_id:A,conversation_id:uuid(9),direction:'inbound',text:'Payment',created_at:'2026-12-04T00:00:00Z',deleted_at:null});
 const r=await previewBusiness(ctx,{task:'history',identifier:'123456789'});
 assert.equal(r.items.find(i=>i.label==='Messages analyzed').value,'207');
 assert.equal(r.items.find(i=>i.label.includes('Payment')).value,'205');
 for(let i=0;i<5000;i++)db.support_messages.push({id:uuid(1000+i),business_id:A,conversation_id:uuid(9),direction:'inbound',text:'Mock',created_at:'2026-12-04T00:00:00Z',deleted_at:null});
 const limited=await previewBusiness(ctx,{task:'history',identifier:'123456789'});
 assert.ok(!limited.items.some(i=>i.label==='Messages analyzed'));
 assert.match(limited.reply,/৫,০০০/);
});

test('Moderator runs every signed business change through the isolated server RPC',async()=>{
 const inputs=[
  {task:'order-create',details:'Shoe',amount:'100'},
  {task:'order-confirm',identifier:'#100001'},
  {task:'order-cancel',identifier:'#100002'},
  {task:'price',identifier:'SHOE',value:'120'},
  {task:'stock',identifier:'SHOE',value:'0'},
  {task:'knowledge-add',value:'Holiday',details:'Closed'},
  {task:'knowledge-edit',identifier:'Delivery',value:'Delivery',details:'Tomorrow'},
  {task:'knowledge-delete',identifier:'Delivery'},
  {task:'ai-enabled',value:'true'},
  {task:'ai-prompt',details:'Reply in Bengali'}
 ];
 for(const input of inputs){
  const {ctx,db,calls}=setup();
  db.business_members[0].role='agent';
  let writes=0;
  const preview=await previewBusiness(ctx,input);
  const token=preview.businessApproval.token;
  const ticket=readBusinessTicket(token,ctx);
  ctx.database={async rpc(name,args){
   assert.equal(name,'copilot_moderator_apply');
   assert.deepEqual(args,{p_business_id:A,p_actor:U,p_task:input.task,p_id:ticket.id,p_before:ticket.before,p_after:ticket.after});
   const table=input.task.startsWith('order-')?'orders':input.task.startsWith('knowledge-')?'knowledge_articles':input.task.startsWith('ai-')?'support_ai_settings':'business_products';
   const rows=db[table],index=rows.findIndex(r=>r.business_id===A&&(r.id??r.business_id)===ticket.id);
   if(ticket.before===null)rows.push({id:ticket.id,business_id:A,...ticket.after,order_number:'NEW'});
   else if(input.task==='knowledge-delete')rows.splice(index,1);
   else Object.assign(rows[index],ticket.after);
   writes++;
   return {error:null};
  }};
  await assert.rejects(()=>approveBusiness(ctx,token+'x'));
  await assert.rejects(()=>approveBusiness({...ctx,businessId:B},token));
  await assert.rejects(()=>approveBusiness({...ctx,userId:B},token));
  assert.equal(writes,0);
  await approveBusiness(ctx,token);
  await approveBusiness(ctx,token);
  assert.equal(writes,1,input.task);
  assert.ok(calls.every(c=>c.mode==='read'));
 }
});
test('Moderator writes stop on revoked membership, stale data, missing RPC or unverified result',async()=>{
 const {ctx,db}=setup();
 const member=db.business_members[0];member.role='agent';
 const {businessApproval:{token}}=await previewBusiness(ctx,{task:'stock',identifier:'SHOE',value:'20'});
 let calls=0;
 ctx.database={async rpc(){calls++;return {error:'not installed'}}};
 db.business_members.length=0;
 await assert.rejects(()=>approveBusiness(ctx,token),/access changed/);
 db.business_members.push(member);
 db.business_products[0].stock_quantity=1;
 await assert.rejects(()=>approveBusiness(ctx,token),/Record changed/);
 assert.equal(calls,0);
 db.business_products[0].stock_quantity=4;
 await assert.rejects(()=>approveBusiness(ctx,token),/not confirmed/);
 ctx.database.rpc=async()=>({error:null});
 await assert.rejects(()=>approveBusiness(ctx,token),/could not be verified/);
 assert.equal(db.business_products[0].stock_quantity,4);
});
test('Moderator RPC is server-only, checks the actor and keeps direct RLS intact',()=>{
 const sql=readFileSync(new URL('../supabase/migrations/202612220001_copilot_moderator_apply.sql',import.meta.url),'utf8');
 assert.match(sql,/security invoker set search_path = ''/);
 assert.match(sql,/business_id=p_business_id and user_id=p_actor and role='agent' for share/);
 assert.match(sql,/revoke all on function public\.copilot_moderator_apply\(.*\) from public,anon,authenticated/);
 assert.match(sql,/grant execute on function public\.copilot_moderator_apply\(.*\) to service_role/);
 assert.doesNotMatch(sql,/create policy|alter table|security definer|execute format|grant .* to authenticated/i);
 assert.match(sql,/decided_by=p_actor/);
 assert.match(sql,/o\.business_id=p_business_id and o\.id=p_id/);
 assert.match(sql,/updated_at=v_version/);
});

test('POST checks real membership for every role and queues only a matching approved reply',async()=>{
 const {ctx,db}=setup();
 const queued=[],discovered=[],chosenModels=[],mediaCalls=[];
 db.support_ai_api_keys=[
  {id:uuid(80),business_id:A,label:'Business OpenAI',provider:'openai',model:'configured-model',enabled:true,priority:1,key_ciphertext:'business-cipher'},
  {id:uuid(81),business_id:A,label:'Disabled key',provider:'gemini',model:'configured-model',enabled:false,priority:2,key_ciphertext:'disabled-cipher'},
  {id:uuid(82),business_id:B,label:'Foreign key',provider:'anthropic',model:'configured-model',enabled:true,priority:1,key_ciphertext:'foreign-cipher'}
 ];
 db.support_outbox=[];
 db.support_conversations[0].assigned_to=null;
 const scoped={from(table){
  const q=ctx.userDb.from(table);
  q.single=q.maybeSingle;
  return q;
 }};
 const server={...scoped,auth:{getUser:async token=>({data:{user:token==='session'?{id:U}:null}})}};
 const client={...scoped,async rpc(name,args){
  queued.push({name,args});
  return {data:uuid(100),error:null};
 }};
 const modules={
  'next/server':{NextResponse:Response},
  '@supabase/supabase-js':{createClient:()=>client},
  '@/lib/support-telegram-connect':{db:()=>server},
  '@/lib/support-channel-credentials':{decryptChannelCredential:(cipher,id)=>{assert.equal(cipher,'business-cipher');assert.equal(id,uuid(80));return 'mock-provider-key';}},
  '@/lib/support-ai-model-discovery':{discoverAiModels:async(provider,key)=>{assert.equal(provider,'openai');assert.equal(key,'mock-provider-key');discovered.push(provider);return {models:['gpt-5-mini','gpt-5','gpt-5-pro','gpt-4.1','gpt-4.1-mini'],discoveredAt:'2026-12-30T00:00:00Z'};}},
  '@/lib/copilot-attachment-provider':{analyzeAttachments:async(_db,workspace,command,attachments,selection)=>{mediaCalls.push({workspace,command,attachments,selection});return {reply:'Read-only analysis',videoMode:null,truncated:false};}},
  '@/lib/admin-copilot-provider':{interpretCommand:async(_db,_workspace,command,_stock,_topics,selection)=>{
   if(selection)chosenModels.push(selection);
   if(command==='কয় টি product আছে maxxn এ'||command==='কয় টি product আছে other এ')return load('admin-copilot').parseIntent(JSON.stringify({action:'business-read',tool:'product-count',filter:'all',workspace:null}),command);
   if(command==='Could you give me the total number of saved products, please?')return load('admin-copilot').parseIntent(JSON.stringify({action:'business-read',tool:'product-count',filter:'all',workspace:null}),command);
   if(command==='I need a catalog total for other workspace')return load('admin-copilot').parseIntent(JSON.stringify({action:'business-read',tool:'product-count',filter:'all',workspace:'other'}),command);
   if(command==='Please add a new Green cap'){
    return load('admin-copilot').parseIntent(JSON.stringify({action:'business-write',tool:'product-add',workspace:null,value:'Green cap'}),command);
   }
   if(command==='Add a blue bag with price 350 in workspace maxxn'||command==='Add a blue bag with price 350 in workspace other'){
    return load('admin-copilot').parseIntent(JSON.stringify({action:'business-write',tool:'product-add',workspace:command.endsWith('other')?'other':'maxxn',value:'blue bag',amount:'350'}),command);
   }
   if(command==='Tell me about Shoe')return load('admin-copilot').parseIntent(JSON.stringify({action:'business-read',tool:'product-detail',identifier:'Shoe',workspace:null}),command);
   throw Error('Provider not needed');
  }}
 };
 const route={};
 const source=readFileSync(new URL('../app/api/copilot/route.ts',import.meta.url),'utf8');
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('exports','require','process',compiled)(route,id=>modules[id]??load(id.replace('@/lib/','')),{env:{
  NEXT_PUBLIC_SUPABASE_URL:'https://mock.invalid',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'mock',SUPABASE_SERVICE_ROLE_KEY:ctx.secret
 }});
 const post=(input,business=A,token='session')=>route.POST(new Request('https://mock.invalid/api/copilot',{
  method:'POST',headers:{authorization:'Bearer '+token,'x-business-id':business},body:JSON.stringify(input)
 }));
 const modelList=await post({action:'models-list'});assert.equal(modelList.status,200);
 const keys=await modelList.json();assert.equal(keys.canSelect,true);assert.deepEqual(keys.keys.map(k=>k.id),[uuid(80)]);
 assert.doesNotMatch(JSON.stringify(keys),/cipher|foreign-cipher|key_hint/);
 assert.equal((await post({action:'models-discover',keyId:uuid(81)})).status,404);
 assert.equal((await post({action:'models-discover',keyId:uuid(82)})).status,404);
 assert.equal(discovered.length,0);
 const models=await post({action:'models-discover',keyId:uuid(80)});assert.equal(models.status,200);
 const available=await models.json();assert.equal(available.choices.length,4);assert.equal(available.choices[0].model,'gpt-5-pro');assert.doesNotMatch(JSON.stringify(available),/mock-provider-key|business-cipher/);
 const pick=available.choices[0];
 const file={kind:'text',name:'sample.txt',mime:'text/plain',data:Buffer.from('Test only').toString('base64')};
 const mediaInput={action:'attachment-analysis',command:'Summarize this file',attachments:[file],modelSelection:pick.token};
 const media=await post(mediaInput);assert.equal(media.status,200);assert.deepEqual(await media.json(),{reply:'Read-only analysis',videoMode:null,truncated:false,targets:[],kind:'attachment-analysis'});
 assert.equal(mediaCalls[0].workspace,A);assert.deepEqual(mediaCalls[0].selection,{keyId:uuid(80),provider:'openai',model:'gpt-5-pro'});assert.equal(queued.length,0);
 assert.equal((await post({...mediaInput,attachments:[{...file,data:'invalid'}]})).status,400);
 assert.equal((await post(mediaInput,B)).status,403);
 assert.equal((await post({...mediaInput,modelSelection:pick.token+'forged'})).status,409);
 assert.equal(mediaCalls.length,1);
 const selectedResponse=await post({action:'preview',command:'Could you give me the total number of saved products, please?',modelSelection:pick.token});
 assert.equal(selectedResponse.status,200);assert.deepEqual(chosenModels[0],{keyId:uuid(80),provider:'openai',model:'gpt-5-pro'});
 assert.equal((await post({action:'preview',command:'Could you give me the total number of saved products, please?',modelSelection:pick.token+'forged'})).status,409);
 db.business_members[0].role='agent';
 assert.deepEqual(await (await post({action:'models-list'})).json(),{canSelect:false,keys:[]});
 assert.equal((await post({action:'models-discover',keyId:uuid(80)})).status,403);
 assert.equal((await post({action:'preview',command:'Could you give me the total number of saved products, please?',modelSelection:pick.token})).status,403);
 db.business_members[0].role='admin';
 const request={action:'message-preview',identifier:uuid(9),text:'ধন্যবাদ'};
 let approval;
 for(const role of ['owner','admin','agent']){
  db.business_members[0].role=role;
  for(const command of ['বর্তমানে প্রোডাক্ট কি কি আছে','তুমি knowledge base বর্তমানে কি কি file save আছে']){
   const response=await post({action:'preview',command});
   assert.equal(response.status,200,command);assert.equal((await response.json()).kind,'business-read');
  }
  const natural=await post({action:'preview',command:'কয় টি product আছে maxxn এ'});
  assert.equal(natural.status,200);
  const verified=await natural.json();assert.equal(verified.kind,'business-read');assert.match(verified.reply,/Workspace: maxxn/);assert.match(verified.reply,/১/);
  const other=await post({action:'preview',command:'কয় টি product আছে other এ'});
  assert.equal(other.status,200);const refusal=await other.json();assert.equal(refusal.kind,'clarify');assert.ok(!refusal.items);
  const aiNatural=await post({action:'preview',command:'Could you give me the total number of saved products, please?'});
  assert.equal(aiNatural.status,200);assert.equal((await aiNatural.json()).kind,'business-read');
  const aiOther=await post({action:'preview',command:'I need a catalog total for other workspace'});
  assert.equal(aiOther.status,200);assert.equal((await aiOther.json()).kind,'clarify');
  const detail=await post({action:'preview',command:'Tell me about Shoe'});
  assert.equal(detail.status,200);assert.equal((await detail.json()).kind,'business-read');
  const res=await post(request);
  assert.equal(res.status,200);
  const data=await res.json();
  assert.equal(data.targets.length,1);
  assert.equal(data.targets[0].id,uuid(9));
  approval={action:'approve',tokens:[data.targets[0].token]};
 }
 assert.equal(queued.length,0);
 // Real authenticated route must resolve smart reads locally, requery on a signed
 // continuation and never send an outcome invented by the model.
 const stamp=new Date().toISOString();
 db.orders.push({id:uuid(71),business_id:A,order_number:'100071',status:'confirmed',created_at:stamp,currency:'BDT',total_amount:99});
 db.orders.push({id:uuid(72),business_id:B,order_number:'200072',status:'confirmed',created_at:stamp,currency:'USD',total_amount:999});
 const smart=await post({action:'preview',command:'how many orders today?'});
 assert.equal(smart.status,200);const smartData=await smart.json();
 assert.equal(smartData.kind,'business-read');assert.match(smartData.reply,/Asia\/Dhaka/);
 assert.ok(typeof smartData.readContext==='string');
 assert.equal(smartData.items.find(i=>i.label==='Verified order count').value,'1');
 const follow=await post({action:'preview',command:'confirmed?',readContext:smartData.readContext});
 assert.equal(follow.status,200);const followData=await follow.json();
 assert.equal(followData.kind,'business-read');
 assert.equal(followData.items.find(i=>i.label==='Verified order count').value,'1');
 assert.match(followData.reply,/confirmed/);
 const badContext=await post({action:'preview',command:'yesterday?',readContext:smartData.readContext+'x'});
 assert.equal((await badContext.json()).kind,'clarify');
 const noContext=await post({action:'preview',command:'yesterday?'});
 assert.equal((await noContext.json()).kind,'clarify');
 const namedSmart=await post({action:'preview',command:'how many orders today in other'});
 assert.equal((await namedSmart.json()).kind,'clarify');
 db.business_members[0].role='admin';
 const capability=await post({action:'preview',command:'তুমি কি প্রোডাট এড করতে পারবে'});
 const capabilityData=await capability.json();assert.match(capabilityData.reply,/পণ্যের নাম ও দাম/);assert.equal(capabilityData.kind,'business-draft');assert.equal(capabilityData.productDraft.task,'product-add');
 const partial=await post({action:'preview',command:'Please add a new Green cap'});const draft=await partial.json();assert.equal(draft.kind,'business-draft');assert.equal(draft.productDraft.value,'Green cap');assert.equal(draft.businessApproval,undefined);
 const continued=await post({action:'preview',command:'দাম 350, স্টক 5',productDraftContext:draft.productDraftContext});
 const continuation=await continued.json();assert.equal(continuation.kind,'business-preview');assert.equal(continuation.businessApproval.after.find(x=>x.label==='name').value,'Green cap');
 const beforeCount=db.business_products.length;
 const foreignWrite=await post({action:'preview',command:'Add a blue bag with price 350 in workspace other'});
 assert.equal((await foreignWrite.json()).kind,'clarify');
 assert.equal(db.business_products.length,beforeCount);
 const localAdd=await post({action:'preview',command:'নীল জুতা, দাম ১২০০ টাকা, স্টক ২০, যোগ করো'});
 const localPreview=await localAdd.json();assert.equal(localPreview.kind,'business-preview');assert.equal(db.business_products.length,beforeCount);
 const modelAdd=await post({action:'preview',command:'Add a blue bag with price 350 in workspace maxxn'});
 const modelPreview=await modelAdd.json();assert.equal(modelPreview.kind,'business-preview');
 assert.equal(db.business_products.length,beforeCount);
 const saved=await post({action:'business-approve',token:modelPreview.businessApproval.token});assert.equal(saved.status,200);assert.equal(db.business_products.length,beforeCount+1);
 assert.equal(db.business_products.at(-1).name,'blue bag');assert.equal(db.business_products.at(-1).stock_quantity,null);
 const hello=await post({action:'preview',command:'হ্যালো'});
 assert.match((await hello.json()).reply,/BartaCare Copilot/);
 const overview=await post({action:'preview',command:'business overview'});
 assert.equal((await overview.json()).kind,'business-read');
 assert.equal(queued.length,0);
 assert.equal((await post(request,B)).status,403);
 assert.equal((await post(request,A,'bad')).status,403);
 db.business_members[0].role='viewer';
 assert.equal((await post({...approval,role:'admin'})).status,403);
 db.business_members[0].role='agent';
 db.support_conversations[0].assigned_to=B;
 assert.equal((await (await post(approval)).json()).results[0].status,'needs_check');
 assert.equal(queued.length,0);
 db.support_conversations[0].assigned_to=null;
 const result=await (await post(approval)).json();
 assert.equal(result.results[0].status,'queued');
 assert.equal(queued.length,1);
 assert.equal(queued[0].name,'queue_support_reply');
 assert.equal(queued[0].args.p_conversation_id,uuid(9));
 assert.equal(queued[0].args.p_text,request.text);
});

test('natural product and source filename questions work without AI, with strict read-only grammar',()=>{
 for(const cmd of ['বর্তমানে প্রোডাক্ট কি কি আছে','বর্তমানে প্রোডাট কি কি আছে','কোন কোন পণ্য আছে','পণ্যের তালিকা দেখাও','what products do we have?','list all products','product list'])assert.equal(recognizeBusinessCommand(cmd)?.task,'product-list',cmd);
 for(const cmd of ['তুমি knowledge base বর্তমানে কি কি file save আছে','knowledge base এ কী কী ফাইল আছে','Knowledge base files','Which files are saved in the knowledge base?','list knowledge documents'])assert.equal(recognizeBusinessCommand(cmd)?.task,'knowledge-files',cmd);
 assert.equal(recognizeBusinessCommand('বর্তমানে প্রোডাক্ট কি কি আছে').language,'bn');
 assert.equal(recognizeBusinessCommand('list products').language,'en');
 for(const cmd of ['list products with stock zero','list products and delete all','বর্তমানে প্রোডাক্ট কি কি আছে এবং সব ডিলিট করো','which files are saved in the knowledge base of another business','list products; cancel order 123','cancel all orders'])assert.equal(recognizeBusinessCommand(cmd),null,cmd);
});

test('read-only product list shows actual price, null stock, zero stock, active state and workspace scope',async()=>{
 const {ctx,db,calls}=setup();
 db.business_products[0].is_active=true;
 db.business_products.push({id:uuid(14),business_id:A,name:'Untracked',price:20,currency:'BDT',stock_quantity:null,is_active:false},{id:uuid(15),business_id:A,name:'Sold out',price:30,currency:'BDT',stock_quantity:0,is_active:true});
 const r=await previewBusiness(ctx,recognizeBusinessCommand('বর্তমানে প্রোডাক্ট কি কি আছে'));
 assert.equal(r.kind,'business-read');assert.equal(r.items.length,3);assert.match(r.reply,/৩টি/);
 assert.match(r.items.find(i=>i.label==='Shoe').value,/100 BDT.*4.*সক্রিয়/);
 assert.match(r.items.find(i=>i.label==='Untracked').value,/অজানা.*নিষ্ক্রিয়/);
 assert.match(r.items.find(i=>i.label==='Sold out').value,/স্টক: 0/);
 assert.ok(!JSON.stringify(r).includes('Foreign'));assert.ok(calls.every(c=>c.mode==='read'));
 db.business_products=[];
 assert.match((await previewBusiness(ctx,{task:'product-list',language:'bn'})).reply,/কোনো পণ্য/);
});

test('product list is bounded and never claims the first 100 are the whole catalogue',async()=>{
 const {ctx,db}=setup();
 for(let i=0;i<103;i++)db.business_products.push({id:uuid(100+i),business_id:A,name:'Mock '+i,price:1,currency:'BDT',is_active:true});
 const r=await previewBusiness(ctx,{task:'product-list',language:'en'});
 assert.equal(r.items.length,100);assert.match(r.reply,/first 100/i);
});

test('knowledge source list groups stored filenames and separates articles without filenames',async()=>{
 const {ctx,db,calls}=setup();
 db.knowledge_articles[0].source_filename='policies.txt';
 db.knowledge_articles.push({id:uuid(14),business_id:A,title:'Return',source_filename:'policies.txt'},{id:uuid(15),business_id:A,title:'Catalog',source_filename:'catalog.csv'},{id:uuid(16),business_id:A,title:'Manual',source_filename:null},{id:uuid(17),business_id:B,title:'Private',source_filename:'foreign-secret.txt'});
 const r=await previewBusiness(ctx,recognizeBusinessCommand('তুমি knowledge base বর্তমানে কি কি file save আছে'));
 assert.equal(r.kind,'business-read');assert.match(r.reply,/২টি/);
 assert.equal(r.items.find(i=>i.label==='policies.txt').value,'২টি সংযুক্ত আর্টিকেল');
 assert.ok(r.items.some(i=>i.label==='catalog.csv'));assert.equal(r.items.find(i=>i.label.includes('Source filename ছাড়া')).value,'1');
 assert.ok(!JSON.stringify(r).includes('foreign-secret'));assert.ok(calls.every(c=>c.mode==='read'));assert.match(r.reply,/মূল ফাইলের storage যাচাই করা হয়নি/);
});

test('knowledge source list reads multiple pages, handles no filenames and refuses incomplete counts above cap',async()=>{
 const {ctx,db}=setup();
 for(let i=0;i<501;i++)db.knowledge_articles.push({id:uuid(100+i),business_id:A,source_filename:'same.txt'});
 const r=await previewBusiness(ctx,{task:'knowledge-files',language:'en'});
 assert.equal(r.items.find(i=>i.label==='same.txt').value,'501 linked article(s)');
 db.knowledge_articles=[{id:uuid(1),business_id:A,source_filename:null}];
 assert.match((await previewBusiness(ctx,{task:'knowledge-files',language:'en'})).reply,/No source filenames/);
 for(let i=0;i<5001;i++)db.knowledge_articles.push({id:uuid(100+i),business_id:A,source_filename:'same.txt'});
 const limited=await previewBusiness(ctx,{task:'knowledge-files',language:'en'});
 assert.match(limited.reply,/More than 5,000/);assert.equal(limited.items.length,1);
});

test('AI read tools query authenticated selected workspace and distinguish stock availability',async()=>{
 const {ctx,db,calls}=setup();
 db.business_products[0].is_active=true;
 db.business_products.push({id:uuid(14),business_id:A,name:'Unknown',stock_quantity:null,is_active:true},{id:uuid(15),business_id:A,name:'Zero',stock_quantity:0,is_active:true},{id:uuid(16),business_id:A,name:'Inactive',stock_quantity:5,is_active:false});
 for(const [filter,expected] of [['all','4'],['active','3'],['in-stock','1'],['out-of-stock','1']]){
  const r=await previewBusiness(ctx,{task:'product-count',filter,language:'en'});
  assert.equal(r.items[0].value,expected,filter);
 }
 const customer=await previewBusiness(ctx,{task:'customer-count'});
 assert.equal(customer.items[0].value,'1');
 const k=await previewBusiness(ctx,{task:'knowledge-count'});
 assert.equal(k.items[0].value,'1');
 const conversations=await previewBusiness(ctx,{task:'conversation-count'});
 assert.equal(conversations.items[0].value,'1');
 const messages=await previewBusiness(ctx,{task:'message-count'});
 assert.equal(messages.items[0].value,'2');
 const orders=await previewBusiness(ctx,{task:'order-count',status:'confirmed',from:'2026-12-02',to:'2026-12-02'});
 assert.equal(orders.items[0].value,'1');
 assert.ok(calls.every(c=>c.mode==='read'));
 await assert.rejects(()=>previewBusiness(ctx,{task:'product-count',filter:'foreign'}));
 await assert.rejects(()=>previewBusiness(ctx,{task:'order-count',status:'delivered'}));
});

test('AI exact detail tools never expose another workspace or mutate data',async()=>{
 const {ctx,db,calls}=setup();
 db.business_products[0].is_active=true;
 const product=await previewBusiness(ctx,{task:'product-detail',identifier:'Shoe'});
 assert.match(product.reply,/Shoe/);assert.equal(product.items.find(i=>i.label==='Price').value,'100 BDT');
 const order=await previewBusiness(ctx,{task:'order-status',identifier:'#100001'});
 assert.match(order.reply,/pending/);assert.equal(order.items.find(i=>i.label==='Status').value,'pending');
 const knowledge=await previewBusiness(ctx,{task:'knowledge-detail',identifier:'Delivery'});
 assert.equal(knowledge.items.find(i=>i.label==='Stored content').value,'Two days');
 await assert.rejects(()=>previewBusiness(ctx,{task:'product-detail',identifier:'Foreign'}));
 await assert.rejects(()=>previewBusiness(ctx,{task:'order-status',identifier:'#200001'}));
 assert.ok(calls.every(c=>c.mode==='read'));
});

test('agent product add previews complete fields, preserves unknown stock, saves verified once',async()=>{
 const {ctx,db,calls}=setup();
 const p=await previewBusiness(ctx,{task:'product-add',value:'Blue shoe',amount:'1200',category:'Shoes',sku:'BLUE-1',details:'Canvas',currency:'BDT'});
 assert.equal(p.kind,'business-preview');
 assert.equal(db.business_products.length,2);
 assert.ok(calls.every(c=>c.mode==='read'));
 assert.equal(p.businessApproval.after.find(x=>x.label==='stock_quantity').value,'—');
 await approveBusiness(ctx,p.businessApproval.token);
 await approveBusiness(ctx,p.businessApproval.token);
 assert.equal(db.business_products.length,3);
 assert.deepEqual(db.business_products[2].stock_quantity,null);
 assert.equal(db.business_products[2].price,1200);
 assert.equal(db.business_products[2].name,'Blue shoe');
 assert.equal(db.business_products[2].is_active,true);
 await assert.rejects(()=>previewBusiness(ctx,{task:'product-add',value:'Blue shoe',amount:'1200',sku:'BLUE-1'}),/matching product/);
 await assert.rejects(()=>previewBusiness(ctx,{task:'product-add',value:'No price'}));
 await assert.rejects(()=>previewBusiness(ctx,{task:'product-add',value:'Bad stock',amount:'5',stock:'1.5'}));
});
test('agent product edit only touches supplied fields, rejects stale identity and moderator access',async()=>{
 const {ctx,db}=setup();
 db.business_products[0].description='Original description';db.business_products[0].category=null;db.business_products[0].is_active=true;
 db.business_products[0].image_path='preserve.jpg';
 const p=await previewBusiness(ctx,{task:'product-edit',identifier:'SHOE',value:'New shoe',stock:'0'});
 assert.equal(db.business_products[0].name,'Shoe');
 await approveBusiness(ctx,p.businessApproval.token);
 assert.equal(db.business_products[0].name,'New shoe');
 assert.equal(db.business_products[0].price,100);
 assert.equal(db.business_products[0].description,'Original description');
 assert.equal(db.business_products[0].image_path,'preserve.jpg');
 const stale=await previewBusiness(ctx,{task:'product-edit',identifier:'SHOE',amount:'220'});
 db.business_products[0].updated_at='2027-01-02';
 await assert.rejects(()=>approveBusiness(ctx,stale.businessApproval.token),/Record changed/);
 const q=await previewBusiness(ctx,{task:'product-add',value:'Another',amount:'10'});
 db.business_members[0].role='agent';
 await assert.rejects(()=>approveBusiness(ctx,q.businessApproval.token),/owner or admin/i);
 await assert.rejects(()=>previewBusiness(ctx,{task:'product-add',value:'Another',amount:'10'}),/owner or admin/i);
});

test('product chat draft accepts labeled follow-up only and is not an approval',()=>{
 const {signProductDraft,readProductDraft,continueProductDraft}=load('copilot-product-draft');
 const {ctx}=setup();
 const token=signProductDraft({task:'product-add',value:'নীল জুতা',language:'bn'},ctx);
 const prior=readProductDraft(token,ctx);
 const next=continueProductDraft(prior,'দাম ১২০০ টাকা, স্টক ২০');
 assert.deepEqual(next,{task:'product-add',value:'নীল জুতা',language:'bn',amount:'1200',stock:'20'});
 assert.equal(continueProductDraft(prior,'অর্ডার কত আছে'),null);
 assert.equal(continueProductDraft(prior,'দাম 1200, cancel order #123'),null);
 assert.throws(()=>readProductDraft(token,{...ctx,businessId:B}));
 assert.throws(()=>readProductDraft(token+'x',ctx));
 assert.throws(()=>readProductDraft(token,ctx,Date.now()+601000));
 assert.throws(()=>readBusinessTicket(token,ctx));
});
