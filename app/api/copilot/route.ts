import {NextRequest,NextResponse} from 'next/server';
import {createClient} from '@supabase/supabase-js';
import {db} from '@/lib/support-telegram-connect';
import {workspaceDisplayName} from '@/lib/business-profile';
import {canUseCopilot} from '@/lib/copilot-access';
import {UUID,signApproval,readApproval,validText,recognizeOrderCount,formatOrderCount,normalizeIdentifier,isRecipientIdentifier,phoneVariants,isOutOfStock,sameWorkspaceName,namedWorkspaceSuffix,type Approval,type StockEvidence} from '@/lib/admin-copilot';
import {previewBusiness,approveBusiness} from '@/lib/admin-copilot-business';
import {recognizeBusinessCommand,READ_TASKS,type BusinessInput} from '@/lib/copilot-business-commands';
import {interpretCommand} from '@/lib/admin-copilot-provider';
import {ATTACHMENT_REQUEST_LIMIT,validateAttachments,type Attachment} from '@/lib/copilot-attachments';
import {analyzeAttachments} from '@/lib/copilot-attachment-provider';
import {recognizeSmartRead,recognizeFollowUp,resolveReadFollowUp,simpleConversation,isProductAddQuestion} from '@/lib/copilot-smart-read';
import {signProductDraft,readProductDraft,continueProductDraft} from '@/lib/copilot-product-draft';
import {signReadContext,readReadContext} from '@/lib/copilot-read-context';
import {appendTurn,openThread,listThreads,historyFollowUp,cleanHistoryAnchor,renameThread,validHistoryTitle} from '@/lib/copilot-history';
import {canChooseCopilotModel,signModelSelection,readModelSelection,rankCopilotChoices,type ModelSelection} from '@/lib/copilot-model-selection';
import {discoverAiModels,type AiProvider} from '@/lib/support-ai-model-discovery';
import {decryptChannelCredential} from '@/lib/support-channel-credentials';
export const runtime='nodejs';
export const maxDuration=60;
const headers={'Cache-Control':'no-store'};
const fail=(error:string,status=400)=>NextResponse.json({error},{status,headers});
type Conversation={id:string;channel:string;sender_id:string;display_name:string;assigned_to:string|null};
type Order={id:string;order_number:string;customer_id:string|null;source_channel:string|null;external_sender_id:string|null;status:string};
const orderFields='id,order_number,customer_id,source_channel,external_sender_id,status';
const convFields='id,channel,sender_id,display_name,assigned_to';
const supported=['telegram','messenger','website'];
async function authorize(req:NextRequest){
 const token=req.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
 const businessId=req.headers.get('x-business-id')??'';
 if(!token||!UUID.test(businessId))return null;
 const database=db();
 const {data:{user},error}=await database.auth.getUser(token);
 if(error||!user)return null;
 const {data:member,error:me}=await database.from('business_members').select('role').eq('business_id',businessId).eq('user_id',user.id).maybeSingle();
 if(me||!canUseCopilot(member?.role))return null;
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,publishable=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,secret=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!publishable||!secret)throw Error('Service unavailable');
 const userDb=createClient(url,publishable,{global:{headers:{Authorization:'Bearer '+token}},auth:{persistSession:false,autoRefreshToken:false}});
 return {database,userDb,businessId,userId:user.id,secret,role:member.role};
}
type Context=NonNullable<Awaited<ReturnType<typeof authorize>>>;
function unwrap<T>(result:{data:T|null;error:unknown}):T{
 if(result.error||result.data===null)throw Error('Workspace data unavailable');
 return result.data;
}
async function linkedChat(ctx:Context,order:Order){
 if(!order.source_channel||!order.external_sender_id)return null;
 const result=await ctx.database.from('support_conversations').select(convFields).eq('business_id',ctx.businessId).eq('channel',order.source_channel).eq('sender_id',order.external_sender_id).maybeSingle();
 if(result.error)throw Error('Conversation lookup failed');
 return result.data as Conversation|null;
}
function preview(ctx:Context,chat:Conversation,text:string,stock?:StockEvidence,label?:string){
 const blocked=!supported.includes(chat.channel)?'Unsupported channel':chat.assigned_to&&chat.assigned_to!==ctx.userId?'Assigned to another teammate':null;
 const now=Date.now();
 const token=blocked||!validText(text,chat.channel==='messenger'?2000:4096)?null:signApproval({businessId:ctx.businessId,userId:ctx.userId,conversationId:chat.id,channel:chat.channel,senderId:chat.sender_id,text,stock},ctx.secret,now);
 return {id:chat.id,name:chat.display_name||'Unnamed customer',channel:chat.channel,recipient:chat.sender_id,label,text,blocked,token,expiresAt:token?now+10*60*1000:null};
}
async function targeted(ctx:Context,identifier:string,text:string){
 const {database,businessId}=ctx;
 const found=new Map<string,Conversation>();
 const base=()=>database.from('support_conversations').select(convFields).eq('business_id',businessId);
 const orderBase=()=>database.from('orders').select(orderFields).eq('business_id',businessId);
 const ids=phoneVariants(identifier),orders=new Map<string,Order>();
 const direct=UUID.test(identifier)?await base().eq('id',identifier).limit(21):await base().in('sender_id',ids).limit(21);
 if(!identifier.startsWith('#'))for(const c of unwrap(direct))found.set(c.id,c);
 const orderSearch=UUID.test(identifier)?await orderBase().eq('id',identifier).limit(21):await orderBase().eq('order_number',identifier.replace(/^#/, '')).limit(21);
 for(const o of unwrap(orderSearch))orders.set(o.id,o);
 if(!identifier.startsWith('#')){
  const customerRows=unwrap(await database.from('customers').select('id').eq('business_id',businessId).in('phone',ids).limit(21));
  if(customerRows.length>20)throw Error('Too many matches. Use an exact order number.');
  if(customerRows.length)for(const o of unwrap(await orderBase().in('customer_id',customerRows.map(c=>c.id)).limit(21)))orders.set(o.id,o);
  for(const o of unwrap(await orderBase().in('delivery_phone',ids).limit(21)))orders.set(o.id,o);
 }
 if(orders.size>20||found.size>20)throw Error('Too many matches. Use an exact order number.');
 for(const order of orders.values()){const c=await linkedChat(ctx,order);if(c)found.set(c.id,c);}
 if(found.size>20)throw Error('Too many matches. Use an exact order number.');
 return [...found.values()].map(c=>preview(ctx,c,text));
}
async function stockouts(ctx:Context,text:string,includeMessage:boolean,language:unknown='bn'){
 const {database,businessId}=ctx;
 const orders=unwrap(await database.from('orders').select(orderFields).eq('business_id',businessId).eq('status','confirmed').order('created_at',{ascending:false}).limit(201)) as Order[];
 const scanned=orders.slice(0,200);
 let checked=0,unverifiedLinks=0,unknownStock=0;
 const drafts=scanned.length?unwrap(await database.from('support_order_drafts').select('order_id,conversation_id,details').eq('business_id',businessId).in('order_id',scanned.map(o=>o.id))):[];
 const productIds=[...new Set(drafts.map(d=>d.details?.product_id).filter((id):id is string=>typeof id==='string'&&UUID.test(id)))];
 const products=productIds.length?unwrap(await database.from('business_products').select('id,name,stock_quantity').eq('business_id',businessId).in('id',productIds)):[];
 const pmap=new Map(products.map(p=>[p.id,p]));
 const rows:ReturnType<typeof preview>[]=[];
 const seen=new Set<string>();
 for(const order of scanned){
  checked++;
  const linked=drafts.filter(d=>d.order_id===order.id);
  if(linked.length!==1){unverifiedLinks++;continue;}
  const product=pmap.get(linked[0].details?.product_id);
  if(!product){unverifiedLinks++;continue;}
  if(typeof product.stock_quantity!=='number'||!Number.isInteger(product.stock_quantity)||product.stock_quantity<0){unknownStock++;continue;}
  if(!isOutOfStock(product.stock_quantity)||seen.has(linked[0].conversation_id))continue;
  const chat=await linkedChat(ctx,order);
  if(!chat||chat.id!==linked[0].conversation_id){unverifiedLinks++;continue;}
  seen.add(chat.id);
  const message=includeMessage?(text||(language==='en'?'Sorry, your ordered product '+product.name+' is currently out of stock. We apologize for the inconvenience.':'দুঃখিত, আপনার অর্ডার করা '+product.name+' বর্তমানে স্টক শেষ হয়ে গেছে। অসুবিধার জন্য আন্তরিকভাবে দুঃখিত।')):'';
  rows.push(preview(ctx,chat,message,{orderId:order.id,productId:product.id},'#'+order.order_number+' · '+product.name+' · Stock 0'));
  if(rows.length>=20)break;
 }
 const summary={checked,unverifiedLinks,unknownStock,matchedConversations:rows.length,olderOrders:orders.length>200,limitReached:checked<scanned.length};
 return {targets:rows,summary,notice:'Checked '+checked+' recent confirmed orders; '+rows.length+' verified stock-out conversation(s). '+unverifiedLinks+' order links not verified; '+unknownStock+' stock quantities unknown. Maximum 200 orders and 20 conversations. Review older or fulfilled orders manually. '+(summary.olderOrders||summary.limitReached?'More matches may exist.':'')};
}
async function execute(ctx:Context,approval:Approval){
 const {database,userDb,businessId,userId}=ctx;
 // Retry the same approval safely, with the existing outbox idempotency key.
 const existing=await database.from('support_outbox').select('id,status,conversation_id,text').eq('business_id',businessId).eq('request_id',approval.requestId).maybeSingle();
 if(existing.error)throw Error('Could not verify previous delivery request');
 if(existing.data){
  if(existing.data.conversation_id!==approval.conversationId||existing.data.text!==approval.text)throw Error('Approval conflict');
  return {id:approval.conversationId,outboxId:existing.data.id,status:existing.data.status};
 }
 const chat=unwrap(await database.from('support_conversations').select(convFields).eq('business_id',businessId).eq('id',approval.conversationId).single()) as Conversation;
 if(chat.channel!==approval.channel||chat.sender_id!==approval.senderId||!supported.includes(chat.channel)||chat.assigned_to&&chat.assigned_to!==userId)throw Error('Recipient or assignment changed; create a new preview.');
 if(approval.stock){
  const [o,p,d]=await Promise.all([
   database.from('orders').select(orderFields).eq('business_id',businessId).eq('id',approval.stock.orderId).single(),
   database.from('business_products').select('stock_quantity').eq('business_id',businessId).eq('id',approval.stock.productId).single(),
   database.from('support_order_drafts').select('details').eq('business_id',businessId).eq('order_id',approval.stock.orderId).eq('conversation_id',chat.id).single()
  ]);
  const order=unwrap(o);
  if(order.status!=='confirmed'||order.source_channel!==chat.channel||order.external_sender_id!==chat.sender_id||!isOutOfStock(unwrap(p).stock_quantity)||unwrap(d).details?.product_id!==approval.stock.productId)throw Error('Stock or order changed; create a new preview.');
 }
 const member=await database.from('business_members').select('role').eq('business_id',businessId).eq('user_id',userId).maybeSingle();
 if(member.error||!canUseCopilot(member.data?.role))throw Error('Copilot access changed.');
 const {data,error}=await userDb.rpc('queue_support_reply',{p_conversation_id:chat.id,p_text:approval.text,p_request_id:approval.requestId});
 if(error||typeof data!=='string')throw Error('Queueing unconfirmed. Check Inbox before retrying.');
 return {id:chat.id,outboxId:data,status:'queued'};
}
// The browser receives only a signed read continuation, never raw data or an
// approval. A fresh verified read always runs under the current actor's RLS.
function withReadContext<T extends {kind:string}>(ctx:Context,result:T,input:BusinessInput){
 const token=result.kind==='business-read'?signReadContext(input,ctx):null;
 const historyAnchor=result.kind==='business-read'?cleanHistoryAnchor(input,ctx):null;
 return {...result,...(token?{readContext:token}:{}),...(historyAnchor?{historyAnchor}:{})};
}
const localReply=(reply:string)=>NextResponse.json({reply,targets:[],kind:'clarify'},{headers});
function productDraftReply(ctx:Context,input:BusinessInput,reply?:string){
 if(!['owner','admin'].includes(String(ctx.role)))return localReply(input.language==='bn'?'পণ্য যোগ করতে Owner বা Admin হতে হবে।':'Only an owner or admin may add products.');
 return NextResponse.json({reply:reply??(input.language==='bn'?'পণ্যের বাকি তথ্য দিন। নাম ও দাম প্রয়োজন, স্টক ঐচ্ছিক।':'Provide the remaining product details. Name and price are required; stock is optional.'),targets:[],kind:'business-draft',productDraft:input,productDraftContext:signProductDraft(input,ctx)},{headers});
}

// Verify a named scope against the authenticated selected workspace. No
// model/user-supplied tenant ID is used to select records.
async function runWorkspaceRead(ctx:Context,workspaceHint:string|null,input:BusinessInput){
 if(!READ_TASKS.has(input.task))return fail('Unsupported read tool.');
 const {data:workspace,error}=await ctx.userDb.from('businesses').select('name,business_profiles(display_name)').eq('id',ctx.businessId).maybeSingle();
 if(error||!workspace||typeof workspace.name!=='string')return fail('Selected workspace could not be verified.',409);
 const name=workspaceDisplayName(workspace);
 if(workspaceHint!==null&&!sameWorkspaceName(workspaceHint,name)){
  const reply=input.language==='bn'?'বর্তমানে নির্বাচিত Workspace: '+name+'। অন্য Workspace-এর তথ্য দেখাতে হলে আগে সেটি নির্বাচন করুন বা বর্তমান Workspace-এর নাম নিশ্চিত করুন।':'Selected workspace: '+name+'. Switch to the requested workspace or confirm the selected name.';
  return NextResponse.json({reply,targets:[],kind:'clarify'},{headers});
 }
 try{
  const result=await previewBusiness(ctx,input);
  if(result.kind!=='business-read')return fail('Unsafe tool result.',503);
  return NextResponse.json(withReadContext(ctx,{...result,reply:'Workspace: '+name+' · '+result.reply},input),{headers});
 }catch(e){return fail(e instanceof Error?e.message:'Verified read unavailable.',409)}
}
async function dispatch(ctx:Context,input:any,previous:BusinessInput|null=null,topics:string[]=[]){
  if(input?.action==='business-task'||input?.action==='business-approve'){
   try{return NextResponse.json(input.action==='business-task'?withReadContext(ctx,await previewBusiness(ctx,input.input),input.input):await approveBusiness(ctx,input.token),{headers});}
   catch(e){return fail(e instanceof Error?e.message:'Business action failed.',409)}
  }
  // Guided message drafting does not require an AI provider and preserves the exact admin text.
  if(input?.action==='message-preview'){
   const identifier=typeof input.identifier==='string'?normalizeIdentifier(input.identifier):'';
   if(!isRecipientIdentifier(identifier)||!validText(input.text))return fail('Enter a valid phone, order number or conversation ID and message.');
   const targets=await targeted(ctx,identifier,input.text);
   return NextResponse.json({reply:targets.length?'Review the matching conversation and exact message before approving.':'No verified linked conversation found for that identifier.',targets,single:true,kind:'message'},{headers});
  }
  if(input?.action==='attachment-analysis'){
   if(!validText(input.command,1600))return fail('Enter a question about your attachments.');
   let attachments:Attachment[];
   try{attachments=validateAttachments(input.attachments);}catch(e){return fail(e instanceof Error?e.message:'Invalid attachment.');}
   let selection:ModelSelection|undefined;
   if(input.modelSelection!==undefined&&input.modelSelection!==null){
    if(!canChooseCopilotModel(ctx.role))return fail('Only the business owner or admin may choose a model.',403);
    try{selection=readModelSelection(input.modelSelection,ctx);}catch(e){return fail(e instanceof Error?e.message:'Invalid model choice',409);}
   }
   try{
    const result=await analyzeAttachments(ctx.database,ctx.businessId,input.command,attachments,selection);
    const bn=/[\u0980-\u09ff]/.test(input.command);
    const limitation=result.videoMode==='frames'?(bn?'ভিডিওর নির্বাচিত দৃশ্য বিশ্লেষণ করা হয়েছে; শব্দ অন্তর্ভুক্ত নয়।\n\n':'Analyzed selected still frames only; no video audio.\n\n'):'';
    const ending=result.truncated?(bn?'\n\nউত্তরটি মডেলের সীমায় সংক্ষিপ্ত হয়েছে।':'\n\nThe model response reached its output limit.'):'';
    return NextResponse.json({...result,reply:limitation+result.reply+ending,targets:[],kind:'attachment-analysis'},{headers});
   }catch(e){return fail(e instanceof Error?e.message:'Attachment analysis unavailable.',503);}
  }
  if(input?.action==='preview'){
   if(!validText(input.command,1600))return fail('Enter a clear command.');
   const greeting=simpleConversation(input.command);
   if(greeting){
    if(isProductAddQuestion(input.command)&&['owner','admin'].includes(String(ctx.role))){
     return productDraftReply(ctx,{task:'product-add',language:/[\u0980-\u09ff]/.test(input.command)?'bn':'en'},greeting);
    }
    return localReply(greeting);
   }
   // Continuations are narrow read-only syntax. Bad/stale tokens cannot
   // select arbitrary tools, IDs, a different workspace, or any write.
   // Reopened threads use server-stored verified anchors. Browser tokens
   // remain a short-lived fallback only when no durable thread is selected.
   if(!input.threadId&&input.readContext&&!previous)try{previous=readReadContext(input.readContext,ctx);}catch{/* Expired, forged, or different actor. */}
   const historyFollow=historyFollowUp(input.command,previous);
   if(recognizeFollowUp(input.command)||historyFollow){
    const bn=/[\u0980-\u09ff]/.test(input.command);
    const followUp=historyFollow??resolveReadFollowUp(input.command,previous);
    if(!followUp)return localReply(bn?'আগের যাচাইকৃত প্রশ্নটি পাওয়া যায়নি বা এই ফলো-আপ সেখানে প্রযোজ্য নয়। পুরো প্রশ্নটি লিখুন, যেমন "গতকাল কয়টা অর্ডার ছিল?"।':'I do not have a matching verified previous question. Please ask the full question, such as "How many orders yesterday?".');
    return runWorkspaceRead(ctx,null,followUp);
   }
   const smartNamed=namedWorkspaceSuffix(input.command);
   if(smartNamed){
    const smart=recognizeSmartRead(smartNamed.command);
    if(smart)return runWorkspaceRead(ctx,smartNamed.name,smart);
   }
   const smartRead=recognizeSmartRead(input.command);
   if(smartRead)return runWorkspaceRead(ctx,null,smartRead);
   // Count only actual rows visible to the authenticated user (RLS + explicit workspace filter).
   // No AI key, customer data, or order mutation is involved for this read-only action.
   const question=recognizeOrderCount(input.command);
   if(question){
    let query=ctx.userDb.from('orders').select('id',{count:'exact',head:true}).eq('business_id',ctx.businessId);
    if(question.status!=='all')query=query.eq('status',question.status);
    const {count,error}=await query;
    if(error||typeof count!=='number'||!Number.isSafeInteger(count)||count<0)return fail('Order count unavailable. Try again or open Orders.',503);
    return NextResponse.json({reply:formatOrderCount(question,count),targets:[],kind:'order-count',orderCount:{count,status:question.status},readContext:signReadContext({task:'order-count',status:question.status,language:question.language},ctx)},{headers});
   }
   const business=recognizeBusinessCommand(input.command);
   if(business){try{return NextResponse.json(withReadContext(ctx,await previewBusiness(ctx,business),business),{headers});}catch(e){return fail(e instanceof Error?e.message:'Business task failed.',409)}}
   // Common named-workspace reads can be verified without paying for/model
   // interpreting a simple count. Named write requests never use this shortcut.
   const named=namedWorkspaceSuffix(input.command);
   if(named){
    const namedOrder=recognizeOrderCount(named.command);
    if(namedOrder)return runWorkspaceRead(ctx,named.name,{task:'order-count',status:namedOrder.status,language:namedOrder.language});
    const namedRead=recognizeBusinessCommand(named.command);
    if(namedRead&&READ_TASKS.has(namedRead.task))return runWorkspaceRead(ctx,named.name,{...namedRead,language:/[\u0980-\u09ff]/.test(input.command)?'bn':'en'});
   }
   if(input.productDraftContext&&['owner','admin'].includes(String(ctx.role))){
    let draft:BusinessInput|null=null;
    try{draft=continueProductDraft(readProductDraft(input.productDraftContext,ctx),input.command);}catch{/* expired or invalid context: do not use it */}
    if(draft){
     if(!draft.value||!draft.amount)return productDraftReply(ctx,draft);
     try{return NextResponse.json(await previewBusiness(ctx,draft),{headers});}
     catch(e){return localReply(e instanceof Error?e.message:'Could not prepare the product.');}
    }
   }
   let selection:ModelSelection|undefined;
   if(input.modelSelection!==undefined&&input.modelSelection!==null){
    if(!canChooseCopilotModel(ctx.role))return fail('Only the business owner or admin may choose a model.',403);
    try{selection=readModelSelection(input.modelSelection,ctx);}catch(e){return fail(e instanceof Error?e.message:'Invalid model choice',409);}
   }
   let intent;try{intent=await interpretCommand(ctx.database,ctx.businessId,input.command,input.stockContext===true,topics,selection)}catch(e){return fail(e instanceof Error?e.message:'AI unavailable',503)}
   if(intent.action==='business-write'){
    // Explicit workspace scope must match the selected, authenticated workspace.
    const {data:workspace,error}=await ctx.userDb.from('businesses').select('name,business_profiles(display_name)').eq('id',ctx.businessId).maybeSingle();
    if(error||!workspace||typeof workspace.name!=='string')return fail('Selected workspace could not be verified.',409);
    const name=workspaceDisplayName(workspace);
    if(intent.workspace!==null&&!sameWorkspaceName(intent.workspace,name))return localReply(intent.input.language==='bn'?'অন্য Workspace-এ পরিবর্তন করতে আগে সেটি নির্বাচন করুন।':'Switch to the requested workspace before preparing a change.');
    if(intent.input.task==='product-add'&&(!intent.input.value||!intent.input.amount)){
     if(!['owner','admin'].includes(String(ctx.role)))return localReply(intent.input.language==='bn'?'পণ্য যোগ করতে Owner বা Admin হতে হবে।':'Only an owner or admin may add products.');
     return productDraftReply(ctx,intent.input);
    }
    try{
     const result=await previewBusiness(ctx,intent.input);
     if(result.kind!=='business-preview')return fail('Unsafe tool result.',503);
     return NextResponse.json({...result,reply:'Workspace: '+name+' · '+result.reply},{headers});
    }catch(e){return localReply(e instanceof Error?e.message:'Could not prepare the change.');}
   }
   if(intent.action==='business-read')return runWorkspaceRead(ctx,intent.workspace,{task:intent.tool,identifier:intent.identifier,status:intent.status,filter:intent.filter,from:intent.from,to:intent.to,language:intent.language});
   if(intent.action==='clarify')return NextResponse.json({reply:intent.text,targets:[],kind:'clarify'},{headers});
   if(intent.action==='message'){
    const targets=await targeted(ctx,intent.identifier,intent.text);
    return NextResponse.json({reply:targets.length?'Review the matching conversation and exact message before approving.':'No verified linked conversation found for that identifier.',targets,single:true,kind:'message'},{headers});
   }
   const result=await stockouts(ctx,intent.text,Boolean(intent.text));
   return NextResponse.json({reply:result.notice,targets:result.targets,single:false,stockContext:true,kind:intent.text?'stock-draft':'stock-scan',summary:result.summary},{headers});
  }
  if(input?.action==='scan'||input?.action==='stock-notices'){
   const result=await stockouts(ctx,'',input.action==='stock-notices',input.language);
   return NextResponse.json({reply:result.notice,targets:result.targets,single:false,stockContext:true,kind:input.action==='stock-notices'?'stock-draft':'stock-scan',summary:result.summary},{headers});
  }
  if(input?.action==='approve'){
   if(!Array.isArray(input.tokens)||input.tokens.length<1||input.tokens.length>20)return fail('Select 1–20 approved messages.');
   let approvals:Approval[];try{approvals=input.tokens.map((t:unknown)=>readApproval(t,ctx.secret,ctx.businessId,ctx.userId))}catch{return fail('Preview expired or invalid. Create a new preview.',409)}
   if(new Set(approvals.map(a=>a.conversationId)).size!==approvals.length)return fail('Duplicate recipients.');
   const results=[];
   for(const approval of approvals){try{results.push(await execute(ctx,approval))}catch(e){results.push({id:approval.conversationId,status:'needs_check',error:e instanceof Error?e.message:'Queueing unconfirmed'})}}
   return NextResponse.json({results},{headers});
  }
  return fail('Unsupported action.');
}
export async function POST(req:NextRequest){
 try{
  const ctx=await authorize(req);if(!ctx)return fail('Owner, Admin or Moderator access required.',403);
  const raw=await req.text();if(Buffer.byteLength(raw,'utf8')>ATTACHMENT_REQUEST_LIMIT)return fail('Request too large.',413);
  let input;try{input=JSON.parse(raw)}catch{return fail('Invalid request.')}
  if(!input||typeof input!=='object'||Array.isArray(input))return fail('Invalid request.');
  if(input.action!=='attachment-analysis'&&raw.length>250000)return fail('Request too large.',413);
  // Model discovery is explicit, restricted to the business owner/admin and
  // never returns plaintext credentials, key hints or models not listed by that key.
  if(input.action==='models-list'){
   if(!canChooseCopilotModel(ctx.role))return NextResponse.json({canSelect:false,keys:[]},{headers});
   const {data,error}=await ctx.database.from('support_ai_api_keys').select('id,label,provider,provider_name,model').eq('business_id',ctx.businessId).eq('enabled',true).order('priority',{ascending:true}).limit(10);
   if(error||!data)return fail('Unable to load enabled AI keys.',503);
   return NextResponse.json({canSelect:true,keys:data.filter(k=>['gemini','openai','anthropic','custom'].includes(k.provider)).map(k=>({id:k.id,label:k.label,provider:k.provider,providerName:k.provider_name??undefined,configuredModel:k.model}))},{headers});
  }
  if(input.action==='models-discover'){
   if(!canChooseCopilotModel(ctx.role))return fail('Only the business owner or admin may choose a model.',403);
   if(typeof input.keyId!=='string'||!UUID.test(input.keyId))return fail('Invalid API key selection.');
   const {data:key,error}=await ctx.database.from('support_ai_api_keys').select('id,provider,provider_name,model,key_ciphertext,base_url').eq('id',input.keyId).eq('business_id',ctx.businessId).eq('enabled',true).maybeSingle();
   if(error)return fail('Unable to load API key.',503);
   if(!key||!['gemini','openai','anthropic','custom'].includes(key.provider))return fail('Enabled API key not found.',404);
   try{
    const apiKey=decryptChannelCredential(key.key_ciphertext,key.id);
    const result=await discoverAiModels(key.provider as AiProvider,apiKey,1000,key.base_url??undefined);
    const models=rankCopilotChoices(key.provider as AiProvider,result.models);
    const ordered=key.provider==='custom'&&models.includes(key.model)?[key.model,...models.filter(m=>m!==key.model)]:models;
    const choices=ordered.map((model,index)=>{
     const selection={keyId:key.id,provider:key.provider as AiProvider,model};
     return {...selection,providerName:key.provider_name??undefined,recommended:index===0,token:signModelSelection(selection,ctx)};
    });
    return NextResponse.json({choices,discoveredAt:result.discoveredAt},{headers});
   }catch{return fail('Unable to find compatible models for this API key. Check provider access and retry.',503);}
  }
  if(input.action==='history-list'){
   const offset=input.offset??0;
   if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)return fail('Invalid history page.');
   try{return NextResponse.json(await listThreads(ctx,offset),{headers});}catch{return fail('Chat history unavailable.',503);}
  }
  if(input.action==='history-rename'){
   if(typeof input.threadId!=='string'||!UUID.test(input.threadId)||typeof input.previousTitle!=='string'||input.previousTitle.length>240||!validHistoryTitle(input.title))return fail('Enter a title of 1–120 characters without private contact details or secrets.');
   try{
    const thread=await renameThread(ctx,input.threadId,input.previousTitle,input.title);
    if(!thread)return fail('Chat unavailable, permission changed, or its title was already updated. Refresh the page and try again.',409);
    return NextResponse.json({thread},{headers});
   }catch{return fail('Chat title could not be saved. Try again.',503);}
  }
  if(input.action==='history-open'){
   const before=input.before;
   if(typeof input.threadId!=='string'||!UUID.test(input.threadId)||before!==undefined&&(!Number.isSafeInteger(before)||before<1))return fail('Invalid history request.');
   try{
    const history=await openThread(ctx,input.threadId,before);
    if(!history)return fail('Chat not available',404);
    return NextResponse.json({thread:history.thread,turns:history.turns,more:history.more,hasContext:Boolean(history.previous)},{headers});
   }catch{return fail('Chat history unavailable.',503);}
  }
  const persistent=input.history===true;
  const threadId=persistent?input.threadId??null:null;
  let previous:BusinessInput|null=null,topics:string[]=[];
  if(threadId!==null){
   if(typeof threadId!=='string'||!UUID.test(threadId))return fail('Invalid chat ID.');
   try{
    const history=await openThread(ctx,threadId);
    if(!history)return fail('Chat not available',404);
    previous=history.previous;topics=history.topics;
   }catch{return fail('Chat history unavailable. Try again before continuing this chat.',503);}
  }
  const response=await dispatch(ctx,input,previous,topics);
  if(!response.ok)return response;
  const data=await response.json();
  if(persistent){
   try{data.threadId=await appendTurn(ctx,threadId,input,data);data.historySaved=true;}
   catch{data.historySaved=false;}
  }
  delete data.historyAnchor;
  return NextResponse.json(data,{headers});
 }catch{return fail('Copilot could not complete the request. Verify Inbox before retrying.',503)}
}
