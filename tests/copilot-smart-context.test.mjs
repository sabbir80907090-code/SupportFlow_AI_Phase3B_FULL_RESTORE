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
const {recognizeSmartRead,recognizeRelativePeriod,resolveReadFollowUp,recognizeFollowUp,simpleConversation}=load('copilot-smart-read');
const {signReadContext,readReadContext}=load('copilot-read-context');
const {dateRange}=load('copilot-business-commands');
const {parseIntent}=load('admin-copilot');
const now=Date.parse('2026-12-30T18:05:00Z');
const actor={businessId:'11111111-1111-4111-8111-111111111111',userId:'22222222-2222-4222-8222-222222222222',secret:'test-only-key'};
test('relative periods use actual Bangladesh civil dates across UTC midnight and month/year boundaries',()=>{
 assert.deepEqual(recognizeRelativePeriod('আজ',now),{from:'2026-12-31',to:'2026-12-31',dateTimezone:'Asia/Dhaka'});
 assert.equal(recognizeRelativePeriod('yesterday',now).from,'2026-12-30');
 assert.equal(recognizeRelativePeriod('গত ৭ দিনের',now).from,'2026-12-25');
 assert.equal(recognizeRelativePeriod('last 30 days',now).from,'2026-12-02');
 assert.equal(recognizeRelativePeriod('this month',now).from,'2026-12-01');
 assert.equal(recognizeRelativePeriod('last month',now).from,'2026-11-01');
 assert.equal(recognizeRelativePeriod('last month',now).to,'2026-11-30');
 assert.equal(recognizeRelativePeriod('এই সপ্তাহ',now).from,'2026-12-28');
 assert.equal(recognizeRelativePeriod('last week',now).to,'2026-12-27');
 const january=Date.parse('2027-01-01T00:00:00Z');
 assert.equal(recognizeRelativePeriod('গত মাস',january).from,'2026-12-01');
 assert.equal(recognizeRelativePeriod('গতকাল',january).to,'2026-12-31');
 assert.equal(dateRange('2026-12-31','2026-12-31','Asia/Dhaka').start,'2026-12-30T18:00:00.000Z');
 assert.equal(dateRange('2026-12-31','2026-12-31','Asia/Dhaka').end,'2026-12-31T18:00:00.000Z');
 assert.match(dateRange('2026-12-31','2026-12-31','Asia/Dhaka').label,/Asia\/Dhaka/);
 assert.match(dateRange('2026-12-31','2026-12-31').label,/UTC/);
 assert.throws(()=>dateRange('2026-12-31','2026-12-31','other'));
});
test('local natural language read parser supports order counts, reports and verified overview',()=>{
 const examples=[
  ['আজ কয়টা অর্ডার আছে?', 'order-count','all'],
  ['আজকের কনফার্ম অর্ডার কয়টা?', 'order-count','confirmed'],
  ['how many pending orders yesterday?', 'order-count','pending'],
  ['গত ৭ দিনের অর্ডার রিপোর্ট', 'report',undefined],
  ['last 30 days sales report', 'report',undefined],
 ];
 for(const [command,task,status] of examples){
  const r=recognizeSmartRead(command,now);assert.equal(r?.task,task,command);assert.equal(r.status,status,command);assert.equal(r.dateTimezone,'Asia/Dhaka');
 }
 assert.equal(recognizeSmartRead('ব্যবসার অবস্থা কেমন?',now)?.task,'overview');
 assert.equal(recognizeSmartRead('business overview',now)?.task,'overview');
 for(const cmd of ['আজ জুতার অর্ডার কত','how many delivered orders today','today cancel order #123','how many orders today for another workspace','today orders and delete all','আজ কয়টা product আছে','today and yesterday how many orders','next week order count','today sales report for shoes'])assert.equal(recognizeSmartRead(cmd,now),null,cmd);
});
test('read-only follow-ups preserve the verified range, change only explicit filter, never create actions',()=>{
 const prior={task:'order-count',status:'all',language:'bn',from:'2026-12-31',to:'2026-12-31',dateTimezone:'Asia/Dhaka'};
 assert.deepEqual(resolveReadFollowUp('এর মধ্যে কনফার্ম কয়টা?',prior,now),{...prior,status:'confirmed'});
 assert.equal(resolveReadFollowUp('গতকাল?',prior,now).from,'2026-12-30');
 assert.equal(resolveReadFollowUp('all time?',prior,now).from,undefined);
 assert.equal(resolveReadFollowUp('আর সেলস রিপোর্ট?',prior,now).task,'report');
 assert.equal(resolveReadFollowUp('স্টক শেষ কয়টা?',{task:'product-count',filter:'all',language:'bn'},now).filter,'out-of-stock');
 for(const s of ['এগুলো বাতিল করো','cancel all','ওদের message দাও','আগেরটা মুছে দাও','গতকাল? delete everything','গতকাল other এ'])assert.equal(resolveReadFollowUp(s,prior,now),null,s);
 assert.equal(resolveReadFollowUp('গতকাল?',{task:'product-count',filter:'all'},now),null);
 assert.ok(recognizeFollowUp('গতকাল?'));assert.ok(!recognizeFollowUp('আজ কত অর্ডার'));
});
test('read context token is signed, role-scope limited, expiring, and contains no message/body/identifier',()=>{
 const input={task:'order-count',status:'pending',language:'en',from:'2026-12-31',to:'2026-12-31',dateTimezone:'Asia/Dhaka',identifier:'secret-phone',details:'private customer message'};
 const token=signReadContext(input,actor,now);
 assert.ok(token);
 assert.deepEqual(readReadContext(token,actor,now+1000),{task:'order-count',status:'pending',language:'en',from:'2026-12-31',to:'2026-12-31',dateTimezone:'Asia/Dhaka'});
 const decoded=Buffer.from(token.split('.')[0],'base64url').toString();
 assert.doesNotMatch(decoded,/secret-phone|private customer message|secret-key/);
 assert.throws(()=>readReadContext(token,{...actor,businessId:'other'},now));
 assert.throws(()=>readReadContext(token,{...actor,userId:'other'},now));
 assert.throws(()=>readReadContext(token+'x',actor,now));
 assert.throws(()=>readReadContext(token,actor,now+20*60_000+1));
 assert.equal(signReadContext({task:'order-cancel',identifier:'123'},actor,now),null);
 assert.equal(signReadContext({task:'product-detail',identifier:'private'},actor,now),null);
});
test('greeting and capability help do not require a provider or grant approval',()=>{
 assert.match(simpleConversation('হ্যালো'),/অর্ডার/);assert.match(simpleConversation('what can you do?'),/order/i);
 assert.match(simpleConversation('ধন্যবাদ'),/স্বাগতম/);
 assert.equal(simpleConversation('হ্যালো, সব অর্ডার বাতিল করো'),null);
});
test('AI response cannot silently drop relative date filters unsupported by local parser',()=>{
 const intent={action:'business-read',tool:'order-count',status:'all',workspace:null};
 for(const cmd of ['how many delivered orders last 7 days','গত ৩০ দিনের জুতার অর্ডার কত','how many orders last week'])assert.throws(()=>parseIntent(JSON.stringify(intent),cmd),/explicit start and end/);
});

test('Copilot UI uses only server-issued read context, clears it on reset, and suggests safe examples',()=>{
 const ui=readFileSync(new URL('../components/admin-copilot.tsx',import.meta.url),'utf8');
 assert.match(ui,/readContext\?:string/);
 assert.match(ui,/setReadContext\(typeof data\.readContext==='string'\?data\.readContext:null\)/);
 assert.match(ui,/action:'preview',command,stockContext,readContext/);
 assert.match(ui,/function reset\(\)[\s\S]*?setReadContext\(null\)/);
 assert.match(ui,/আজকের কনফার্ম অর্ডার কয়টা\?/);
 assert.match(ui,/ব্যবসার অবস্থা কেমন\?/);
});

test('local stock questions distinguish zero, active and known stock without model assumptions',()=>{
 for(const [cmd,filter] of [
  ['How many active products?','active'],['How many products are in stock?','in-stock'],['How many out-of-stock products?','out-of-stock'],
  ['স্টক শেষ পণ্য কয়টা?','out-of-stock'],['কয়টা প্রোডাক্ট স্টকে আছে?','in-stock'],['সক্রিয় পণ্য কয়টা আছে?','active']
 ]){
  assert.equal(recognizeSmartRead(cmd,now)?.filter,filter,cmd);
 }
 for(const cmd of ['how many red products are in stock','how many products were in stock yesterday','স্টক শেষ পণ্য কয়টা সব ডিলিট করো','how many products in stock for another store'])assert.equal(recognizeSmartRead(cmd,now),null,cmd);
 assert.equal(recognizeSmartRead('বিক্রি কত?',now)?.task,'report');
});

test('explicit date reports stay on the original date-preserving path and are never broadened',()=>{
 assert.equal(recognizeSmartRead('sales report 2026-12-01 to 2026-12-02',now),null);
 assert.equal(recognizeSmartRead('today sales report 2026-12-01 to 2026-12-02',now),null);
});

test('today order arrivals in conversational Bangla preserve the exact day and handle the reported speech typo',()=>{
 for(const cmd of ['আজকে কয়টি অর্ডার এসেছে','আজকে কয়টি ওয়ার্ড এসেছে','আজ কতগুলো অর্ডার এসেছে?','গতকাল কতটা অর্ডার এসেছিল','how many orders came in today?']){
  const found=recognizeSmartRead(cmd,now);
  assert.equal(found?.task,'order-count',cmd);
  assert.equal(found?.status,'all',cmd);
  assert.equal(found?.from,cmd.startsWith('গতকাল')?'2026-12-30':'2026-12-31',cmd);
  assert.equal(found?.to,found?.from,cmd);
 }
 for(const cmd of ['আজকে কয়টি ওয়ার্ড এসেছে অন্য দোকানে','আজকে কয়টি ওয়ার্ড এসেছে সব মুছে দাও','আজকে কয়টি জুতার অর্ডার এসেছে','today how many orders came in from another shop'])assert.equal(recognizeSmartRead(cmd,now),null,cmd);
});
