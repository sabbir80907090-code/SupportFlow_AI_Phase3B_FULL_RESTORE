import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
// Match the existing CI convention; installed TypeScript is available on CI.
// Local Node 24 can run the tests without npm dependencies using native stripping.
let helpers,access;
try{
 const ts=(await import('typescript')).default;
 const source=readFileSync(new URL('../lib/admin-copilot.ts',import.meta.url),'utf8');
 const module={exports:{}};
 new Function('exports','module','require',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(module.exports,module,createRequire(import.meta.url));
 helpers=module.exports;
 const gate=readFileSync(new URL('../lib/copilot-access.ts',import.meta.url),'utf8');
 access={};
 new Function('exports',ts.transpileModule(gate,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(access);
}catch(error){
 if(error?.code!=='ERR_MODULE_NOT_FOUND')throw error;
 helpers=await import('../lib/admin-copilot.ts');
 access=await import('../lib/copilot-access.ts');
}
const {canUseCopilot}=access;
const {normalizeIdentifier,isRecipientIdentifier,recognizeOrderCount,formatOrderCount,parseIntent,phoneVariants,signApproval,readApproval,isOutOfStock}=helpers;
const businessId='11111111-1111-4111-8111-111111111111';
const userId='22222222-2222-4222-8222-222222222222';
const conversationId='33333333-3333-4333-8333-333333333333';
const secret='test-only-not-a-production-key';
const time=1000000;
const input={businessId,userId,conversationId,channel:'telegram',senderId:'123456',text:'Sorry, the product is out of stock.'};
test('Copilot accepts the three stored member roles only',()=>{for(const r of ['owner','admin','agent'])assert.equal(canUseCopilot(r),true);for(const r of ['moderator','user',null,undefined,'superadmin'])assert.equal(canUseCopilot(r),false)});
test('Bangla digit recipient exact matching',()=>{assert.equal(normalizeIdentifier('০১৭১২৩৪৫৬৭৮'),'01712345678');assert.equal(parseIntent(JSON.stringify({action:'message',identifier:'01712345678',text:'দুঃখিত'}),'০১৭১২৩৪৫৬৭৮ নম্বরে বলো').identifier,'01712345678')});
test('reject hallucinated and partial recipient',()=>{for(const identifier of ['12345','777777','0171234567','1712345678'])assert.throws(()=>parseIntent(JSON.stringify({action:'message',identifier,text:'Sorry'}),'01712345678 নম্বরে বলো'))});
test('reject unsupported action or invalid message',()=>{for(const x of [{action:'delete'},{action:'message',identifier:'12345',text:''},{action:'message',identifier:'12345',text:'x'.repeat(2001)}])assert.throws(()=>parseIntent(JSON.stringify(x),'12345'))});
test('phone canonical variants',()=>{assert.ok(phoneVariants('+8801712345678').includes('01712345678'));assert.ok(phoneVariants('01712345678').includes('+8801712345678'))});
test('unknown or negative stock is not zero stock',()=>{for(const s of [null,undefined,'0',-1,1])assert.equal(isOutOfStock(s),false);assert.equal(isOutOfStock(0),true)});
test('signed approval binds recipient, message, user, business and same idempotency key',()=>{const token=signApproval(input,secret,time);const a=readApproval(token,secret,businessId,userId,time);assert.equal(a.text,input.text);assert.equal(a.senderId,input.senderId);assert.equal(a.requestId,readApproval(token,secret,businessId,userId,time+100).requestId);assert.throws(()=>readApproval(token,secret,'other',userId,time));assert.throws(()=>readApproval(token,secret,businessId,'other',time));assert.throws(()=>readApproval(token,secret+'changed',businessId,userId,time))});
test('reject tampered, expired and malformed approvals',()=>{const token=signApproval(input,secret,time);const [body,signature]=token.split('.');const decoded=JSON.parse(Buffer.from(body,'base64url'));decoded.text='Changed';const tampered=Buffer.from(JSON.stringify(decoded)).toString('base64url')+'.'+signature;assert.throws(()=>readApproval(tampered,secret,businessId,userId,time));for(const x of ['',null,'x.y.z',token+'.'])assert.throws(()=>readApproval(x,secret,businessId,userId,time));assert.throws(()=>readApproval(token,secret,businessId,userId,time+600000))});
test('route includes server role guard, workspace scoping, signed approval and existing authenticated queue RPC',()=>{const s=readFileSync(new URL('../app/api/copilot/route.ts',import.meta.url),'utf8');assert.match(s,/auth\.getUser\(token\)/);assert.match(s,/canUseCopilot\(member\?\.role\)/);assert.match(s,/readApproval\(t,ctx\.secret,ctx\.businessId,ctx\.userId\)/);assert.match(s,/userDb\.rpc\('queue_support_reply'/);assert.match(s,/p_request_id:approval\.requestId/);assert.match(s,/stock_quantity/);assert.doesNotMatch(s,/\.from\('support_outbox'\)\.insert/);assert.doesNotMatch(s,/telegramSend\(/)});
test('Copilot visibility stays separate from admin permissions',()=>{const s=readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');assert.match(s,/copilotAllowed\?\[\['AI Copilot'/);assert.match(s,/tab==='AI Copilot'&&copilotAllowed&&<AdminCopilot/);assert.match(s,/!copilotAllowed&&tab==='AI Copilot'/);assert.match(s,/copilotAllowed=canUseCopilot\(membership\?\.role\)/);assert.match(s,/canDecide=membership\?\.role==='owner'\|\|membership\?\.role==='admin';/);assert.match(s,/canDecide\?\[\['API Key Management'/)});

test('guided recipient accepts normalized explicit numbers and UUID only',()=>{
 for(const x of ['০১৭১২৩৪৫৬৭৮','#১০০০০০১','+8801712345678',conversationId,'123456'])assert.ok(isRecipientIdentifier(normalizeIdentifier(x)));
 for(const x of ['','Sabbir','1; DROP TABLE orders','017abc123','123,456','x'.repeat(41)])assert.equal(isRecipientIdentifier(normalizeIdentifier(x)),false);
});
test('guided message preview uses existing tenant-scoped lookup and approval path without invoking AI',()=>{
 const s=readFileSync(new URL('../app/api/copilot/route.ts',import.meta.url),'utf8');
 const guided=s.slice(s.indexOf("if(input?.action==='message-preview')"),s.indexOf("if(input?.action==='preview')"));
 assert.match(guided,/normalizeIdentifier\(input.identifier\)/);
 assert.match(guided,/isRecipientIdentifier\(identifier\).*validText\(input.text\)/);
 assert.match(guided,/await targeted\(ctx,identifier,input.text\)/);
 assert.doesNotMatch(guided,/interpretCommand|queue_support_reply|execute\(/);
});
test('copilot UI requires explicit confirmation of currently selected signed previews',()=>{
 const s=readFileSync(new URL('../components/admin-copilot.tsx',import.meta.url),'utf8');
 assert.match(s,/!confirming\|\|!chosen.length/);
 assert.match(s,/chosen.filter\(t=>available\(t,Date.now\(\)\)\)/);
 assert.match(s,/ask\(\{action:'approve',tokens\}\)/);
 assert.match(s,/dialog.current/);
});

test('ordinary natural-language order counts work in English, Bangla and mixed commands',()=>{
 for(const cmd of ['How many orders are there?','Total orders','count all my orders','কয় টা order আছে','কয়টা order আছে?','আমার মোট অর্ডার কতটি','koyta order ache'])assert.equal(recognizeOrderCount(cmd)?.status,'all',cmd);
 assert.deepEqual(recognizeOrderCount('কয় টা order আছে'),{status:'all',language:'bn'});
 assert.deepEqual(recognizeOrderCount('How many orders are there?'),{status:'all',language:'en'});
});
test('order counts understand verified status aliases, not delivered status',()=>{
 for(const [cmd,status] of [['How many pending orders?', 'pending'],['কনফার্ম অর্ডার কয়টা আছে','confirmed'],['কয়টি বাতিল order আছে','cancelled'],['How many rejected orders?', 'rejected'],['number of approved orders','confirmed']])assert.equal(recognizeOrderCount(cmd)?.status,status,cmd);
});
test('unsupported filters, ambiguous status, other tasks and malicious text do not silently become counts',()=>{
 for(const cmd of ['How many orders today?', 'কয়টা order আছে আজ', 'how many orders for #123456', 'how many orders for shoes', 'How many delivered orders?', 'how many pending and confirmed orders', 'tell customer 123 how many orders', 'show all orders', 'count orders; drop table orders', 'how many stock-out orders', 'how many customers'])assert.equal(recognizeOrderCount(cmd),null,cmd);
});
test('count reply is grounded in validated database integer, including zero',()=>{
 assert.equal(formatOrderCount({status:'all',language:'bn'},7),'আপনার এই Workspace-এ মোট ৭টি অর্ডার আছে।');
 assert.equal(formatOrderCount({status:'pending',language:'en'},1),'Your workspace has 1 pending order.');
 assert.equal(formatOrderCount({status:'cancelled',language:'en'},0),'Your workspace has 0 cancelled orders.');
 for(const count of [NaN,-1,0.5,Infinity,null])assert.throws(()=>formatOrderCount({status:'all',language:'en'},count));
});
test('order count path uses authenticated RLS client and exact HEAD count before any configured AI provider',()=>{
 const s=readFileSync(new URL('../app/api/copilot/route.ts',import.meta.url),'utf8');
 const block=s.slice(s.indexOf('const question=recognizeOrderCount'),s.indexOf('let intent;try{intent=await interpretCommand'));
 assert.match(block,/ctx.userDb.from\('orders'\).select\('id',\{count:'exact',head:true\}\).eq\('business_id',ctx.businessId\)/);
 assert.match(block,/query.eq\('status',question.status\)/);
 assert.match(block,/error\|\|typeof count!=='number'/);
 assert.doesNotMatch(block,/\.insert\(|\.update\(|\.delete\(|\.rpc\(|interpretCommand/);
});

test('AI business-read selection is constrained and preserves explicit workspace hints',()=>{
 const command='কয় টি product আছে maxxn এ';
 const intent=parseIntent(JSON.stringify({action:'business-read',tool:'product-count',filter:'all',workspace:null}),command);
 assert.deepEqual(intent,{action:'business-read',tool:'product-count',filter:'all',workspace:'maxxn',language:'bn'});
 assert.equal(parseIntent(JSON.stringify({action:'business-read',tool:'product-count',filter:'all',workspace:'MAXXN'}),command).workspace,'maxxn');
 assert.equal(parseIntent(JSON.stringify({action:'business-read',tool:'product-count',filter:'in-stock',workspace:null}),'How many products are in stock?').workspace,null);
 const opts={action:'business-read',tool:'product-count',filter:'all',workspace:null};
 for(const bad of [
  {...opts,tool:'knowledge-delete'},
  {...opts,tool:'execute-sql'},
  {...opts,businessId:'other'},
  {...opts,sql:'select * from auth.users'},
  {...opts,filter:'all tenants'},
  {...opts,workspace:'invented'},
  {...opts,workspace:'maxxx',text:'fake count 100'}
 ])assert.throws(()=>parseIntent(JSON.stringify(bad),command));
 assert.throws(()=>parseIntent(JSON.stringify({...opts,workspace:'product'}),command),/Conflicting workspace/);
 assert.throws(()=>parseIntent(JSON.stringify(opts),'How many products today?'),/explicit start and end/);
});

test('AI read identifiers and date bounds must be explicitly supplied and validated',()=>{
 const r={action:'business-read',tool:'order-status',workspace:null,identifier:'#100001'};
 assert.equal(parseIntent(JSON.stringify(r),'What is status of #100001?').identifier,'#100001');
 assert.throws(()=>parseIntent(JSON.stringify({...r,identifier:'#10000'}),'What is status of #100001?'));
 assert.throws(()=>parseIntent(JSON.stringify({...r,identifier:'999'}),'What is status of #100001?'));
 const product={action:'business-read',tool:'product-detail',workspace:null,identifier:'Blue Shoe'};
 assert.equal(parseIntent(JSON.stringify(product),'Blue Shoe কত দাম?').identifier,'Blue Shoe');
 assert.throws(()=>parseIntent(JSON.stringify({...product,identifier:'Red Shoe'}),'Blue Shoe কত দাম?'));
 const count={action:'business-read',tool:'order-count',status:'confirmed',workspace:null,from:'2026-12-01',to:'2026-12-21'};
 assert.equal(parseIntent(JSON.stringify(count),'How many confirmed orders from 2026-12-01 to 2026-12-21?').from,'2026-12-01');
 assert.throws(()=>parseIntent(JSON.stringify({...count,to:'2026-12-22'}),'How many confirmed orders from 2026-12-01 to 2026-12-21?'));
 assert.throws(()=>parseIntent(JSON.stringify({...count,from:undefined,to:undefined}),'How many confirmed orders from 2026-12-01 to 2026-12-21?'));
 assert.throws(()=>parseIntent(JSON.stringify({...count,status:'delivered'}),'How many delivered orders?'));
});
