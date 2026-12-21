import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
// Match the existing CI convention; installed TypeScript is available on CI.
// Local Node 24 can run the tests without npm dependencies using native stripping.
let helpers;
try{
 const ts=(await import('typescript')).default;
 const source=readFileSync(new URL('../lib/admin-copilot.ts',import.meta.url),'utf8');
 const module={exports:{}};
 new Function('exports','module','require',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(module.exports,module,createRequire(import.meta.url));
 helpers=module.exports;
}catch(error){
 if(error?.code!=='ERR_MODULE_NOT_FOUND')throw error;
 helpers=await import('../lib/admin-copilot.ts');
}
const {canUseCopilot,normalizeIdentifier,isRecipientIdentifier,parseIntent,phoneVariants,signApproval,readApproval,isOutOfStock}=helpers;
const businessId='11111111-1111-4111-8111-111111111111';
const userId='22222222-2222-4222-8222-222222222222';
const conversationId='33333333-3333-4333-8333-333333333333';
const secret='test-only-not-a-production-key';
const time=1000000;
const input={businessId,userId,conversationId,channel:'telegram',senderId:'123456',text:'Sorry, the product is out of stock.'};
test('owner and admin only',()=>{for(const r of ['owner','admin'])assert.equal(canUseCopilot(r),true);for(const r of ['agent','user',null,undefined,'superadmin'])assert.equal(canUseCopilot(r),false)});
test('Bangla digit recipient exact matching',()=>{assert.equal(normalizeIdentifier('০১৭১২৩৪৫৬৭৮'),'01712345678');assert.equal(parseIntent(JSON.stringify({action:'message',identifier:'01712345678',text:'দুঃখিত'}),'০১৭১২৩৪৫৬৭৮ নম্বরে বলো').identifier,'01712345678')});
test('reject hallucinated and partial recipient',()=>{for(const identifier of ['12345','777777','0171234567','1712345678'])assert.throws(()=>parseIntent(JSON.stringify({action:'message',identifier,text:'Sorry'}),'01712345678 নম্বরে বলো'))});
test('reject unsupported action or invalid message',()=>{for(const x of [{action:'delete'},{action:'message',identifier:'12345',text:''},{action:'message',identifier:'12345',text:'x'.repeat(2001)}])assert.throws(()=>parseIntent(JSON.stringify(x),'12345'))});
test('phone canonical variants',()=>{assert.ok(phoneVariants('+8801712345678').includes('01712345678'));assert.ok(phoneVariants('01712345678').includes('+8801712345678'))});
test('unknown or negative stock is not zero stock',()=>{for(const s of [null,undefined,'0',-1,1])assert.equal(isOutOfStock(s),false);assert.equal(isOutOfStock(0),true)});
test('signed approval binds recipient, message, user, business and same idempotency key',()=>{const token=signApproval(input,secret,time);const a=readApproval(token,secret,businessId,userId,time);assert.equal(a.text,input.text);assert.equal(a.senderId,input.senderId);assert.equal(a.requestId,readApproval(token,secret,businessId,userId,time+100).requestId);assert.throws(()=>readApproval(token,secret,'other',userId,time));assert.throws(()=>readApproval(token,secret,businessId,'other',time));assert.throws(()=>readApproval(token,secret+'changed',businessId,userId,time))});
test('reject tampered, expired and malformed approvals',()=>{const token=signApproval(input,secret,time);const [body,signature]=token.split('.');const decoded=JSON.parse(Buffer.from(body,'base64url'));decoded.text='Changed';const tampered=Buffer.from(JSON.stringify(decoded)).toString('base64url')+'.'+signature;assert.throws(()=>readApproval(tampered,secret,businessId,userId,time));for(const x of ['',null,'x.y.z',token+'.'])assert.throws(()=>readApproval(x,secret,businessId,userId,time));assert.throws(()=>readApproval(token,secret,businessId,userId,time+600000))});
test('route includes server role guard, workspace scoping, signed approval and existing authenticated queue RPC',()=>{const s=readFileSync(new URL('../app/api/copilot/route.ts',import.meta.url),'utf8');assert.match(s,/auth\.getUser\(token\)/);assert.match(s,/canUseCopilot\(member\?\.role\)/);assert.match(s,/readApproval\(t,ctx\.secret,ctx\.businessId,ctx\.userId\)/);assert.match(s,/userDb\.rpc\('queue_support_reply'/);assert.match(s,/p_request_id:approval\.requestId/);assert.match(s,/stock_quantity/);assert.doesNotMatch(s,/\.from\('support_outbox'\)\.insert/);assert.doesNotMatch(s,/telegramSend\(/)});
test('sidebar and component restrict visibility to workspace admin/owner',()=>{const s=readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');assert.match(s,/canDecide\?\[\['AI Copilot'/);assert.match(s,/tab==='AI Copilot'&&canDecide&&<AdminCopilot/);assert.match(s,/!canDecide&&tab==='AI Copilot'/)});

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
