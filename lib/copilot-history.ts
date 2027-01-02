import type {SupabaseClient} from '@supabase/supabase-js';
import {UUID,normalizeIdentifier} from './admin-copilot';
import {readReadContext,signReadContext} from './copilot-read-context';
import {resolveReadFollowUp} from './copilot-smart-read';
import {READ_TASKS,type BusinessInput} from './copilot-business-commands';

type Actor={businessId:string;userId:string;secret:string};
type Context=Actor&{userDb:SupabaseClient;database:SupabaseClient;role:unknown};
type Snapshot={reply:string;items:{label:string;value:string}[];anchor:BusinessInput|null};
export const HISTORY_PAGE=40;
const CONTEXT_WINDOW=12;
const redact=(value:unknown,max:number)=>typeof value==='string'?value
 .replace(/\b(?:sk-|AIza|ghp_|github_pat_|xox[baprs]-)[A-Za-z0-9_\-]{12,}/g,'[redacted]')
 .replace(/\b(?:bearer\s+|(?:api[ _-]?key|password|secret|token|পাসওয়ার্ড|পাসওয়ার্ড)\s*[:=]\s*)[^\s,;]+/giu,'[redacted]')
 .replace(/\b[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}(?:\.[A-Za-z0-9_-]{12,})?\b/g,'[redacted]')
 .replace(/(?:\+?880|0)1[3-9][0-9]{8}/g,'[phone redacted]')
 .replace(/[\u09e6-\u09ef]{11,13}/g,'[number redacted]')
 .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,'[email redacted]')
 .slice(0,max):'';
export function historyPrompt(input:any){
 if(input.action==='attachment-analysis')return 'Attachment analysis (original files not saved): '+redact(input.command,1530);
 if(input.action==='preview')return redact(input.command,1600);
 if(input.action==='message-preview')return 'Customer message preview (recipient and message omitted)';
 if(input.action==='business-task')return 'Business task: '+redact(input.input?.task,80);
 if(input.action==='approve')return 'Approved selected message(s)';
 if(input.action==='business-approve')return 'Approved business change';
 if(input.action==='scan')return 'Find confirmed stock-out orders';
 if(input.action==='stock-notices')return 'Prepare stock-out notifications';
 return 'Copilot request';
}
// Only server-generated read anchors; the current actor's RLS is still required
// when executing a follow-up. Never restore a write or recipient approval.
export function cleanHistoryAnchor(input:unknown,actor:Actor):BusinessInput|null{
 if(!input||typeof input!=='object')return null;
 const a=input as BusinessInput;
 const token=signReadContext(a,actor);
 if(token)return readReadContext(token,actor);
 if(a.task==='product-detail'||a.task==='order-status'){
  const identifier=typeof a.identifier==='string'?a.identifier.trim():'';
  if(!identifier||identifier.length>120||redact(identifier,120)!==identifier)return null;
  return {task:a.task,identifier,language:a.language==='bn'?'bn':'en'};
 }
 if(READ_TASKS.has(a.task)&&!['history','knowledge-detail','order-count','product-count','report'].includes(a.task))return {task:a.task,language:a.language==='bn'?'bn':'en'};
 return null;
}
export function snapshot(data:any,actor:Actor):Snapshot{
 let anchor:BusinessInput|null=null;
 if(data?.kind==='business-read'||data?.kind==='order-count'){
  if(data.readContext)try{anchor=readReadContext(data.readContext,actor);}catch{/* never save forged context */}
  if(!anchor&&data.historyAnchor)anchor=cleanHistoryAnchor(data.historyAnchor,actor);
 }
 const safeItems=anchor&&['order-count','report','product-count','overview','counts','customer-count','knowledge-count','conversation-count','message-count','product-detail','order-status','product-list'].includes(anchor.task);
 const items=safeItems&&Array.isArray(data.items)?data.items.slice(0,24).map((i:any)=>({label:redact(i?.label,120),value:redact(i?.value,350)})): [];
 const reply=Array.isArray(data?.results)?'Message approval: '+data.results.filter((r:any)=>['queued','claimed','sent'].includes(r?.status)).length+' accepted or already in outbox; verify delivery in Inbox.':redact(data?.reply,4000)||'Copilot response';
 return {reply,items,anchor};
}
export function contextTopics(anchors:unknown[]):string[]{
 return [...new Set(anchors.flatMap(a=>a&&typeof a==='object'&&READ_TASKS.has((a as BusinessInput).task)?[(a as BusinessInput).task]:[]))].slice(0,12);
}
export function historyFollowUp(raw:string,previous:BusinessInput|null):BusinessInput|null{
 const known=resolveReadFollowUp(raw,previous);
 if(known)return known;
 if(!previous)return null;
 const s=normalizeIdentifier(raw).toLowerCase().replace(/[?!.।]+$/g,'').trim();
 if(previous.task==='product-detail'&&/^(?:what (?:is|about) (?:its|the) (?:price|stock)|(?:its|the) (?:price|stock)|(?:ওটার|এটার|সেটার|এই পণ্যের|ওই পণ্যের) (?:দাম|স্টক)(?: (?:কত|কয়টা|কয়টা|আছে))?)$/.test(s))return {...previous,language:/[\u0980-\u09ff]/.test(raw)?'bn':'en'};
 if(previous.task==='order-status'&&/^(?:(?:what is )?(?:its|that order's) status|(?:ওই|সেই|এই) অর্ডারের স্ট্যাটাস(?: কী| কি| কত)?|(?:ওটার|এটার) স্ট্যাটাস(?: কী| কি)?)$/.test(s))return {...previous,language:/[\u0980-\u09ff]/.test(raw)?'bn':'en'};
 return null;
}
// Chat history is shared inside a business. Owners/admins may manage all its
// titles; moderators may rename only threads they created. No message or date changes.
export function canRenameThread(ctx:{userId:string;role:unknown},creator:string){
 return ctx.role==='owner'||ctx.role==='admin'||(ctx.role==='agent'&&ctx.userId===creator);
}
export function validHistoryTitle(value:unknown):string|null{
 if(typeof value!=='string'||/[\u0000-\u001f\u007f-\u009f]/.test(value))return null;
 const title=value.trim();
 return title&&title.length<=120&&redact(title,120)===title?title:null;
}
export async function renameThread(ctx:Context,threadId:string,previousTitle:string,titleInput:unknown){
 const title=validHistoryTitle(titleInput);
 if(!title||!UUID.test(threadId)||typeof previousTitle!=='string'||previousTitle.length>240||!['owner','admin','agent'].includes(String(ctx.role)))return null;
 // The service write is always scoped by the verified business and exact thread;
 // moderators additionally need creator ownership. Conditional old-title match
 // avoids silently overwriting another staff member's concurrent rename.
 let q=ctx.database.from('copilot_threads').update({title}).eq('business_id',ctx.businessId).eq('id',threadId).eq('title',previousTitle);
 if(ctx.role==='agent')q=q.eq('created_by',ctx.userId);
 const {data,error}=await q.select('id,title').maybeSingle();
 if(error)throw Error('Chat title could not be saved.');
 return data;
}
export async function listThreads(ctx:Context,offset=0){
 const {data,error}=await ctx.userDb.from('copilot_threads').select('id,title,created_at,updated_at,created_by').eq('business_id',ctx.businessId).order('updated_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+HISTORY_PAGE);
 if(error||!data)throw Error('Chat history unavailable.');
 return {threads:data.slice(0,HISTORY_PAGE).map(t=>({...t,canRename:canRenameThread(ctx,t.created_by)})),more:data.length>HISTORY_PAGE};
}
export async function openThread(ctx:Context,threadId:string,before?:number){
 if(!UUID.test(threadId))return null;
 const {data:thread,error}=await ctx.userDb.from('copilot_threads').select('id,title').eq('business_id',ctx.businessId).eq('id',threadId).maybeSingle();
 if(error)throw Error('Chat history unavailable.');
 if(!thread)return null;
 let q=ctx.userDb.from('copilot_turns').select('id,actor_id,prompt,reply,items,anchor,created_at').eq('business_id',ctx.businessId).eq('thread_id',threadId);
 if(before!==undefined)q=q.lt('id',before);
 const result=await q.order('id',{ascending:false}).limit(HISTORY_PAGE+1);
 if(result.error||!result.data)throw Error('Chat history unavailable.');
 const rows=result.data.slice(0,HISTORY_PAGE);
 // Read the indexed latest verified anchors independently of the visible page.
 // Hundreds of unrelated messages cannot evict the last meaningful read.
 const anchors=await ctx.userDb.from('copilot_turns').select('anchor').eq('business_id',ctx.businessId).eq('thread_id',threadId).not('anchor','is',null).order('id',{ascending:false}).limit(CONTEXT_WINDOW);
 if(anchors.error||!anchors.data)throw Error('Chat context unavailable.');
 const context=anchors.data.map(r=>cleanHistoryAnchor(r.anchor,ctx)).filter((a):a is BusinessInput=>Boolean(a));
 return {thread,turns:rows.map(({anchor,...row})=>({...row,own:row.actor_id===ctx.userId})).reverse(),more:result.data.length>HISTORY_PAGE,previous:context[0]??null,topics:contextTopics(context)};
}
export async function appendTurn(ctx:Context,threadId:string|null,input:any,data:any){
 const p=snapshot(data,ctx);
 const {data:id,error}=await ctx.database.rpc('copilot_append_turn',{p_business_id:ctx.businessId,p_actor:ctx.userId,p_thread_id:threadId,p_prompt:historyPrompt(input),p_reply:p.reply,p_items:p.items,p_anchor:p.anchor});
 if(error||typeof id!=='string'||!UUID.test(id))throw Error('Chat history was not saved.');
 return id;
}
