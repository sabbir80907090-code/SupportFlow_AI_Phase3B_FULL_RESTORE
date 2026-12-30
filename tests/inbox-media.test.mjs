import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url);
const base=new URL('../',import.meta.url);
function load(name,aliases={}) {
 const file=new URL(name,base);
 if(!existsSync(file))return {};
 const js=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports={};new Function('exports','require',js)(exports,key=>aliases[key]??require(key));return exports;
}
const helpers=load('lib/inbox-media.ts');
const worker=load('lib/inbox-media-delivery.ts',{'@/lib/inbox-media':helpers});
const photo=new Uint8Array([255,216,255,224,0,16,74,70,73,70,0,1]);
const video=new Uint8Array([0,0,0,20,102,116,121,112,105,115,111,109,0,0,0,0,109,112,52,50]);
const b='11111111-1111-4111-8111-111111111111',c='22222222-2222-4222-8222-222222222222',u='33333333-3333-4333-8333-333333333333',r='44444444-4444-4444-8444-444444444444';
const file=(bytes,name,type)=>new File([bytes],name,{type});
test('only JPG/PNG up to 5 MiB and MP4 up to 20 MiB with matching file headers can be attached',async()=>{
 const inspected=await helpers.inspectInboxMedia(file(photo,'test.jpg','image/jpeg'));
 assert.deepEqual(inspected,{kind:'photo',mime:'image/jpeg',extension:'jpg'});
 assert.equal((await helpers.inspectInboxMedia(file(video,'clip.mp4','video/mp4'))).kind,'video');
 await assert.rejects(helpers.inspectInboxMedia(file(photo,'spoof.mp4','video/mp4')),/file/i);
 await assert.rejects(helpers.inspectInboxMedia(file(video,'movie.mov','video/quicktime')),/JPG|PNG|MP4/);
 await assert.rejects(helpers.inspectInboxMedia(file(new Uint8Array(5*1024*1024+1),'large.jpg','image/jpeg')),/5 MB/);
 await assert.rejects(helpers.inspectInboxMedia(file(new Uint8Array(20*1024*1024+1),'large.mp4','video/mp4')),/20 MB/);
});
test('media object paths are deterministic and tenant/conversation/user/request scoped',()=>{
 assert.equal(helpers.inboxMediaPath(b,c,u,r,'jpg'),[b,c,u,r+'.jpg'].join('/'));
 assert.throws(()=>helpers.inboxMediaPath('../bad',c,u,r,'jpg'),/Invalid/);
 assert.equal(helpers.cleanMediaName('a/b\\x\n.jpg'),'a_b_x_.jpg');
 assert.equal(helpers.isDuplicateMediaUpload({statusCode:'409'}),true);
 assert.equal(helpers.isDuplicateMediaUpload({statusCode:'403'}),false);
});
test('Telegram delivery emits one multipart request to the correct provider method',async()=>{
 const requests=[];
 const fetcher=async(url,options)=>{requests.push({url,options});return Response.json({ok:true,result:{message_id:9}});};
 const id=await worker.telegramSendMedia('demo:token','123',new Blob([photo],{type:'image/jpeg'}),'image/jpeg','Photo caption',fetcher);
 assert.equal(id,'9');assert.match(requests[0].url,/\/sendPhoto$/);assert.equal(requests[0].options.body.get('chat_id'),'123');assert.equal(requests[0].options.body.get('caption'),'Photo caption');assert.equal(requests[0].options.body.get('photo').type,'image/jpeg');
 await worker.telegramSendMedia('demo:token','123',new Blob([video],{type:'video/mp4'}),'video/mp4','',fetcher);
 assert.match(requests[1].url,/\/sendVideo$/);assert.ok(requests[1].options.body.get('video'));assert.equal(requests[1].options.body.has('caption'),false);
 assert.equal(requests.length,2);
});
test('ambiguous provider errors are not retried and invalid bytes are never sent',async()=>{
 let count=0;const failing=async()=>{count++;throw Error('socket reset');};
 await assert.rejects(worker.telegramSendMedia('demo:token','123',new Blob([photo],{type:'image/jpeg'}),'image/jpeg','',failing));
 assert.equal(count,1);
 await assert.rejects(worker.telegramSendMedia('demo:token','123',new Blob(['not jpg'],{type:'image/jpeg'}),'image/jpeg','',failing));
 assert.equal(count,1);
});
test('client explicitly labels Telegram-only media, sends through private bucket and queue RPC, and retains text fallback',()=>{
 const src=readFileSync(new URL('../components/unified-inbox.tsx',import.meta.url),'utf8');
 assert.match(src,/Attach photo or video/);
 assert.match(src,/Telegram only/);
 assert.match(src,/queue_support_media_reply/);
 assert.match(src,/upsert:false/);
 assert.match(src,/rpc\('queue_support_reply'/);
 assert.match(src,/Add a caption/);
 assert.match(src,/Uploading/);
});
test('legacy workers cannot claim attachment rows and media storage has no client read/write/delete grants',()=>{
 const file=new URL('../supabase/migrations/202612300003_inbox_media_replies.sql',import.meta.url);
 assert.ok(existsSync(file),'media migration required');
 const sql=readFileSync(file,'utf8');
 assert.match(sql,/claim_support_outbox\(p_business_id uuid\)[\s\S]*?media_path is null/);
 assert.match(sql,/claim_support_outbox_channel\(p_business_id uuid[\s\S]*?media_path is null/);
 assert.match(sql,/claim_support_media_outbox/);
 assert.match(sql,/for insert to authenticated/);
 assert.doesNotMatch(sql,/storage\.objects for (select|update|delete) to authenticated/i);
 assert.match(sql,/auth\.uid\(\)/);
 assert.match(sql,/assigned_to/);
 assert.match(sql,/p_request_id/);
});
function fixtureDb({conversation={channel:'telegram',sender_id:'123'},ack=true}={}){
 const calls=[];
 const db={
  from(table){const query={
   select(){return query},eq(col,val){calls.push(['eq',table,col,val]);return query},
   maybeSingle:async()=>({data:conversation,error:null}),
   update(data){calls.push(['receipt',data]);return query},
   then(resolve){return Promise.resolve({data:null,error:null}).then(resolve)}
  };return query},
  storage:{from(bucket){calls.push(['bucket',bucket]);return {
   async download(path){calls.push(['download',path]);return {data:new Blob([photo],{type:'image/jpeg'}),error:null}},
   async remove(paths){calls.push(['remove',paths]);return {data:paths,error:null}}
  }}},
  async rpc(name,args){calls.push([name,args]);return {data:ack,error:null}}
 };
 return {db,calls};
}
const mediaRow=()=>({id:'row',business_id:b,conversation_id:c,channel:'telegram',recipient:'123',claim_token:'claim',request_id:r,
 media_path:helpers.inboxMediaPath(b,c,u,r,'jpg'),media_mime:'image/jpeg',media_caption:'caption',media_size:photo.length,media_uploaded_by:u});
test('worker checks tenant recipient, sends one attachment, ACKs and then removes original',async()=>{
 const {db,calls}=fixtureDb();let sends=0;const request=async()=>{sends++;return Response.json({ok:true,result:{message_id:12}})};
 const result=await worker.deliverClaimedInboxMedia(db,b,'123:demo',mediaRow(),request);
 assert.deepEqual(result,{sent:true,acknowledged:true,cleanupPending:false});assert.equal(sends,1);
 assert.ok(calls.some(x=>x[0]==='eq'&&x[1]==='support_conversations'&&x[2]==='business_id'&&x[3]===b));
 const ack=calls.find(x=>x[0]==='ack_support_outbox');
 assert.equal(ack[1].p_sent,true);assert.equal(ack[1].p_provider_id,'12');assert.equal(ack[1].p_claim_token,'claim');
 assert.ok(calls.findIndex(x=>x[0]==='remove')>calls.findIndex(x=>x[0]==='ack_support_outbox'));
});
test('worker never fetches another tenant path or sends to mismatched recipient; review ACK only',async()=>{
 const {db,calls}=fixtureDb({conversation:{channel:'telegram',sender_id:'456'}});let sends=0;
 const result=await worker.deliverClaimedInboxMedia(db,b,'123:demo',mediaRow(),async()=>{sends++;return Response.json({ok:true,result:{message_id:12}})});
 assert.equal(result.sent,false);assert.equal(sends,0);assert.ok(!calls.some(x=>x[0]==='download'||x[0]==='remove'));
 assert.equal(calls.find(x=>x[0]==='ack_support_outbox')[1].p_sent,false);
 const second=fixtureDb();await worker.deliverClaimedInboxMedia(second.db,b,'123:demo',{...mediaRow(),media_path:'foreign/path'},async()=>{sends++;return Response.json({ok:true,result:{message_id:12}})});
 assert.ok(!second.calls.some(x=>x[0]==='download'));assert.equal(sends,0);
});
test('worker timeout goes to needs-review once; unsuccessful ACK retains file for cleanup',async()=>{
 const first=fixtureDb();let sends=0;const result=await worker.deliverClaimedInboxMedia(first.db,b,'123:demo',mediaRow(),async()=>{sends++;throw Error('timeout')});
 assert.equal(sends,1);assert.equal(result.sent,false);assert.equal(first.calls.find(x=>x[0]==='ack_support_outbox')[1].p_sent,false);assert.ok(!first.calls.some(x=>x[0]==='remove'));
 const second=fixtureDb({ack:false});
 const uncertain=await worker.deliverClaimedInboxMedia(second.db,b,'123:demo',mediaRow(),async()=>Response.json({ok:true,result:{message_id:12}}));
 assert.equal(uncertain.acknowledged,false);assert.ok(!second.calls.some(x=>x[0]==='remove'));
});
