import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
function compile(path,bindings,returnValue){
 const source=readFileSync(new URL(path,import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace(/export /g,'');
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 return new Function(...Object.keys(bindings),js+';return '+returnValue)(...Object.values(bindings));
}
const agents=compile('../lib/support-agents.ts',{},'{supportAgentInstruction}');
const usage=compile('../lib/support-ai-usage.ts',{},'{providerTokenUsage}');
const routingCore=compile('../lib/ai-key-routing.ts',{},'{routedKeys,healthCooldown,httpHealth}');
const routing=compile('../lib/support-ai-routing.ts',{...routingCore,...usage},'{loadRoutedKeys,recordKeyHealth,recordRoutedUsage}');
const context=compile('../lib/support-product-context.ts',{},'{selectCatalog,catalogFacts,validCatalogImagePath,providerHistory}');
const orderContext=compile('../lib/support-order-intake.ts',{},'{extractOrderContacts,orderOutputInstruction,parseOrderAnswer,isOrderControl,orderResponseSchema,safeOrderFormatFallback,isOrderConfirmation,normalizeOrderText}');
const orderStatus=compile('../lib/support-order-status.ts',orderContext,'{orderStatusIntent,orderStatusReply}');
for(const scenario of ['normal','broken','repeat purchase','repeat acknowledgement','rate limit'])test(scenario+' '+(scenario==='broken'?'malformed model JSON still queues a safe reply without creating an order: ':'')+'engine scopes catalog, downloads private image, falls back to text on unsupported vision and queues one reply',async()=>{
 const broken=scenario==='broken',rateLimited=scenario==='rate limit';
 const repeat=scenario.startsWith('repeat');
 const tenant='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';let outbox=[],requests=[],downloads=0;const filters=[],usedKeys=[],health=[],metered=[];
 const key={id:'key',provider:'gemini',model:'configured-model',key_ciphertext:'encrypted',purpose:'customer_chatbot',priority:1,enabled:true,cooldown_until:null};
 const product={id:'product',name:'Laptop',description:'Confirmed warranty: 1 year',sku:'L100',category:'Computer',price:1234,currency:'BDT',stock_quantity:2,image_path:tenant+'/abc-123.jpg'};
 const data={orders:repeat?{created_at:'2026-10-25'}:null,support_order_drafts:repeat?{order_id:'old-order',details:{variant:'Size: 42'}}:null,support_conversations:{business_id:tenant,channel:'telegram',sender_id:'customer',ai_paused:false},support_ai_settings:{enabled:true,system_prompt:''},support_messages:[{id:'inbound',direction:'inbound',text:repeat?(scenario==='repeat purchase'?'এটি কিনতে চাই':'ঠিক আছে'):'Laptop colour and price?',created_at:'2026-10-27'},...(repeat?[{id:'summary',direction:'outbound',text:'অর্ডারের তথ্য যাচাই করে নিশ্চিত করুন।',created_at:'2026-10-26'},{id:'old-contact',direction:'inbound',text:'old-contact@example.com',created_at:'2026-10-24'}]:[])],support_ai_api_keys:[{...key,id:'copilot-only',purpose:'admin_copilot',priority:0},key,...(rateLimited?[{...key,id:'backup',purpose:'backup',priority:0}]:[])],knowledge_articles:[],business_products:[product]};
 const db={rpc:async(name,args)=>{if(name==='reply_with_chat_order'&&args.p_job_id===null)return {data:'skipped'};if(name==='reply_with_chat_order'){outbox.push({business_id:tenant,...args});return {data:'queued'}}return {data:name==='claim_support_ai_job'?[{id:'job',business_id:tenant,conversation_id:'conversation',inbound_message_id:'inbound',claim_token:'claim'}]:null}},storage:{from(bucket){assert.equal(bucket,'business-product-images');return {download:async(path)=>{assert.equal(path,product.image_path);downloads++;return {data:new Blob(['photo'],{type:'image/jpeg'})}}}}},from(table){
  const q={like(){return q},select(){return q},in(field,value){filters.push({table,field,value});return q},update(data){health.push(data);return q},or(){return q},abortSignal(){return q},eq(field,value){filters.push({table,field,value});return q},order(){return q},limit(){return q},single:async()=>({data:data[table]}),maybeSingle:async()=>({data:table==='support_messages'?{id:'inbound'}:data[table]}),insert(payload){metered.push(payload);return q},upsert:async(payload)=>{outbox.push(payload);return {}},then(resolve){return Promise.resolve({data:data[table]}).then(resolve)}};return q;
 }};
 const request=async(url,options)=>{const body=JSON.parse(options.body);requests.push(body);if(rateLimited&&requests.length===1)return new Response('{}',{status:429,headers:{'Retry-After':'120'}});if(!repeat&&requests.length===(rateLimited?2:1))return new Response('{}',{status:400});return new Response(JSON.stringify({candidates:[{content:{parts:[{text:broken?'{broken':JSON.stringify({reply:'Laptop price is BDT 1234. Please confirm colour with staff.',order:null})}]}}]}),{status:200});};
 const run=compile('../lib/support-ai-engine.ts',{...context,...orderContext,...orderStatus,...usage,...routing,...routingCore,...agents,adminDb:()=>db,decryptChannelCredential:(_cipher,id)=>{assert.ok(['key','backup'].includes(id));usedKeys.push(id);return 'test-key'},fetch:request,process:{env:{NEXT_PUBLIC_SUPABASE_URL:'https://example.com',SUPABASE_SERVICE_ROLE_KEY:'test'}},Buffer},'processSupportAiJob');
 assert.equal(await run('job'),'queued');if(repeat){assert.equal(outbox.length,1);if(scenario==='repeat acknowledgement'){assert.equal(requests.length,0);assert.equal(outbox[0].p_patch,null)}else{assert.ok(requests.length>0);assert.ok(!JSON.stringify(requests).includes('old-contact@example.com'));assert.deepEqual(outbox[0].p_patch,{})}return}if(broken){assert.equal(outbox[0].p_patch,null);assert.match(outbox[0].p_reply,/could not process/)}
 if(rateLimited){
  assert.deepEqual(usedKeys,['key','backup']);
  assert.equal(health[0].last_health_status,'rate_limited');
  assert.equal(metered.at(-1).purpose,'customer_chatbot');
  assert.equal(metered.at(-1).api_key_id,'backup');
  assert.equal(metered.at(-1).job_id,'job');
 }
 assert.equal(requests[0].generationConfig.responseMimeType,'application/json');assert.deepEqual(requests[0].generationConfig.responseSchema.required,['reply','order']);assert.equal(downloads,1);assert.equal(outbox.length,1);assert.equal(outbox[0].business_id,tenant);
 assert.equal(filters.some(x=>x.table==='support_ai_api_keys'&&x.field==='purpose'&&x.value.includes('customer_chatbot')&&!x.value.includes('admin_copilot')),true);
 assert.equal(filters.some(x=>x.table==='business_products'&&x.field==='business_id'&&x.value===tenant),true);
 assert.equal(filters.some(x=>x.table==='business_products'&&x.field==='is_active'&&x.value===true),true);
 assert.match(JSON.stringify(requests[0].contents),/inlineData/);assert.equal(JSON.stringify(requests[rateLimited?2:1].contents).includes('inlineData'),false);assert.match(requests[rateLimited?2:1].systemInstruction.parts[0].text,/No catalog photos/);assert.match(requests[0].systemInstruction.parts[0].text,/1234/);
});

function telegramThread(rows, draft, {migrationReady=true, lookupFails=false}={}) {
 const tenant='tenant-a', sender='telegram-chat', messages=[], replies=[], calls=[];
 let orderDraft=draft;
 function from(table) {
  const filters=new Map();
  let limit=Infinity;
  let chatOnly=false;
  function result(single) {
   if(table==='orders'){
    if(lookupFails)return {data:null,error:{code:'TEST'}};
    const matched=rows.filter(row=>[...filters].every(([key,value])=>row[key]===value))
      .filter(row=>!chatOnly || row.intake_key?.startsWith('chat:')).slice(0,limit);
    return {data:single ? matched[0]??null : matched};
   }
   const data={
    support_conversations:{channel:'telegram',sender_id:sender,ai_paused:false},
    support_ai_settings:{enabled:true,system_prompt:''},
    support_order_drafts:orderDraft,
    support_messages:single ? messages.find(message=>message.direction==='inbound') : messages,
   };
   return {data:data[table]};
  }
  const query={
   select(){return query;},eq(key,value){filters.set(key,value);return query;},
   order(){return query;},limit(value){limit=value;return query;},
   like(){chatOnly=true;return query;},
   single:async()=>result(true),maybeSingle:async()=>result(true),
   then(resolve){return Promise.resolve(result(false)).then(resolve);},
  };
  return query;
 }
 const db={from,async rpc(name,args){
  calls.push(name);
  if(name==='claim_support_ai_job'){
   return {data:[{id:messages[0].id,business_id:tenant,conversation_id:'chat',inbound_message_id:messages[0].id,claim_token:'claim'}]};
  }
  if(name==='reply_with_chat_order'){
   if(args.p_job_id===null)return migrationReady ? {data:'skipped'} : {error:{code:'PGRST202'}};
   replies.push(args);
   return {data:'queued'};
  }
  return {};
 }};
 const run=compile('../lib/support-ai-engine.ts',{
  ...orderStatus,adminDb:()=>db,process:{env:{NEXT_PUBLIC_SUPABASE_URL:'https://example.com',SUPABASE_SERVICE_ROLE_KEY:'test'}},
 },'processSupportAiJob');
 function add(direction,text,event_id) {
  messages.unshift({id:String(messages.length),direction,text,event_id});
 }
 return {add,replies,calls,async send(text){
  add('inbound',text);
  return run(messages[0].id);
 }};
}

const chatOrder={id:'order-7',business_id:'tenant-a',source_channel:'telegram',
 external_sender_id:'telegram-chat',order_number:'1000007',status:'pending',intake_key:'chat:job-7'};

test('Telegram #1000007 follow-ups use current shop approval independently of submission',async()=>{
 const row={...chatOrder};
 const thread=telegramThread([row],{order_id:row.id});
 thread.add('inbound','Confirm');
 thread.add('outbound','আপনার অর্ডার #1000007 জমা হয়েছে। দোকানের অনুমোদন বাকি।');
 for(const text of ['দোকান অনুমোদন করেছে','করেছে','আমার অর্ডারটি কি কনফার্ম হয়েছে']){
  assert.equal(await thread.send(text),'queued');
  const reply=thread.replies.at(-1);
  assert.equal(reply.p_reply_only,true);
  assert.equal(reply.p_patch,null);
  assert.match(reply.p_reply,/#1000007 জমা হয়েছে। দোকানের অনুমোদন|#1000007 জমা হয়েছে। আপনি/);
  assert.match(reply.p_reply,/দোকানের অনুমোদন এখনো বাকি/);
  thread.add('outbound',reply.p_reply);
 }
 row.status='confirmed';
 assert.equal(await thread.send('হ্যাঁ'),'queued');
 assert.match(thread.replies.at(-1).p_reply,/দোকান অর্ডারটি অনুমোদন করেছে/);
 assert.doesNotMatch(thread.replies.at(-1).p_reply,/পেমেন্ট|ডেলিভারি/);
 await thread.send('অর্ডার #১০০০০০৭ এর পেমেন্ট হয়েছে? ডেলিভারি কবে?');
 assert.match(thread.replies.at(-1).p_reply,/পেমেন্ট.*যাচাই করতে পারছি না.*ডেলিভারি.*যাচাই করতে পারছি না/);
});

test('status resolution rejects foreign orders, respects explicit numbers, and distinguishes ambiguity and lookup failure',async()=>{
 const other={...chatOrder,id:'other',order_number:'1000008'};
 const foreign={...chatOrder,id:'foreign',order_number:'1000009',external_sender_id:'other-chat'};
 const foreignTenant={...chatOrder,id:'tenant',order_number:'1000010',business_id:'tenant-b'};
 const foreignChannel={...chatOrder,id:'channel',order_number:'1000011',source_channel:'website'};
 const thread=telegramThread([chatOrder,other,foreign,foreignTenant,foreignChannel],null);
 for(const number of ['1000009','1000010','1000011','1000012']){
  await thread.send('Order #'+number+' status?');
  assert.match(thread.replies.at(-1).p_reply,/couldn’t verify/);
  assert.doesNotMatch(thread.replies.at(-1).p_reply,/#\d/);
 }
 await thread.send('What is my order status?');
 assert.match(thread.replies.at(-1).p_reply,/Which order/);
 await thread.send('Order #1000008 status?');
 assert.match(thread.replies.at(-1).p_reply,/#1000008/);
 const outage=telegramThread([chatOrder],{order_id:chatOrder.id},{lookupFails:true});
 await outage.send('Order status?');
 assert.match(outage.replies.at(-1).p_reply,/couldn’t verify/);
 assert.doesNotMatch(outage.replies.at(-1).p_reply,/pending/);
});

test('a delivered draft summary permits explicit consent, while unrelated acknowledgements cannot submit it',()=>{
 const draft={order_id:null,summary_outbox_id:'summary'};
 const summary={direction:'outbound',text:'অর্ডারের সারাংশ: তথ্য সঠিক হলে CONFIRM লিখুন।',event_id:'outbox:summary'};
 for(const text of ['Confirm','হ্যাঁ']){
  const inbound={direction:'inbound',text};
  assert.equal(orderStatus.orderStatusIntent([inbound,summary],draft),null);
  const intent=orderStatus.orderStatusIntent([inbound,{direction:'outbound',text:'Can you see the photo?'},summary],draft);
  assert.equal(intent.unclear,true);
 }
});

test('missing migration fails before claiming a Telegram job',async()=>{
 const thread=telegramThread([],null,{migrationReady:false});
 await assert.rejects(thread.send('Order status?'),/order_reply_migration_required/);
 assert.deepEqual(thread.calls,['reply_with_chat_order']);
});
