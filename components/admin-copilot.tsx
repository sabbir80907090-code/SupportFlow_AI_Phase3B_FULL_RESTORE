'use client';

import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {AlertCircle,ArrowRight,Check,CheckCircle2,Clock3,Globe,LoaderCircle,MessageSquare,PackageSearch,ListOrdered,Plus,Send,ShieldCheck,X,ArrowUp,Menu,Search,Sparkles,SlidersHorizontal,Copy,ChevronDown,SquarePen,Pencil,FileText,Camera,Image as ImageIcon,Paperclip} from 'lucide-react';
import {CopilotBusinessTools,BusinessItems,type BusinessApproval,type BusinessItem} from './copilot-business-tools';
import type {BusinessInput} from '@/lib/copilot-business-commands';
import {getSupabase} from '@/lib/supabase';
import {groupThreads,shouldSendOnEnter,initialCopilotThread,parseCopilotSession,shouldStartNewCopilotChat,latestExchangeScrollTop,copilotDisplayName} from '@/lib/copilot-chat-ui';
import {CopilotModelPicker,type CopilotChoice} from './copilot-model-picker';
import {useVoiceTyping,VoiceTypingControl,VoiceTypingStatus} from './voice-typing';
import {ATTACHMENT_MAX_COUNT,ATTACHMENT_REQUEST_LIMIT,type Attachment} from '@/lib/copilot-attachments';
import {prepareCopilotAttachment} from '@/lib/copilot-attachment-client';
import {INBOX_MEDIA_ACCEPT} from '@/lib/inbox-media';

type Target={id:string;name:string;recipient:string;channel:string;label?:string;text:string;blocked:string|null;token:string|null;expiresAt?:number|null};
type Result={id:string;status:string;error?:string;outboxId?:string};
type ScanSummary={checked:number;unverifiedLinks:number;unknownStock:number;matchedConversations:number;olderOrders:boolean;limitReached:boolean};
type Preview={reply:string;targets:Target[];readContext?:string;single?:boolean;stockContext?:boolean;kind?:'message'|'clarify'|'stock-scan'|'stock-draft'|'order-count'|'business-read'|'business-preview'|'business-draft'|'attachment-analysis';productDraft?:BusinessInput;productDraftContext?:string;businessApproval?:BusinessApproval;items?:BusinessItem[];summary?:ScanSummary;orderCount?:{count:number;status:string}};
type Turn={role:'admin';text:string;own?:boolean;historical?:boolean}|{role:'assistant';preview:Preview}|{role:'assistant';results:Result[]};
type Thread={id:string;title:string;updated_at:string;canRename?:boolean};
type HistoryRow={id:number;own:boolean;prompt:string;reply:string;items:{label:string;value:string}[]};
const historyTurns=(rows:HistoryRow[]):Turn[]=>rows.flatMap(row=>[{role:'admin',text:row.prompt,own:row.own,historical:true},{role:'assistant',preview:{reply:row.reply,targets:[],items:row.items}}] as Turn[]);
type Request={action:'attachment-analysis';command:string;attachments:Attachment[]}|{action:'preview';command:string;stockContext:boolean;readContext?:string|null;productDraftContext?:string}|{action:'scan'|'stock-notices';language:'bn'|'en'}|{action:'message-preview';identifier:string;text:string}|{action:'business-task';input:BusinessInput};
const secondary='inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-panel px-3 py-2.5 text-sm font-semibold text-ink hover:border-brand hover:bg-canvas disabled:opacity-50';
const primary='inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-bold text-white dark:text-slate-950 hover:opacity-90 disabled:opacity-50';
const field='w-full min-w-0 rounded-xl border border-line bg-canvas px-3 py-3 text-base text-ink outline-none focus:border-brand';
const panel='rounded-2xl border border-line bg-panel';
const accepted=(r:Result)=>['queued','claimed','sent'].includes(r.status);
const available=(t:Target,now:number)=>Boolean(t.token)&&(!t.expiresAt||t.expiresAt>now);

export function AdminCopilot({businessId,businessName,actorId,canManageProducts,onOpenInbox,onOpenOrders}:{businessId:string;businessName:string;actorId:string;canManageProducts:boolean;onOpenInbox:()=>void;onOpenOrders:()=>void}){
 const assistantName=copilotDisplayName(businessName,null);
 const [language,setLanguage]=useState<'bn'|'en'>('en');
 const [modelChoice,setModelChoice]=useState<CopilotChoice|null>(null);
 const [noticeLanguage,setNoticeLanguage]=useState<'bn'|'en'>('bn');
 const tr=(en:string,bn:string)=>language==='bn'?bn:en;
 const number=(n:number)=>n.toLocaleString(language==='bn'?'bn-BD':'en-US');
 const [turns,setTurns]=useState<Turn[]>([]),[command,setCommand]=useState(''),[preview,setPreview]=useState<Preview|null>(null);
 const [selected,setSelected]=useState<string[]>([]),[busy,setBusy]=useState<'preview'|'approve'|null>(null),[error,setError]=useState('');
 const [results,setResults]=useState<Result[]>([]),[stockContext,setStockContext]=useState(false),[guided,setGuided]=useState(false);
 const [identifier,setIdentifier]=useState(''),[message,setMessage]=useState(''),[confirming,setConfirming]=useState(false),[now,setNow]=useState(0);
 const [attachments,setAttachments]=useState<Attachment[]>([]),[filePreparing,setFilePreparing]=useState(false),[attachmentError,setAttachmentError]=useState('');
 const fileInput=useRef<HTMLInputElement>(null),cameraInput=useRef<HTMLInputElement>(null),photoInput=useRef<HTMLInputElement>(null);
 const [attachmentMenuOpen,setAttachmentMenuOpen]=useState(false);
 const attachmentMenu=useRef<HTMLDivElement>(null);
 const [lastRequest,setLastRequest]=useState<{request:Request;label:string}|null>(null);
 const [approvalUncertain,setApprovalUncertain]=useState(false);
 const [readContext,setReadContext]=useState<string|null>(null);
 const [threadId,setThreadId]=useState<string|null>(null),[threads,setThreads]=useState<Thread[]>([]),[historyOpen,setHistoryOpen]=useState(false);
 const [historyBusy,setHistoryBusy]=useState(true),[historyError,setHistoryError]=useState(''),[moreThreads,setMoreThreads]=useState(false);
 const [renameId,setRenameId]=useState<string|null>(null),[renameTitle,setRenameTitle]=useState(''),[renameError,setRenameError]=useState(''),[renameBusy,setRenameBusy]=useState(false);
 const [moreTurns,setMoreTurns]=useState(false),[oldest,setOldest]=useState<number|null>(null),[restoredContext,setRestoredContext]=useState(false);
 const [historyQuery,setHistoryQuery]=useState(''),[toolsOpen,setToolsOpen]=useState(false),[modelOpen,setModelOpen]=useState(false),[copyStatus,setCopyStatus]=useState(''),[copiedIndex,setCopiedIndex]=useState<number|null>(null);
 const voice=useVoiceTyping({value:command,onChange:setCommand,maxLength:1600,disabled:Boolean(busy)||filePreparing||historyBusy||renameBusy||confirming});
 const toolsPanel=useRef<HTMLDivElement>(null),toolsTrigger=useRef<HTMLButtonElement>(null);
 const historyPane=useRef<HTMLElement>(null),historyTrigger=useRef<HTMLButtonElement>(null),copilotRoot=useRef<HTMLElement>(null);
 const lastActivity=useRef(Date.now()),lastWrite=useRef(0);
 const sessionKey='bartacare:copilot-view:v1:'+businessId+':'+actorId;
 function rememberSession(id:string|null,at:number){
  lastWrite.current=at;
  try{sessionStorage.setItem(sessionKey,JSON.stringify({threadId:id,lastActivityAt:at}));}catch{/* Private browsing/storage failure should not block chat. */}
 }
 function markActivity(){
  const at=Date.now();lastActivity.current=at;
  // Throttle session writes; never store prompts, replies, or credentials.
  if(!historyBusy&&at-lastWrite.current>=1000)rememberSession(threadId,at);
 }
 const scrollArea=useRef<HTMLDivElement>(null),prependScroll=useRef<{height:number;top:number}|null>(null);
 const skipScroll=useRef(false);
 const lock=useRef(false),dialog=useRef<HTMLDialogElement>(null),composer=useRef<HTMLTextAreaElement>(null),guidedInput=useRef<HTMLInputElement>(null),latest=useRef<HTMLDivElement>(null);
 const targets=preview?.targets??[];
 const eligible=targets.filter(t=>available(t,now)&&!results.some(r=>r.id===t.id));
 const chosen=eligible.filter(t=>selected.includes(t.id));
 const expired=targets.some(t=>Boolean(t.token)&&!available(t,now)&&!results.some(r=>r.id===t.id));
 const expires=eligible.reduce((min,t)=>Math.min(min,t.expiresAt??Infinity),Infinity);
 const pending=targets.some(t=>Boolean(t.token)&&!results.some(r=>r.id===t.id));
 useEffect(()=>{
  if(!pending)return;
  const timer=window.setInterval(()=>setNow(Date.now()),1000);
  return ()=>window.clearInterval(timer);
 },[pending]);
 useLayoutEffect(()=>{
  const area=scrollArea.current;
  if(skipScroll.current){
   skipScroll.current=false;
   if(area&&prependScroll.current)area.scrollTop=prependScroll.current.top+area.scrollHeight-prependScroll.current.height;
   prependScroll.current=null;return;
  }
  if(turns.length||busy){
   const last=turns[turns.length-1];
   const preferQuestion=!busy&&last?.role==='assistant'&&'preview' in last&&!last.preview.businessApproval&&!last.preview.targets.length;
   const questions=area?.querySelectorAll<HTMLElement>('[data-chat-role="admin"]');
   const question=questions?.[questions.length-1];
   if(area&&area.scrollHeight>area.clientHeight){
    const questionTop=question?question.getBoundingClientRect().top-area.getBoundingClientRect().top+area.scrollTop-12:null;
    area.scrollTop=latestExchangeScrollTop({scrollHeight:area.scrollHeight,clientHeight:area.clientHeight,questionTop,preferQuestion});
   }else if(preferQuestion&&question&&latest.current&&latest.current.getBoundingClientRect().bottom-question.getBoundingClientRect().top>window.innerHeight*.7){
    question.scrollIntoView({block:'start'});
   }else latest.current?.scrollIntoView({block:'nearest'});
  }
 },[turns,busy]);
 useLayoutEffect(()=>{
  const el=composer.current;if(!el)return;
  el.style.height='auto';el.style.height=Math.min(144,Math.max(44,el.scrollHeight))+'px';
 },[command,language,historyOpen]);
 useEffect(()=>{
  if(guided)guidedInput.current?.focus();
 },[guided]);
 useEffect(()=>{
  if(!attachmentMenuOpen)return;
  const items=()=>Array.from(attachmentMenu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')??[]);
  items()[0]?.focus({preventScroll:true});
  const onKey=(event:KeyboardEvent)=>{
   if(event.key==='Escape'){event.preventDefault();setAttachmentMenuOpen(false);toolsTrigger.current?.focus();return;}
   if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
   const buttons=items();if(!buttons.length)return;
   const index=buttons.indexOf(document.activeElement as HTMLButtonElement);
   event.preventDefault();
   const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:event.key==='ArrowDown'?(index+1)%buttons.length:(index<=0?buttons.length-1:index-1);
   buttons[next]?.focus({preventScroll:true});
  };
  const dismiss=(event:PointerEvent)=>{if(event.target instanceof Node&&!attachmentMenu.current?.contains(event.target)&&!toolsTrigger.current?.contains(event.target))setAttachmentMenuOpen(false);};
  document.addEventListener('keydown',onKey);document.addEventListener('pointerdown',dismiss);
  return()=>{document.removeEventListener('keydown',onKey);document.removeEventListener('pointerdown',dismiss);};
 },[attachmentMenuOpen]);
 useEffect(()=>{
  if(!toolsOpen&&!guided)return;
  const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();setToolsOpen(false);setGuided(false);toolsTrigger.current?.focus();}};
  const dismiss=(event:PointerEvent)=>{
   if(event.target instanceof Node&&!toolsPanel.current?.contains(event.target)&&!toolsTrigger.current?.contains(event.target)){setToolsOpen(false);setGuided(false);}
  };
  document.addEventListener('keydown',onKey);
  document.addEventListener('pointerdown',dismiss);
  if(!guided)toolsPanel.current?.querySelector<HTMLElement>('button')?.focus({preventScroll:true});
  return()=>{document.removeEventListener('keydown',onKey);document.removeEventListener('pointerdown',dismiss);};
 },[toolsOpen,guided]);
 useEffect(()=>{
  const d=dialog.current;
  if(!d)return;
  if(confirming&&!d.open)d.showModal();
  else if(!confirming&&d.open)d.close();
 },[confirming]);
 useEffect(()=>{
  if(!historyOpen)return;
  historyPane.current?.querySelector<HTMLElement>('button')?.focus({preventScroll:true});
 },[historyOpen]);
 useEffect(()=>{
  if(!historyOpen||attachmentMenuOpen||toolsOpen||guided||modelOpen||confirming||renameId)return;
  const dismiss=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();setHistoryOpen(false);historyTrigger.current?.focus();}};
  document.addEventListener('keydown',dismiss);
  return()=>document.removeEventListener('keydown',dismiss);
 },[historyOpen,attachmentMenuOpen,toolsOpen,guided,modelOpen,confirming,renameId]);
 async function askRaw(payload:object){
  const sb=getSupabase();if(!sb)throw Error('Workspace unavailable.');
  const {data:{session}}=await sb.auth.getSession();if(!session)throw Error('Sign in again.');
  const res=await fetch('/api/copilot',{method:'POST',headers:{'content-type':'application/json',Authorization:'Bearer '+session.access_token,'x-business-id':businessId},body:JSON.stringify(payload)});
  const data=await res.json().catch(()=>null);
  if(!res.ok||!data)throw Error(data?.error??'Request failed. Check Inbox before retrying.');
  return data;
 }
 async function refreshThreads(offset=0){
  const data=await askRaw({action:'history-list',offset});
  setThreads(prev=>offset?[...prev,...data.threads.filter((t:Thread)=>!prev.some(p=>p.id===t.id))]:data.threads);
  setMoreThreads(Boolean(data.more));return data.threads as Thread[];
 }
 function cancelRename(){setRenameId(null);setRenameTitle('');setRenameError('');}
 async function saveRename(thread:Thread){
  if(lock.current||!thread.canRename||!renameTitle.trim())return;
  lock.current=true;setRenameBusy(true);setRenameError('');
  try{
   const data=await askRaw({action:'history-rename',threadId:thread.id,previousTitle:thread.title,title:renameTitle.trim()});
   if(data.thread?.id!==thread.id||typeof data.thread.title!=='string')throw Error('Chat title could not be verified.');
   setThreads(prev=>prev.map(t=>t.id===thread.id?{...t,title:data.thread.title}:t));
   cancelRename();
  }catch(e){setRenameError(e instanceof Error?e.message:'Chat title could not be saved.');}
  finally{lock.current=false;setRenameBusy(false);}
 }
 function showHistory(data:{thread:Thread;turns:HistoryRow[];more:boolean;hasContext:boolean},older=false){
  const rows=data.turns;
  if(older){setCopiedIndex(null);setCopyStatus('');skipScroll.current=true;const area=scrollArea.current;if(area)prependScroll.current={height:area.scrollHeight,top:area.scrollTop};}
  setTurns(prev=>older?[...historyTurns(rows),...prev]:historyTurns(rows));
  setMoreTurns(data.more);setOldest(rows.length?rows[0].id:null);
  if(!older){setThreadId(data.thread.id);setRestoredContext(data.hasContext);}
 }
 useEffect(()=>{
  let alive=true;lock.current=true;
  (async()=>{try{
   const data=await askRaw({action:'history-list',offset:0});
   if(!alive)return;setThreads(data.threads);setMoreThreads(Boolean(data.more));
   let saved=null;try{saved=parseCopilotSession(sessionStorage.getItem(sessionKey));}catch{/* storage unavailable */}
   const initialId=initialCopilotThread(data.threads,saved);
   if(initialId){
    const thread=await askRaw({action:'history-open',threadId:initialId});
    if(alive)showHistory(thread);
   }
  }catch{if(alive)setHistoryError('History unavailable. New replies may not be saved.');}
  finally{if(alive){lock.current=false;setHistoryBusy(false);}}})();
  return()=>{alive=false;lock.current=false;};
 // The Copilot component is keyed by workspace and signed-in user.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[businessId,actorId]);
 // Record completion as activity, including the initial history load and a reply finishing.
 useEffect(()=>{if(!historyBusy&&!busy){const at=Date.now();lastActivity.current=at;rememberSession(threadId,at);}},[threadId,historyBusy,busy,sessionKey]);
 async function ask(payload:object){
  const data=await askRaw({...payload,history:true,threadId,...(['preview','attachment-analysis'].includes((payload as {action?:string}).action??'')&&modelChoice?{modelSelection:modelChoice.token}:{})});
  if(data.historySaved===false)setHistoryError('This exchange was not saved. Keep this screen open if needed.');
  else if(data.historySaved===true){
   setThreadId(data.threadId);setHistoryError('');setRestoredContext(Boolean(data.readContext)||restoredContext);
   try{await refreshThreads();}catch{setHistoryError('Reply saved, but the history list could not refresh.');}
  }
  return data;
 }
 async function openHistory(id:string,older=false){
  if(lock.current||(!older&&!mayDiscard()))return;
  lock.current=true;setHistoryBusy(true);
  try{
   const data=await askRaw({action:'history-open',threadId:id,...(older&&oldest?{before:oldest}:{})});
   if(!older){clearConversation();if(window.matchMedia('(max-width:1023px)').matches)setHistoryOpen(false);}
   showHistory(data,older);setHistoryError('');
  }catch(e){setHistoryError(e instanceof Error?e.message:'History unavailable.');}
  finally{lock.current=false;setHistoryBusy(false);}
 }
 async function loadMoreThreads(){
  if(lock.current)return;lock.current=true;setHistoryBusy(true);
  try{await refreshThreads(threads.length);setHistoryError('');}catch{setHistoryError('History unavailable.');}
  finally{lock.current=false;setHistoryBusy(false);}
 }
 async function approveBusiness(){
  const approval=preview?.businessApproval;
  if(!approval||lock.current||!window.confirm(tr('Apply this exact change to your workspace?', 'এই নির্দিষ্ট পরিবর্তনটি Workspace-এ কার্যকর করবেন?')))return;
  setBusy('approve');lock.current=true;setError('');setReadContext(null);
  try{
   const data=await ask({action:'business-approve',token:approval.token}) as Preview;
   setPreview(data);setTurns(prev=>[...prev,{role:'assistant',preview:data}]);setLastRequest(null);
  }catch(e){setLastRequest(null);setError((e instanceof Error?e.message:'Request failed.')+' Check the source screen before creating another preview.');}
  finally{setBusy(null);lock.current=false;}
 }
 function mayDiscard(){
  if(preview?.businessApproval&&!window.confirm(tr('Discard this business change preview? Check the source screen if you already tried to apply it.','পরিবর্তনের প্রিভিউ বাতিল করবেন? আগে কার্যকর করার চেষ্টা করে থাকলে মূল পেজটি দেখুন।')))return false;
  if(approvalUncertain)return window.confirm(tr('Check Inbox before creating a new draft: the last request may already have been queued. Continue?','নতুন খসড়া করার আগে Inbox দেখুন। আগের মেসেজটি পাঠানোর তালিকায় থাকতে পারে। তবু এগোবেন?'));
  if(eligible.length)return window.confirm(tr('Discard the unsent message preview?','আগের না-পাঠানো মেসেজের খসড়া বাতিল করবেন?'));
  return true;
 }
 async function addAttachments(files:FileList|null){
  if(!files?.length||lock.current)return;
  const chosen=Array.from(files);
  if(attachments.length+chosen.length>ATTACHMENT_MAX_COUNT){setAttachmentError(tr('Choose up to 3 files.','সর্বোচ্চ ৩টি ফাইল বেছে নিন।'));return;}
  lock.current=true;setFilePreparing(true);setAttachmentError('');
  try{
   const newFiles:Attachment[]=[];
   for(const file of chosen)newFiles.push(await prepareCopilotAttachment(file));
   const combined=[...attachments,...newFiles];
   if(combined.filter(a=>a.kind==='video').length>1)throw Error('Choose one video at a time.');
   // Keep short native video only when the whole request fits. If necessary
   // retain its timestamped frames and tell the user before the request.
   let fitted=combined;
   if(new TextEncoder().encode(JSON.stringify(fitted)).length>ATTACHMENT_REQUEST_LIMIT-10_000){
    fitted=combined.map(a=>a.kind==='video'?{...a,data:undefined}:a);
   }
   if(new TextEncoder().encode(JSON.stringify(fitted)).length>ATTACHMENT_REQUEST_LIMIT-10_000)throw Error('Combined files are too large. Remove or reduce a file.');
   setAttachments(fitted);
  }catch(e){setAttachmentError(e instanceof Error?e.message:'File could not be attached.');}
  finally{lock.current=false;setFilePreparing(false);}
 }
 function submitComposer(){
  if(disabled||voice.isActive()||(!command.trim()&&!attachments.length))return;
  if(attachments.length){
   const prompt=command.trim()||tr('Describe and summarize these attachments.','এই ফাইলগুলোর তথ্য বিশ্লেষণ করে সংক্ষেপে বলো।');
   const label=(command.trim()?command.trim()+'\n':'')+attachments.map(a=>'📎 '+a.name).join('\n');
   void run({action:'attachment-analysis',command:prompt,attachments},label);
  }else void run({action:'preview',command,stockContext,readContext,productDraftContext:preview?.productDraftContext},command);
 }
 async function run(request:Request,label:string){
  if(lock.current||!mayDiscard())return;
  voice.cancel();lock.current=true;setBusy('preview');setError('');setPreview(null);setReadContext(null);setSelected([]);setResults([]);setApprovalUncertain(false);setGuided(false);
  setAttachmentMenuOpen(false);setModelOpen(false);setToolsOpen(false);setCopyStatus('');setCopiedIndex(null);setLastRequest(request.action==='attachment-analysis'?null:{request,label});setTurns(prev=>[...prev,{role:'admin',text:label}]);if(request.action==='preview')setCommand('');
  try{
   const data=await ask(request) as Preview;
   if(request.action==='attachment-analysis'){setAttachments([]);setAttachmentError('');setCommand('');}
   setTurns(prev=>[...prev,{role:'assistant',preview:data}]);setPreview(data);setNow(Date.now());setStockContext(data.stockContext===true);setReadContext(typeof data.readContext==='string'?data.readContext:null);
  }catch(e){
   setError(e instanceof Error?e.message:'Request failed.');
  }finally{lock.current=false;setBusy(null);}
 }
 function quick(action:'scan'|'stock-notices'){
  const label=action==='scan'?tr('Find confirmed stock-out orders','স্টক শেষ হওয়া অর্ডার খুঁজুন'):tr('Prepare stock-out messages','স্টক শেষের মেসেজ তৈরি করুন');
  void run({action,language:noticeLanguage},label);
 }
 function clearConversation(focusComposer=true){
  voice.cancel();
  cancelRename();setRestoredContext(false);setMoreTurns(false);setOldest(null);setCopyStatus('');setCopiedIndex(null);setAttachmentMenuOpen(false);setModelOpen(false);setToolsOpen(false);
  setAttachments([]);setAttachmentError('');setTurns([]);setPreview(null);setReadContext(null);setSelected([]);setResults([]);setError('');setCommand('');setStockContext(false);setGuided(false);setIdentifier('');setMessage('');setLastRequest(null);setApprovalUncertain(false);if(focusComposer)composer.current?.focus();
 }
 function reset(){
  if(lock.current||!mayDiscard())return;
  clearConversation();setReadContext(null);setThreadId(null);setHistoryOpen(false);setHistoryQuery('');const at=Date.now();lastActivity.current=at;rememberSession(null,at);
 }
 // A timer never discards local work or an unconfirmed action. The next
 // explicit prompt opens a new server thread; existing history stays untouched.
 const protectedWork=Boolean(voice.active||attachments.length||filePreparing||command.trim()||identifier.trim()||message.trim()||guided||attachmentMenuOpen||toolsOpen||modelOpen||historyOpen||renameBusy||confirming||busy||historyBusy||pending||preview?.businessApproval||preview?.productDraft||approvalUncertain||error||historyError);
 useEffect(()=>{
  function checkIdle(){
   if(!shouldStartNewCopilotChat({now:Date.now(),lastActivityAt:lastActivity.current,hasChat:Boolean(threadId||turns.length),protectedWork:protectedWork||lock.current||Boolean(copilotRoot.current?.querySelector('dialog[open]'))}))return;
   clearConversation(false);setThreadId(null);setHistoryQuery('');
   const at=Date.now();lastActivity.current=at;rememberSession(null,at);
  }
  const timer=window.setInterval(checkIdle,1000);
  document.addEventListener('visibilitychange',checkIdle);
  window.addEventListener('pageshow',checkIdle);
  window.addEventListener('focus',checkIdle);
  return()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',checkIdle);window.removeEventListener('pageshow',checkIdle);window.removeEventListener('focus',checkIdle)};
 // clearConversation and rememberSession use only stable setters and the scoped session key.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[protectedWork,threadId,turns.length,sessionKey]);
 function toggle(id:string){setSelected(prev=>prev.includes(id)?prev.filter(x=>x!==id):preview?.single?[id]:[...prev,id]);}
 async function approve(){
  if(lock.current||!confirming||!chosen.length||chosen.length!==selected.length)return;
  // Send only the signed, currently selected previews; the server rechecks every approval.
  const tokens=chosen.filter(t=>available(t,Date.now())).map(t=>t.token!);
  if(tokens.length!==chosen.length){setConfirming(false);setNow(Date.now());return;}
  setConfirming(false);lock.current=true;setBusy('approve');setError('');setReadContext(null);
  try{
   const data=await ask({action:'approve',tokens});
   const returned:Result[]=data.results??[];
   setResults(prev=>[...prev,...returned]);setSelected([]);
   setApprovalUncertain(returned.length!==tokens.length||returned.some(r=>!accepted(r)));
   setTurns(prev=>[...prev,{role:'assistant',results:returned}]);
  }catch(e){setApprovalUncertain(true);setError(e instanceof Error?e.message:'Queueing unconfirmed. Check Inbox before retrying.');}
  finally{lock.current=false;setBusy(null);}
 }
 function status(r:Result){
  if(r.status==='sent')return tr('Sent (outbox confirmed)','পাঠানো হয়েছে (Outbox নিশ্চিত করেছে)');
  if(r.status==='queued')return tr('Queued · not yet delivered','পাঠানোর তালিকায় · এখনো ডেলিভারি হয়নি');
  if(r.status==='claimed')return tr('Sending · delivery not confirmed','পাঠানো হচ্ছে · ডেলিভারি নিশ্চিত নয়');
  return tr('Needs review · check Inbox','যাচাই প্রয়োজন · Inbox দেখুন');
 }
 function blockedReason(t:Target){
  return t.blocked==='Assigned to another teammate'?tr('Assigned to another teammate','এই চ্যাট অন্য টিম সদস্যের দায়িত্বে আছে'):t.blocked==='Unsupported channel'?tr('Unsupported channel','এই চ্যানেলে পাঠানো যাবে না'):t.blocked??tr('No sendable preview','পাঠানোর উপযোগী খসড়া নেই');
 }
 function approvalItems(items:BusinessItem[],approval:BusinessApproval){
  if(approval.task!=='product-add'&&approval.task!=='product-edit')return items;
  const labels:Record<string,[string,string]>={name:['Product name','পণ্যের নাম'],price:['Price','দাম'],currency:['Currency','মুদ্রা'],stock_quantity:['Stock','স্টক'],sku:['SKU','SKU'],category:['Category','ক্যাটাগরি'],description:['Description','বিবরণ'],is_active:['AI availability','AI ব্যবহার']};
  return items.map(item=>({label:labels[item.label]?tr(...labels[item.label]):item.label,value:item.label==='stock_quantity'&&item.value==='—'?tr('Unknown','অজানা'):item.label==='is_active'?item.value==='true'?tr('Active','সক্রিয়'):item.value==='false'?tr('Inactive','নিষ্ক্রিয়'):item.value:item.value}));
 }
 function summaryText(p:Preview){
  if(p.kind==='message')return p.targets.length?tr('I found the matching conversation. Select the correct customer and review the message.','মিলে যাওয়া চ্যাট পেয়েছি। সঠিক কাস্টমার নির্বাচন করে মেসেজটি দেখুন।'):tr('No matching conversation found. Check the phone or order number and try again.','এই নম্বরের কোনো যাচাইকৃত চ্যাট পাওয়া যায়নি। ফোন বা অর্ডার নম্বর দেখে আবার চেষ্টা করুন।');
  if(p.summary){const n=p.summary.matchedConversations;return n?tr('Found '+number(n)+' verified stock-out conversation(s).',number(n)+'টি যাচাইকৃত স্টক শেষ হওয়া অর্ডারের চ্যাট পাওয়া গেছে।'):tr('No verified stock-out conversations found in this scan.','এই অনুসন্ধানে কোনো যাচাইকৃত স্টক শেষ হওয়া চ্যাট পাওয়া যায়নি।');}
  return p.reply;
 }
 function scanDetails(s:ScanSummary){
  return <div className="mt-3 space-y-3">
   <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
    {[[number(s.checked),tr('Orders checked','অর্ডার দেখা হয়েছে')],[number(s.matchedConversations),tr('Matching chats','মিলে যাওয়া চ্যাট')],[number(s.unverifiedLinks+s.unknownStock),tr('Need manual review','নিজে যাচাই করুন')]].map(([value,label])=><div key={label} className="min-w-0 rounded-xl border border-line bg-canvas px-3 py-2.5"><p className="text-xl font-bold tabular-nums text-ink">{value}</p><p className="text-xs leading-5 text-subtle">{label}</p></div>)}
   </div>
   {(s.unverifiedLinks>0||s.unknownStock>0||s.olderOrders||s.limitReached)&&<div className="flex items-start gap-2 rounded-xl bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200"><AlertCircle size={18} className="mt-0.5 shrink-0"/><div>{s.unverifiedLinks>0&&<p>{tr(number(s.unverifiedLinks)+' order links could not be verified.',number(s.unverifiedLinks)+'টি অর্ডারের সাথে প্রোডাক্ট বা চ্যাটের সংযোগ যাচাই করা যায়নি।')}</p>}{s.unknownStock>0&&<p>{tr(number(s.unknownStock)+' stock quantities are unknown.',number(s.unknownStock)+'টি অর্ডারের স্টক তথ্য অজানা।')}</p>}{(s.olderOrders||s.limitReached)&&<p>{tr('More matches may exist outside this result.','এই ফলাফলের বাইরে আরও মিল থাকতে পারে।')}</p>}</div></div>}
   <details className="text-xs leading-5 text-subtle"><summary className="cursor-pointer font-semibold">{tr('Scan limits','অনুসন্ধানের সীমা')}</summary><p className="mt-1">{tr('Up to 200 recent confirmed orders and 20 distinct conversations. Confirmed does not mean undelivered. Check older and fulfilled orders manually.','সর্বশেষ সর্বোচ্চ ২০০টি কনফার্ম অর্ডার ও ২০টি আলাদা চ্যাট দেখা হয়। কনফার্ম মানেই ডেলিভারি হয়নি এমন নয়। পুরোনো ও ডেলিভারি হওয়া অর্ডার নিজে যাচাই করুন।')}</p></details>
  </div>;
 }
 function errorText(){
  if(language==='en')return error;
  if(error.includes('Order count unavailable'))return 'অর্ডারের সংখ্যা পাওয়া যাচ্ছে না। আবার চেষ্টা করুন অথবা Orders খুলুন।';
  if(error.includes('expired or invalid'))return 'খসড়ার মেয়াদ শেষ হয়েছে বা আর বৈধ নেই। নতুন প্রিভিউ তৈরি করুন। আগে পাঠানোর চেষ্টা করে থাকলে Inbox যাচাই করুন।';
  if(error.includes('Configure an enabled AI'))return 'AI setup থেকে একটি AI মডেল চালু করুন। চাইলে নম্বর দিয়ে মেসেজ তৈরির সুবিধা ব্যবহার করুন।';
  if(error.includes('AI could not interpret'))return 'নির্দেশটি পুরোপুরি বোঝা যায়নি। একটি নির্দিষ্ট প্রশ্ন করুন, যেমন আজ কয়টা অর্ডার আছে বা পণ্যের তালিকা দেখাও।';
  if(error.includes('valid phone'))return 'সঠিক ফোন নম্বর বা #অর্ডার নম্বর এবং মেসেজ লিখুন।';
  if(error.includes('Too many matches'))return 'অনেকগুলো চ্যাট মিলেছে। নির্দিষ্ট #অর্ডার নম্বর ব্যবহার করুন।';
  if(error.includes('access required')||error.includes('Sign in again'))return 'অনুগ্রহ করে Owner, Admin বা Moderator অ্যাকাউন্টে আবার লগইন করুন।';
  return tr(error,'কাজটি সম্পন্ন করা যায়নি। নিচের বিস্তারিত দেখুন।');
 }
 async function copyAnswer(p:Preview,index:number){
  const body=[summaryText(p),...(p.items??[]).map(i=>i.label+': '+i.value)].join('\n');
  try{await navigator.clipboard.writeText(body);setCopiedIndex(index);setCopyStatus(tr('Answer copied','উত্তর কপি হয়েছে'));}
  catch{setCopiedIndex(null);setCopyStatus(tr('Could not copy. Select the text manually.','কপি করা যায়নি। লেখাটি নির্বাচন করুন।'));}
 }
 const grouped=groupThreads(threads,historyQuery);
 const disabled=Boolean(busy)||historyBusy||renameBusy||filePreparing;
 const examples=[
  ...(canManageProducts?[{text:tr('Can you add a product?','তুমি কি প্রোডাক্ট এড করতে পারবে?'),label:tr('Add a product','পণ্য যোগ করুন'),icon:Plus}]:[]),
  {text:tr('How many confirmed orders today?','আজকের কনফার্ম অর্ডার কয়টা?'),label:tr('Today’s orders','আজকের অর্ডার'),icon:ListOrdered},
  {text:tr('Business overview','ব্যবসার অবস্থা কেমন?'),label:tr('Business overview','ব্যবসার সারাংশ'),icon:Sparkles},
  {text:tr('Last 7 days sales report','গত ৭ দিনের সেলস রিপোর্ট'),label:tr('Sales report','সেলস রিপোর্ট'),icon:PackageSearch},
 ];
 const quickActions=[
  {icon:ListOrdered,label:tr('Order count','অর্ডারের সংখ্যা'),detail:tr('See total orders','মোট অর্ডার দেখুন'),fn:()=>{const command=tr('How many orders are there?','কয়টা order আছে?');void run({action:'preview',command,stockContext:false},command);}},
  {icon:PackageSearch,label:tr('Find stock-outs','স্টক শেষের অর্ডার'),detail:tr('Find confirmed orders with no stock','কোন অর্ডারের পণ্য শেষ, দেখুন'),fn:()=>quick('scan')},
  {icon:MessageSquare,label:tr('Message a customer','কাস্টমারকে মেসেজ'),detail:tr('Use a phone or order number','ফোন বা অর্ডার নম্বর দিয়ে'),fn:()=>setGuided(v=>!v)},
  {icon:Send,label:tr('Notify stock-outs','স্টক শেষের নোটিফিকেশন'),detail:tr('Prepare notices for review','একাধিক কাস্টমারের খসড়া তৈরি'),fn:()=>quick('stock-notices')}
 ];
 return <section ref={copilotRoot} lang={language} className="copilot-section copilot-chat-shell" onPointerDownCapture={markActivity} onPointerMoveCapture={markActivity} onKeyDownCapture={markActivity} onInputCapture={markActivity} onWheelCapture={markActivity} onTouchMoveCapture={markActivity} onScrollCapture={markActivity}>
  <header className="copilot-chat-header">
   <div className="flex min-w-0 items-center gap-2.5">
    <button type="button" ref={historyTrigger} className="copilot-icon-button copilot-history-trigger" aria-label={tr('Open chat history','চ্যাট হিস্টোরি খুলুন')} title={tr('Chat history','চ্যাট হিস্টোরি')} aria-expanded={historyOpen} aria-controls="copilot-history" onClick={()=>{if(renameBusy)return;voice.cancel();cancelRename();setHistoryQuery('');setAttachmentMenuOpen(false);setModelOpen(false);setToolsOpen(false);setGuided(false);setHistoryOpen(v=>!v);}}><Menu size={22}/></button>
    <span className="copilot-brand-mark"><Sparkles size={19}/></span>
    <div className="min-w-0"><p className="truncate text-sm font-bold tracking-tight" title={assistantName}>{assistantName}</p></div>
   </div>
   <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
    <button type="button" className="copilot-icon-button" onClick={()=>setLanguage(v=>v==='bn'?'en':'bn')} aria-label={tr('Switch to Bangla','Switch to English')} title={tr('বাংলা','English')}><Globe size={17}/><span className="hidden text-xs font-semibold sm:inline">{tr('বাংলা','EN')}</span></button>
    <button type="button" className="copilot-icon-button" disabled={disabled} onClick={reset} aria-label={tr('New chat','নতুন চ্যাট')} title={tr('New chat','নতুন চ্যাট')}><SquarePen size={19}/></button>
   </div>
  </header>
  <div className="copilot-chat-layout">
   {historyOpen&&<aside id="copilot-history" ref={historyPane} className="copilot-history-pane" aria-labelledby="copilot-history-title"><div className="copilot-history-rail">
    <div className="copilot-history-header">
     <div className="min-w-0"><h3 id="copilot-history-title">{tr('Chats','চ্যাট হিস্টোরি')}</h3><p className="truncate" title={assistantName}>{assistantName}</p></div>
     <button type="button" className="copilot-icon-button" aria-label={tr('Close history','হিস্টোরি বন্ধ করুন')} disabled={renameBusy} onClick={()=>{cancelRename();setHistoryOpen(false);historyTrigger.current?.focus();}}><X size={21}/></button>
    </div>
    <button type="button" className="copilot-new-chat" disabled={disabled} onClick={reset}><SquarePen size={19}/>{tr('New chat','নতুন চ্যাট')}</button>
    <div className="copilot-history-search"><Search size={16} className="shrink-0 text-subtle"/><input value={historyQuery} onChange={e=>setHistoryQuery(e.target.value)} placeholder={tr('Search loaded chats','লোড করা চ্যাট খুঁজুন')} aria-label={tr('Search loaded chats','লোড করা চ্যাট খুঁজুন')}/>{historyQuery&&<button type="button" aria-label={tr('Clear search','সার্চ মুছুন')} onClick={()=>setHistoryQuery('')}><X size={15}/></button>}</div>
    {historyError&&<p role="alert" className="copilot-history-drawer-error">{tr(historyError,'হিস্টোরি লোড করা যায়নি। আবার চেষ্টা করুন।')}</p>}
    <div className="copilot-history-list">
     {grouped.map(group=><div key={group.key} className="space-y-1"><p className="copilot-history-heading">{group.key==='today'?tr('Today','আজ'):group.key==='yesterday'?tr('Yesterday','গতকাল'):tr('Earlier','আগের চ্যাট')}</p>{group.threads.map(t=><div key={t.id} className={'copilot-history-entry '+(t.id===threadId?'is-current':'')}>
      {renameId===t.id?<form className="copilot-history-rename" onSubmit={e=>{e.preventDefault();void saveRename(t);}} onKeyDown={e=>{if(e.key==='Escape'&&!renameBusy){e.stopPropagation();cancelRename();}}}>
       <label htmlFor="copilot-rename-title" className="sr-only">{tr('Chat name','চ্যাটের নাম')}</label>
       <input id="copilot-rename-title" autoFocus maxLength={120} value={renameTitle} onChange={e=>setRenameTitle(e.target.value)} disabled={renameBusy} required/>
       <div className="flex justify-end gap-1"><button type="button" className="copilot-rename-cancel" disabled={renameBusy} onClick={cancelRename}>{tr('Cancel','বাতিল')}</button><button type="submit" className="copilot-rename-save" disabled={renameBusy||!renameTitle.trim()||renameTitle.trim()===t.title}>{renameBusy?tr('Saving…','সেভ হচ্ছে…'):tr('Save','সেভ')}</button></div>
       {renameError&&<p role="alert" className="text-xs text-subtle break-words">{renameError}</p>}
      </form>:<>
       <button type="button" disabled={disabled} onClick={()=>void openHistory(t.id)} aria-current={t.id===threadId?'page':undefined} title={t.title} className={'copilot-history-item '+(t.id===threadId?'is-current':'')}><MessageSquare size={15} className="shrink-0"/><span className="min-w-0 flex-1 truncate">{t.title}</span></button>
       {t.canRename&&<button type="button" className="copilot-history-edit" disabled={disabled} aria-label={tr('Rename chat: ','চ্যাটের নাম বদলান: ')+t.title} title={tr('Rename chat','নাম বদলান')} onClick={()=>{setRenameId(t.id);setRenameTitle(t.title);setRenameError('');}}><Pencil size={15}/></button>}
      </>}
     </div>)}</div>)}
     {!grouped.length&&!historyBusy&&<p className="px-2 py-4 text-xs leading-5 text-subtle">{historyQuery?tr('No match in loaded chats.','লোড করা চ্যাটে মিল নেই।'):tr('Your conversations will appear here.','আপনার কথোপকথন এখানে দেখা যাবে।')}</p>}
     {historyBusy&&<p role="status" className="flex gap-2 p-2 text-xs text-subtle"><LoaderCircle size={15} className="animate-spin"/>{tr('Loading history…','হিস্টোরি লোড হচ্ছে…')}</p>}
     {moreThreads&&<button type="button" className="copilot-more-chats" disabled={disabled} onClick={()=>void loadMoreThreads()}>{tr('Load more chats','আরও চ্যাট দেখুন')}<ChevronDown size={15}/></button>}
    </div>
    <p className="copilot-history-note"><ShieldCheck size={16} className="shrink-0"/>{tr('Shared only with authorized staff in this business.','শুধু এই ব্যবসার অনুমোদিত সদস্যরা দেখতে পারবেন।')}</p>
   </div></aside>}
   <div className="copilot-conversation">
    {historyError&&<p role="alert" className="copilot-history-error">{tr(historyError,'চ্যাট হিস্টোরি সংরক্ষণ বা লোড করা যায়নি। এই আলোচনা সংরক্ষিত নাও থাকতে পারে।')}</p>}
    <div ref={scrollArea} className="copilot-scroll">
     <div className="copilot-thread-content">
      {!turns.length&&!historyBusy&&<div className="copilot-empty-state">
       <span className="copilot-hero-mark"><Sparkles size={32} strokeWidth={1.7}/></span>
       <p className="copilot-business-name text-xs font-semibold tracking-wide text-brand">{assistantName}</p>
       <h4>{tr('How can I help you today?','আজ কীভাবে সাহায্য করতে পারি?')}</h4>
       <p className="copilot-empty-description">{tr('Ask for a product update, order, customer message or report. Review before changes are saved.','পণ্য, অর্ডার, কাস্টমারের মেসেজ বা রিপোর্টের কাজ বলুন। পরিবর্তনের আগে যাচাই ও অনুমোদন করুন।')}</p>
       <div className="copilot-example-grid" aria-label={tr('Suggested business tasks','ব্যবসার কাজের উদাহরণ')}>
        {examples.map(({text,label,icon:Icon})=><button type="button" key={text} disabled={disabled||voice.active} className="copilot-example" onClick={()=>{setCommand(text);composer.current?.focus();}}><Icon size={19} className="text-brand"/><span className="text-left"><strong className="block text-sm font-semibold">{label}</strong><span className="block text-xs text-subtle">{text}</span></span><ArrowRight size={15} className="ml-auto shrink-0 text-subtle"/></button>)}
       </div>
      </div>}
      {historyBusy&&!turns.length&&<div className="copilot-empty-state" role="status"><LoaderCircle size={26} className="animate-spin text-brand"/><p className="text-sm text-subtle">{tr('Opening your workspace chat…','ব্যবসার চ্যাট খুলছি…')}</p></div>}
   <div role="log" aria-live="polite" aria-label={tr('Chat history','চ্যাটের ইতিহাস')} className="copilot-message-log">
    {moreTurns&&threadId&&<button type="button" className={secondary+' w-full'} disabled={historyBusy||Boolean(busy)} onClick={()=>void openHistory(threadId,true)}>{tr('Load earlier messages','পুরোনো মেসেজ দেখুন')}</button>}
    {turns.map((t,i)=><div key={i} data-chat-role={t.role} className={'copilot-message-row '+(t.role==='admin'?'is-user':'is-assistant')}>
     {t.role==='assistant'&&<span className="copilot-message-avatar"><Sparkles size={17}/></span>}
     <div className="copilot-message-body">
      <p className="copilot-message-label">{t.role==='admin'?(t.historical&&!t.own?tr('Team member','টিম সদস্য'):tr('You','আপনি')):assistantName}</p>
      {t.role==='admin'?<p className="whitespace-pre-wrap break-words">{t.text}</p>:'preview' in t?<><p className="whitespace-pre-wrap break-words">{summaryText(t.preview)}</p>{Boolean(t.preview.items?.length)&&<BusinessItems items={t.preview.items!} compact/>} {t.preview.summary&&scanDetails(t.preview.summary)}{t.preview.kind==='order-count'&&<div className="mt-3 flex flex-wrap items-center gap-2"><span className="flex items-center gap-1.5 text-xs text-subtle"><ShieldCheck size={14} className="text-brand"/>{tr('Workspace data · read-only','Workspace-এর তথ্য · শুধু পড়া')}</span><button type="button" className={secondary} onClick={onOpenOrders}>{tr('View Orders','Orders দেখুন')}<ArrowRight size={16}/></button></div>}</>:<><p>{tr(number(t.results.filter(accepted).length)+' request(s) accepted or already in outbox.',number(t.results.filter(accepted).length)+'টি মেসেজের অনুরোধ গ্রহণ করা হয়েছে বা Outbox-এ আছে।')}</p>{t.results.some(r=>!accepted(r))&&<p>{tr('Some requests need review.','কিছু মেসেজের অনুরোধ যাচাই করতে হবে।')}</p>}<p className="mt-1 text-subtle">{tr('Check Inbox to verify actual delivery.','বাস্তবে মেসেজ পৌঁছেছে কি না Inbox-এ দেখুন।')}</p></>}
      {t.role==='assistant'&&'preview' in t&&<button type="button" className="copilot-copy-button" onClick={()=>void copyAnswer(t.preview,i)} aria-label={copiedIndex===i?tr('Answer copied','উত্তর কপি হয়েছে'):tr('Copy answer','উত্তর কপি করুন')} title={tr('Copy answer','উত্তর কপি করুন')}>{copiedIndex===i?<Check size={16} className="text-brand"/>:<Copy size={15}/>}</button>}
     </div>
    </div>)}
    {busy==='preview'&&<div role="status" className="copilot-thinking"><span className="copilot-message-avatar"><Sparkles size={17}/></span><span className="flex items-center gap-2"><span className="copilot-thinking-dot"/><span>{tr('Checking your request…','আপনার নির্দেশ যাচাই করা হচ্ছে…')}</span></span></div>}
   </div>
   {preview?.productDraft&&canManageProducts&&<CopilotBusinessTools key={turns.length} language={preview.productDraft.language??language} busy={disabled} canManageProducts={canManageProducts} initialInput={preview.productDraft} onRun={(input,label)=>void run({action:'business-task',input},label)}/>}
   {preview?.businessApproval&&<div className={panel+' space-y-3 p-3 sm:p-4'}>
    <h4 className="font-bold">{tr('Review business change','ব্যবসার পরিবর্তন যাচাই করুন')}</h4>
    <p className="text-xs text-subtle break-all">{preview.businessApproval.id}</p>
    {preview.businessApproval.before.length>0&&<div><p className="font-semibold text-sm">{tr('Before','আগের তথ্য')}</p><BusinessItems items={approvalItems(preview.businessApproval.before,preview.businessApproval)}/></div>}
    <div><p className="font-semibold text-sm">{tr('After approval','অনুমোদনের পর')}</p>{preview.businessApproval.task==='knowledge-delete'?<p className="text-rose-500">{tr('Permanently delete article','আর্টিকেল স্থায়ীভাবে মুছে ফেলুন')}</p>:<BusinessItems items={approvalItems(preview.businessApproval.after,preview.businessApproval)}/>}</div>
    <p className="text-sm text-subtle">{tr('No change is saved until you approve. The preview expires in 10 minutes.','আপনার অনুমোদন ছাড়া কোনো পরিবর্তন হবে না। প্রিভিউ ১০ মিনিট বৈধ।')}</p>
    <div className="flex flex-wrap gap-2"><button type="button" className={secondary} disabled={Boolean(busy)} onClick={()=>{if(mayDiscard()){setPreview(null);setLastRequest(null);}}}>{tr('Discard','বাতিল')}</button><button type="button" className={primary} disabled={Boolean(busy)} onClick={()=>void approveBusiness()}>{tr('Approve change','পরিবর্তনের অনুমোদন দিন')}</button></div>
   </div>}
   {preview?.kind==='stock-scan'&&targets.length>0&&<div className="flex justify-start"><button type="button" className={primary} disabled={Boolean(busy)} onClick={()=>quick('stock-notices')}><MessageSquare size={17}/>{tr('Prepare messages for these stock-outs','স্টক শেষের মেসেজের খসড়া তৈরি করুন')}</button></div>}
   {targets.length>0&&<div className={panel+' space-y-3 p-3 sm:p-4'}>
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h4 className="font-bold text-ink">{preview?.kind==='stock-scan'?tr('Matching conversations','মিলে যাওয়া চ্যাট'):tr('Review customers and messages','কাস্টমার ও মেসেজ যাচাই করুন')} ({number(targets.length)})</h4><p className="mt-1 text-sm leading-5 text-subtle">{preview?.kind==='stock-scan'?tr('No message has been prepared.','এখনো কোনো মেসেজ তৈরি হয়নি।'):preview?.single?tr('Choose exactly one customer.','একজন সঠিক কাস্টমার বেছে নিন।'):tr('Select the customers you intend to contact.','যাদের মেসেজ দিতে চান তাদের বেছে নিন।')}</p></div>
     {!preview?.single&&eligible.length>0&&<button type="button" disabled={Boolean(busy)||approvalUncertain} className={secondary} onClick={()=>setSelected(chosen.length===eligible.length?[]:eligible.map(t=>t.id))}>{chosen.length===eligible.length?tr('Clear selection','নির্বাচন বাতিল'):tr('Select all available','পাঠানো যাবে এমন সবাই')}</button>}
    </div>
    <div className="space-y-2">
    {targets.map(t=>{const result=results.find(r=>r.id===t.id),checked=selected.includes(t.id),selectable=preview?.kind!=='stock-scan';return <div key={t.id} className={'space-y-2 rounded-xl border p-3 '+(checked&&!result?'border-brand bg-brand/5':'border-line bg-canvas')}>
     <label className="flex min-h-11 items-start gap-3">
      {selectable&&<input type={preview?.single?'radio':'checkbox'} name="copilot-recipient" aria-label={t.name} checked={checked&&!result&&available(t,now)} disabled={Boolean(busy)||!available(t,now)||Boolean(result)||approvalUncertain} onChange={()=>toggle(t.id)} className="mt-1 h-5 w-5 shrink-0 accent-brand"/>}
      <span className="min-w-0 flex-1"><strong className="block break-words font-semibold">{t.name}</strong><span className="mt-0.5 block break-all text-xs leading-5 text-subtle">{t.channel} · {t.recipient}</span>{t.label&&<span className="mt-1 block break-words text-sm font-semibold text-brand">{t.label}</span>}</span>
     </label>
     {t.text&&<div className="rounded-lg border border-line bg-panel p-3"><div className="mb-1 flex flex-wrap items-center justify-between gap-1"><p className="text-xs font-semibold text-subtle">{tr('Message preview','মেসেজের প্রিভিউ')}</p>{preview?.kind==='message'&&t.token&&!result&&!approvalUncertain&&<button type="button" className="min-h-11 text-sm font-semibold text-brand hover:underline" disabled={Boolean(busy)} onClick={()=>{setIdentifier(t.id);setMessage(t.text);setAttachmentMenuOpen(false);setModelOpen(false);setToolsOpen(true);setGuided(true);guidedInput.current?.focus();}}>{tr('Edit draft','মেসেজ সম্পাদনা')}</button>}</div><p className="whitespace-pre-wrap break-words text-sm leading-6">{t.text}</p></div>}
     {t.blocked||selectable&&!t.token?<p className="flex items-start gap-2 text-sm text-amber-800 dark:text-amber-200"><AlertCircle size={16} className="mt-0.5 shrink-0"/>{blockedReason(t)}</p>:null}
     {result&&<div className={'flex items-start gap-2 text-sm font-semibold '+(accepted(result)?'text-emerald-700 dark:text-emerald-300':'text-amber-800 dark:text-amber-200')}>{accepted(result)?<CheckCircle2 size={18} className="shrink-0"/>:<AlertCircle size={18} className="shrink-0"/>}<span>{status(result)}{result.error&&<details className="mt-1 text-xs font-normal"><summary>{tr('Details','বিস্তারিত')}</summary>{result.error}</details>}</span></div>}
    </div>})}
    </div>
    {eligible.length>0&&!approvalUncertain&&<div className="space-y-2 border-t border-line pt-3"><div className="flex flex-wrap items-center justify-between gap-2 text-xs text-subtle"><p>{number(chosen.length)} {tr('selected','জন নির্বাচিত')}</p>{Number.isFinite(expires)&&<p className="flex items-center gap-1"><Clock3 size={14}/>{tr('Preview valid for about ','প্রিভিউর মেয়াদ প্রায় ')}{number(Math.max(1,Math.ceil((expires-now)/60000)))} {tr('min','মিনিট')}</p>}</div><button type="button" className={primary+' w-full'} disabled={Boolean(busy)||chosen.length===0||chosen.length!==selected.length} onClick={()=>setConfirming(true)}><Check size={18}/>{tr('Review & approve','যাচাই ও অনুমোদন করুন')} ({number(chosen.length)})</button><p className="text-xs leading-5 text-subtle">{tr('Nothing is sent without your approval. Check that the orders are not already fulfilled.','আপনার অনুমতি ছাড়া কিছু পাঠানো হবে না। অর্ডারগুলো আগে ডেলিভারি হয়েছে কি না দেখে নিন।')}</p></div>}
    {expired&&<div className="space-y-2 rounded-xl bg-amber-500/10 p-3 text-sm"><p>{tr('This preview has expired. Create a fresh preview after checking Inbox if you already attempted to approve.','এই প্রিভিউর মেয়াদ শেষ। আগে পাঠানোর চেষ্টা করে থাকলে Inbox দেখে নতুন প্রিভিউ তৈরি করুন।')}</p>{lastRequest&&!approvalUncertain&&<button type="button" className={secondary} disabled={Boolean(busy)} onClick={()=>void run(lastRequest.request,lastRequest.label)}>{tr('Refresh preview','নতুন প্রিভিউ তৈরি করুন')}</button>}</div>}
    {(results.length>0||approvalUncertain)&&<button type="button" className={secondary+' w-full sm:w-auto'} onClick={onOpenInbox}><MessageSquare size={16}/>{tr('Open Inbox to check delivery','ডেলিভারি দেখতে Inbox খুলুন')}<ArrowRight size={16}/></button>}
   </div>}
   {error&&<div role="alert" className={panel+' space-y-2 p-3 sm:p-4'}><p className="flex items-start gap-2 text-sm font-semibold text-rose-700 dark:text-rose-300"><AlertCircle size={18} className="shrink-0"/>{errorText()}</p>{language==='bn'&&<details className="text-xs text-subtle"><summary>{tr('Details','বিস্তারিত')}</summary>{error}</details>}{approvalUncertain?<p className="text-sm text-subtle">{tr('Do not create another message until you check Inbox; the previous request may already be queued.','আগের মেসেজ পাঠানোর তালিকায় থাকতে পারে। Inbox না দেখে আবার মেসেজ তৈরি করবেন না।')}</p>:lastRequest&&<button type="button" className={secondary} disabled={Boolean(busy)} onClick={()=>void run(lastRequest.request,lastRequest.label)}>{tr('Try again','আবার চেষ্টা করুন')}</button>}</div>}
      <div ref={latest} className="h-px" aria-hidden="true"/>
     </div>
    </div>
    <div className="copilot-composer">
     <div className="copilot-composer-anchor">
      {attachmentMenuOpen&&<div ref={attachmentMenu} id="copilot-attachment-menu" className="copilot-attachment-menu" role="menu" aria-label={tr('Add to message','মেসেজে যুক্ত করুন')} onBlur={e=>{if(e.relatedTarget instanceof Node&&!e.currentTarget.contains(e.relatedTarget)&&!toolsTrigger.current?.contains(e.relatedTarget))setAttachmentMenuOpen(false);}}>
       {([{icon:Camera,label:tr('Camera','ক্যামেরা'),input:cameraInput},{icon:ImageIcon,label:tr('Photos','ছবি ও ভিডিও'),input:photoInput},{icon:Paperclip,label:tr('Files','ফাইল'),input:fileInput}]).map(({icon:Icon,label,input})=><button key={label} type="button" role="menuitem" className="copilot-attachment-menu-item" disabled={disabled||attachments.length>=ATTACHMENT_MAX_COUNT} onClick={()=>{setAttachmentMenuOpen(false);toolsTrigger.current?.focus({preventScroll:true});input.current?.click();}}><span className="copilot-attachment-menu-icon"><Icon size={19}/></span><span>{label}</span></button>)}
       <button type="button" role="menuitem" className="copilot-attachment-menu-item" disabled={disabled} onClick={()=>{setAttachmentMenuOpen(false);setToolsOpen(true);setGuided(false);}}><span className="copilot-attachment-menu-icon"><SlidersHorizontal size={19}/></span><span>{tr('Tools','টুলস')}</span></button>
      </div>}
      {(toolsOpen||guided)&&<div ref={toolsPanel} id="copilot-tools-panel" className="copilot-tools-panel" role="region" aria-label={tr('Copilot tools','Copilot টুলস')}>
       <div className="copilot-menu-heading"><div><p className="font-semibold">{tr('Copilot tools','Copilot টুলস')}</p><p className="text-xs text-subtle">{tr('Choose a guided business task.','নির্দিষ্ট ব্যবসার কাজ বেছে নিন।')}</p></div><button type="button" className="copilot-icon-button" aria-label={tr('Close tools','টুলস বন্ধ করুন')} onClick={()=>{setToolsOpen(false);setGuided(false);toolsTrigger.current?.focus();}}><X size={18}/></button></div>
    {!guided&&<>
    <div className="copilot-quick-tools">
     {quickActions.map(({icon:Icon,label,detail,fn})=><button key={label} type="button" disabled={Boolean(busy)} onClick={fn} className="copilot-quick-tool"><Icon size={20} className="shrink-0 text-brand"/><span className="min-w-0 flex-1"><span className="block text-sm font-bold leading-5 text-ink">{label}</span><span className="copilot-tool-description">{detail}</span></span><ArrowRight size={15} className="shrink-0 text-subtle"/></button>)}
    </div>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-subtle"><label htmlFor="notice-language">{tr('Stock-out message language','স্টক শেষের মেসেজের ভাষা')}</label><select id="notice-language" value={noticeLanguage} disabled={Boolean(busy)} onChange={e=>setNoticeLanguage(e.target.value==='en'?'en':'bn')} className="min-h-11 rounded-xl border border-line bg-panel px-3 py-2 text-sm font-semibold text-ink"><option value="bn">বাংলা</option><option value="en">English</option></select></div>
    <CopilotBusinessTools language={language} busy={disabled} canManageProducts={canManageProducts} onRun={(input,label)=>void run({action:'business-task',input},label)}/>
    </>}
    {guided&&<form className="mt-4 space-y-3 border-t border-line pt-4" onSubmit={e=>{e.preventDefault();void run({action:'message-preview',identifier,text:message},tr('Message customer ','কাস্টমারকে মেসেজ: ')+identifier+'\n'+message);}}>
     <div className="flex items-center justify-between gap-2"><h4 className="font-bold">{tr('Create a customer message','কাস্টমারের মেসেজ তৈরি করুন')}</h4><button type="button" aria-label={tr('Close message form','মেসেজ ফর্ম বন্ধ করুন')} className={secondary} onClick={()=>setGuided(false)}><X size={17}/></button></div>
     <label className="block text-sm font-semibold">{tr('Phone or order number','ফোন বা অর্ডার নম্বর')}<input ref={guidedInput} required maxLength={40} value={identifier} onChange={e=>setIdentifier(e.target.value)} placeholder={tr('e.g. 01XXXXXXXXX or #123456','যেমন 01XXXXXXXXX বা #123456')} className={field+' mt-1.5'}/></label>
     <label className="block text-sm font-semibold">{tr('What should the customer hear?','কাস্টমারকে কী বলতে চান?')}<textarea required maxLength={2000} rows={3} value={message} onChange={e=>setMessage(e.target.value)} placeholder={tr('Write the message here…','এখানে মেসেজ লিখুন…')} className={field+' mt-1.5 resize-y'}/></label>
     <p className="text-xs leading-5 text-subtle">{tr('Your exact message is kept. No AI model is needed for this task.','আপনার লেখা মেসেজ অপরিবর্তিত থাকবে। এই কাজের জন্য AI মডেল প্রয়োজন নেই।')}</p>
     <button type="submit" disabled={Boolean(busy)||!identifier.trim()||!message.trim()} className={primary+' w-full sm:w-auto'}>{tr('Find customer & preview','কাস্টমার খুঁজে প্রিভিউ দেখুন')}<ArrowRight size={17}/></button>
    </form>}

      </div>}
     <form className="copilot-composer-inner" onSubmit={e=>{e.preventDefault();submitComposer();}}>
      <input ref={cameraInput} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-label={tr('Take a photo','ছবি তুলুন')} onChange={e=>{void addAttachments(e.target.files);e.target.value='';}}/>
      <input ref={photoInput} type="file" accept={INBOX_MEDIA_ACCEPT} className="hidden" tabIndex={-1} aria-label={tr('Choose photos or videos','ছবি বা ভিডিও বেছে নিন')} onChange={e=>{void addAttachments(e.target.files);e.target.value='';}}/>
      <input ref={fileInput} type="file" multiple accept=".jpg,.jpeg,.png,.webp,.mp4,.webm,.pdf,.txt,.csv" className="sr-only" tabIndex={-1} aria-label={tr('Choose attachment files','ফাইল বেছে নিন')} onChange={e=>{void addAttachments(e.target.files);e.target.value='';}}/>
      {(attachments.length>0||filePreparing||attachmentError)&&<div className="copilot-attachment-preview">
       <div className="flex flex-wrap gap-2">{attachments.map((a,i)=><div key={i} className="copilot-attachment-card">
        {a.kind==='image'?<img alt="" src={'data:'+a.mime+';base64,'+a.data}/>:a.kind==='video'?<img alt="" src={'data:image/jpeg;base64,'+a.frames[0].data}/>:<FileText size={25} className="shrink-0 text-brand"/>}
        <div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold" title={a.name}>{a.name}</p><p className="text-[10px] text-subtle">{a.kind==='video'?(a.data?tr('Video / stills','ভিডিও / দৃশ্য'):tr('Sampled frames only','শুধু নির্বাচিত দৃশ্য')):a.kind==='image'?'Image':a.kind==='pdf'?'PDF':'Text'}</p></div>
        <button type="button" className="copilot-attachment-remove" aria-label={tr('Remove ','সরান ')+a.name} disabled={disabled} onClick={()=>{setAttachments(prev=>prev.filter((_,ix)=>ix!==i));setAttachmentError('');}}><X size={15}/></button>
       </div>)}</div>
       {filePreparing&&<p role="status" className="flex items-center gap-1 text-xs text-subtle"><LoaderCircle size={14} className="animate-spin"/>{tr('Preparing files…','ফাইল প্রস্তুত হচ্ছে…')}</p>}
       {attachmentError&&<p role="alert" className="text-xs text-rose-600 dark:text-rose-300">{attachmentError}</p>}
       {attachments.length>0&&<p className="text-[11px] text-subtle">{tr('Files go to the selected AI provider on Send; originals are not saved in chat. Video stills have no audio.','Send দিলে ফাইল AI প্রোভাইডারে যাবে; মূল ফাইল চ্যাটে সংরক্ষিত হবে না। নির্বাচিত ভিডিও দৃশ্যে শব্দ নেই।')}</p>}
      </div>}
      <label htmlFor="copilot-command" className="sr-only">{tr('Ask '+assistantName,assistantName+'-কে নির্দেশ দিন')}</label>
      <textarea ref={composer} id="copilot-command" aria-label={tr('Admin command','AI-কে নির্দেশ দিন')} maxLength={1600} rows={1} value={command} onChange={e=>setCommand(e.target.value)} onKeyDown={e=>{if(shouldSendOnEnter({key:e.key,shiftKey:e.shiftKey,ctrlKey:e.ctrlKey,altKey:e.altKey,metaKey:e.metaKey,isComposing:e.nativeEvent.isComposing},window.matchMedia('(pointer: fine)').matches)){e.preventDefault();if(!disabled&&!voice.isActive()&&(command.trim()||attachments.length))e.currentTarget.form?.requestSubmit();}}} placeholder={tr('Write a message…','একটি মেসেজ লিখুন…')} className="copilot-composer-input" disabled={disabled}/>
      <div className="copilot-composer-toolbar"><div className="copilot-composer-actions"><button type="button" ref={toolsTrigger} className="copilot-attachment-trigger" aria-label={tr('Add attachments and tools','ফাইল ও টুলস যুক্ত করুন')} title={tr('Add attachments and tools','ফাইল ও টুলস যুক্ত করুন')} aria-haspopup="menu" aria-controls={toolsOpen||guided?'copilot-tools-panel':'copilot-attachment-menu'} aria-expanded={attachmentMenuOpen||toolsOpen||guided} disabled={disabled||voice.active} onClick={()=>{if(attachmentMenuOpen||toolsOpen||guided){setAttachmentMenuOpen(false);setToolsOpen(false);setGuided(false);}else{setModelOpen(false);setAttachmentMenuOpen(true);}}}><Plus size={22}/></button><CopilotModelPicker language={language} value={modelChoice} disabled={disabled||voice.active} onChange={setModelChoice} request={askRaw} open={modelOpen} onOpenChange={open=>{setModelOpen(open);if(open){setAttachmentMenuOpen(false);setToolsOpen(false);setGuided(false);}}}/>{command.length>1300&&<span className="copilot-character-count text-xs text-subtle">{command.length}/1600</span>}</div><VoiceTypingControl voice={voice} disabled={disabled||confirming} language={language} onOpen={()=>{setAttachmentMenuOpen(false);setToolsOpen(false);setGuided(false);setModelOpen(false);}}/><button type="submit" aria-label={tr('Send message','মেসেজ পাঠান')} title={tr('Send message','মেসেজ পাঠান')} className="copilot-send-button" disabled={disabled||voice.active||(!command.trim()&&!attachments.length)}>{busy?<LoaderCircle size={19} className="animate-spin"/>:<ArrowUp size={22} strokeWidth={2.5}/>}</button></div>
     </form>
     </div>
     <VoiceTypingStatus voice={voice} language={language}/>
     <div className="copilot-composer-meta">
      {(readContext||restoredContext)&&<p className="copilot-context-chip" role="status"><CheckCircle2 size={14}/>{tr('Conversation context active','কথোপকথনের প্রসঙ্গ সক্রিয়')}</p>}
     <p className="copilot-composer-footnote"><ShieldCheck size={13} className="shrink-0"/>{tr('Your AI provider may process prompts. Never enter secrets. Actions require approval.','AI প্রোভাইডার নির্দেশ প্রক্রিয়া করতে পারে। গোপন তথ্য লিখবেন না। কাজে অনুমোদন লাগবে।')}</p>
     </div>
     <div role="status" className="sr-only">{copyStatus}</div>
    </div>
   </div>
  </div>
  <dialog ref={dialog} aria-labelledby="copilot-confirm-title" onCancel={e=>{e.preventDefault();setConfirming(false);}} className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-line bg-panel p-0 text-ink shadow-2xl backdrop:bg-black/60">
   {confirming&&<div className="space-y-4 p-4 sm:p-6"><div className="flex items-start gap-3"><span className="rounded-xl bg-brand/10 p-2.5 text-brand"><ShieldCheck size={24}/></span><div><h4 id="copilot-confirm-title" className="text-lg font-bold">{tr('Confirm selected messages','নির্বাচিত মেসেজ নিশ্চিত করুন')}</h4><p className="mt-1 text-sm text-subtle">{number(chosen.length)} {tr('selected conversation(s)','টি নির্বাচিত চ্যাট')}</p></div></div>
    <div className="max-h-[40dvh] space-y-2 overflow-y-auto rounded-xl border border-line bg-canvas p-3">{chosen.map(t=><div key={t.id} className="border-b border-line pb-2 last:border-0 last:pb-0"><p className="break-words text-sm font-bold">{t.name} · {t.channel}</p><p className="break-all text-xs text-subtle">{t.recipient}</p><p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6">{t.text}</p></div>)}</div>
    <p className="text-sm leading-6 text-subtle">{tr('This will queue the exact messages above. A manual reply may pause customer AI and assign the chat to you. Queueing is not proof of delivery.','ওপরের মেসেজগুলো পাঠানোর তালিকায় যোগ হবে। এতে কাস্টমার AI সাময়িক বন্ধ হতে পারে এবং চ্যাট আপনার দায়িত্বে আসতে পারে। তালিকায় যোগ হওয়া মানেই ডেলিভারি নয়।')}</p>
    <div className="grid gap-2 sm:grid-cols-2"><button type="button" autoFocus className={secondary} onClick={()=>setConfirming(false)}>{tr('Cancel','বাতিল')}</button><button type="button" className={primary} disabled={Boolean(busy)||!chosen.length||chosen.length!==selected.length} onClick={()=>void approve()}><Send size={16}/>{tr('Approve & queue','অনুমোদন করে পাঠান')}</button></div></div>}
  </dialog>
 </section>;
}
