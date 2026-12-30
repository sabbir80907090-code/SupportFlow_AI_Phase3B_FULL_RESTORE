'use client';

import {useEffect,useRef,useState} from 'react';
import {AlertCircle,ArrowRight,Bot,Check,CheckCircle2,Clock3,Globe,LoaderCircle,MessageSquare,PackageSearch,ListOrdered,Plus,Send,ShieldCheck,X} from 'lucide-react';
import {CopilotBusinessTools,BusinessItems,type BusinessApproval,type BusinessItem} from './copilot-business-tools';
import type {BusinessInput} from '@/lib/copilot-business-commands';
import {getSupabase} from '@/lib/supabase';

type Target={id:string;name:string;recipient:string;channel:string;label?:string;text:string;blocked:string|null;token:string|null;expiresAt?:number|null};
type Result={id:string;status:string;error?:string;outboxId?:string};
type ScanSummary={checked:number;unverifiedLinks:number;unknownStock:number;matchedConversations:number;olderOrders:boolean;limitReached:boolean};
type Preview={reply:string;targets:Target[];readContext?:string;single?:boolean;stockContext?:boolean;kind?:'message'|'clarify'|'stock-scan'|'stock-draft'|'order-count'|'business-read'|'business-preview';businessApproval?:BusinessApproval;items?:BusinessItem[];summary?:ScanSummary;orderCount?:{count:number;status:string}};
type Turn={role:'admin';text:string;own?:boolean;historical?:boolean}|{role:'assistant';preview:Preview}|{role:'assistant';results:Result[]};
type Thread={id:string;title:string;updated_at:string};
type HistoryRow={id:number;own:boolean;prompt:string;reply:string;items:{label:string;value:string}[]};
const historyTurns=(rows:HistoryRow[]):Turn[]=>rows.flatMap(row=>[{role:'admin',text:row.prompt,own:row.own,historical:true},{role:'assistant',preview:{reply:row.reply,targets:[],items:row.items}}] as Turn[]);
type Request={action:'preview';command:string;stockContext:boolean;readContext?:string|null}|{action:'scan'|'stock-notices';language:'bn'|'en'}|{action:'message-preview';identifier:string;text:string}|{action:'business-task';input:BusinessInput};
const secondary='inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-panel px-3 py-2.5 text-sm font-semibold text-ink hover:border-brand hover:bg-canvas disabled:opacity-50';
const primary='inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-bold text-white dark:text-slate-950 hover:opacity-90 disabled:opacity-50';
const field='w-full min-w-0 rounded-xl border border-line bg-canvas px-3 py-3 text-base text-ink outline-none focus:border-brand';
const panel='rounded-2xl border border-line bg-panel';
const accepted=(r:Result)=>['queued','claimed','sent'].includes(r.status);
const available=(t:Target,now:number)=>Boolean(t.token)&&(!t.expiresAt||t.expiresAt>now);

export function AdminCopilot({businessId,onOpenInbox,onOpenOrders}:{businessId:string;onOpenInbox:()=>void;onOpenOrders:()=>void}){
 const [language,setLanguage]=useState<'bn'|'en'>('en');
 const [noticeLanguage,setNoticeLanguage]=useState<'bn'|'en'>('bn');
 const tr=(en:string,bn:string)=>language==='bn'?bn:en;
 const number=(n:number)=>n.toLocaleString(language==='bn'?'bn-BD':'en-US');
 const [turns,setTurns]=useState<Turn[]>([]),[command,setCommand]=useState(''),[preview,setPreview]=useState<Preview|null>(null);
 const [selected,setSelected]=useState<string[]>([]),[busy,setBusy]=useState<'preview'|'approve'|null>(null),[error,setError]=useState('');
 const [results,setResults]=useState<Result[]>([]),[stockContext,setStockContext]=useState(false),[guided,setGuided]=useState(false);
 const [identifier,setIdentifier]=useState(''),[message,setMessage]=useState(''),[confirming,setConfirming]=useState(false),[now,setNow]=useState(0);
 const [lastRequest,setLastRequest]=useState<{request:Request;label:string}|null>(null);
 const [approvalUncertain,setApprovalUncertain]=useState(false);
 const [readContext,setReadContext]=useState<string|null>(null);
 const [threadId,setThreadId]=useState<string|null>(null),[threads,setThreads]=useState<Thread[]>([]),[historyOpen,setHistoryOpen]=useState(false);
 const [historyBusy,setHistoryBusy]=useState(true),[historyError,setHistoryError]=useState(''),[moreThreads,setMoreThreads]=useState(false);
 const [moreTurns,setMoreTurns]=useState(false),[oldest,setOldest]=useState<number|null>(null),[restoredContext,setRestoredContext]=useState(false);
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
 useEffect(()=>{
  if(skipScroll.current){skipScroll.current=false;return;}
  if(turns.length)latest.current?.scrollIntoView({block:'nearest'});
 },[turns,busy]);
 useEffect(()=>{
  if(guided)guidedInput.current?.focus();
 },[guided]);
 useEffect(()=>{
  const d=dialog.current;
  if(!d)return;
  if(confirming&&!d.open)d.showModal();
  else if(!confirming&&d.open)d.close();
 },[confirming]);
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
 function showHistory(data:{thread:Thread;turns:HistoryRow[];more:boolean;hasContext:boolean},older=false){
  const rows=data.turns;
  if(older)skipScroll.current=true;
  setTurns(prev=>older?[...historyTurns(rows),...prev]:historyTurns(rows));
  setMoreTurns(data.more);setOldest(rows.length?rows[0].id:null);
  if(!older){setThreadId(data.thread.id);setRestoredContext(data.hasContext);}
 }
 useEffect(()=>{
  let alive=true;lock.current=true;
  (async()=>{try{
   const data=await askRaw({action:'history-list',offset:0});
   if(!alive)return;setThreads(data.threads);setMoreThreads(Boolean(data.more));
   if(data.threads.length){
    const thread=await askRaw({action:'history-open',threadId:data.threads[0].id});
    if(alive)showHistory(thread);
   }
  }catch{if(alive)setHistoryError('History unavailable. New replies may not be saved.');}
  finally{if(alive){lock.current=false;setHistoryBusy(false);}}})();
  return()=>{alive=false;lock.current=false;};
 // The Copilot component is keyed by workspace and signed-in user.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[businessId]);
 async function ask(payload:object){
  const data=await askRaw({...payload,history:true,threadId});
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
   if(!older){clearConversation();setHistoryOpen(false);}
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
 async function run(request:Request,label:string){
  if(lock.current||!mayDiscard())return;
  lock.current=true;setBusy('preview');setError('');setPreview(null);setReadContext(null);setSelected([]);setResults([]);setApprovalUncertain(false);setGuided(false);
  setLastRequest({request,label});setTurns(prev=>[...prev,{role:'admin',text:label}]);if(request.action==='preview')setCommand('');
  try{
   const data=await ask(request) as Preview;
   setTurns(prev=>[...prev,{role:'assistant',preview:data}]);setPreview(data);setNow(Date.now());setStockContext(data.stockContext===true);setReadContext(typeof data.readContext==='string'?data.readContext:null);
  }catch(e){
   setError(e instanceof Error?e.message:'Request failed.');
  }finally{lock.current=false;setBusy(null);}
 }
 function quick(action:'scan'|'stock-notices'){
  const label=action==='scan'?tr('Find confirmed stock-out orders','স্টক শেষ হওয়া অর্ডার খুঁজুন'):tr('Prepare stock-out messages','স্টক শেষের মেসেজ তৈরি করুন');
  void run({action,language:noticeLanguage},label);
 }
 function clearConversation(){
  setRestoredContext(false);setMoreTurns(false);setOldest(null);
  setTurns([]);setPreview(null);setReadContext(null);setSelected([]);setResults([]);setError('');setCommand('');setStockContext(false);setGuided(false);setIdentifier('');setMessage('');setLastRequest(null);setApprovalUncertain(false);composer.current?.focus();
 }
 function reset(){
  if(lock.current||!mayDiscard())return;
  clearConversation();setReadContext(null);setThreadId(null);setHistoryOpen(false);
 }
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
 const quickActions=[
  {icon:ListOrdered,label:tr('Order count','অর্ডারের সংখ্যা'),detail:tr('See total orders','মোট অর্ডার দেখুন'),fn:()=>{const command=tr('How many orders are there?','কয়টা order আছে?');void run({action:'preview',command,stockContext:false},command);}},
  {icon:PackageSearch,label:tr('Find stock-outs','স্টক শেষের অর্ডার'),detail:tr('Find confirmed orders with no stock','কোন অর্ডারের পণ্য শেষ, দেখুন'),fn:()=>quick('scan')},
  {icon:MessageSquare,label:tr('Message a customer','কাস্টমারকে মেসেজ'),detail:tr('Use a phone or order number','ফোন বা অর্ডার নম্বর দিয়ে'),fn:()=>setGuided(v=>!v)},
  {icon:Send,label:tr('Notify stock-outs','স্টক শেষের নোটিফিকেশন'),detail:tr('Prepare notices for review','একাধিক কাস্টমারের খসড়া তৈরি'),fn:()=>quick('stock-notices')}
 ];
 return <section lang={language} className="copilot-section mx-auto flex w-full max-w-5xl min-h-0 min-w-0 flex-1 flex-col gap-2 md:gap-3">
  <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-0.5">
   <div className="flex min-w-0 items-center gap-2"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand/10 text-brand sm:h-10 sm:w-10"><ShieldCheck size={19}/></span><div className="min-w-0"><p className="text-xs font-semibold text-ink sm:text-sm">{tr('Business assistant','ব্যবসার সহকারী')}</p><p className="hidden text-xs text-subtle sm:block">{tr('Owner, Admin and Moderator','Owner, Admin ও Moderator')}</p></div></div>
   <div className="flex flex-wrap items-center gap-2"><button type="button" className={secondary} onClick={()=>setLanguage(v=>v==='bn'?'en':'bn')} aria-label={tr('Switch to Bangla','Switch to English')}><Globe size={16}/>{tr('বাংলা','English')}</button><button type="button" className={secondary} disabled={Boolean(busy)||historyBusy} onClick={()=>setHistoryOpen(v=>!v)}><Clock3 size={16}/>{tr('History','হিস্টোরি')}</button><button type="button" className={secondary} disabled={Boolean(busy)||historyBusy} onClick={reset}><Plus size={18}/>{tr('New chat','নতুন চ্যাট')}</button></div>
  </div>
  {historyOpen&&<div className={panel+' shrink-0 space-y-2 p-3'}>
   <p className="text-sm font-bold">{tr('Business chat history','ব্যবসার চ্যাট হিস্টোরি')}</p>
   <p className="text-xs text-subtle">{tr('Shared only with authorized staff in this business.','শুধু এই ব্যবসার অনুমোদিত সদস্যরা দেখতে পারবেন।')}</p>
   <div className="max-h-48 space-y-1 overflow-y-auto">
    {threads.map(t=><button type="button" key={t.id} disabled={Boolean(busy)||historyBusy} onClick={()=>void openHistory(t.id)} className={'block w-full rounded-lg px-3 py-2 text-left text-sm break-words '+(t.id===threadId?'bg-brand/10 text-brand':'hover:bg-canvas text-ink')}>{t.title}<span className="block text-xs text-subtle">{new Date(t.updated_at).toLocaleString(language==='bn'?'bn-BD':'en-US')}</span></button>)}
    {!threads.length&&<p className="text-sm text-subtle">{tr('No saved chats yet.','এখনো কোনো চ্যাট সংরক্ষিত নেই।')}</p>}
   </div>
   {moreThreads&&<button type="button" className={secondary} disabled={historyBusy||Boolean(busy)} onClick={()=>void loadMoreThreads()}>{tr('More chats','আরও চ্যাট')}</button>}
  </div>}
  {historyBusy&&<p role="status" className="flex items-center gap-2 px-2 text-xs text-subtle"><LoaderCircle size={15} className="animate-spin"/>{tr('Loading chat history…','চ্যাট হিস্টোরি লোড হচ্ছে…')}</p>}
  {historyError&&<p role="alert" className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">{tr(historyError,'চ্যাট হিস্টোরি সংরক্ষণ বা লোড করা যায়নি। এই আলোচনা সংরক্ষিত নাও থাকতে পারে।')}</p>}
  <div className="copilot-scroll min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto px-0.5 pb-2 sm:space-y-4 md:px-1">
   <div className={panel+' p-3 sm:p-4'}>
    {!turns.length&&!guided&&<><h4 className="text-xl font-bold leading-snug text-ink">{tr('What can I help you with?','আজ কী করতে চান?')}</h4><p className="mt-1.5 text-sm leading-6 text-subtle">{tr('Ask in Bangla or English, or choose a task. Messages require your approval.','বাংলা বা ইংরেজিতে নির্দেশ দিন, অথবা একটি কাজ বেছে নিন। মেসেজ পাঠাতে আপনার অনুমতি লাগবে।')}</p></>}
    <div className={'grid gap-2 sm:grid-cols-2 xl:grid-cols-4 '+(!turns.length&&!guided?'mt-4':'')}>
     {quickActions.map(({icon:Icon,label,detail,fn})=><button key={label} type="button" disabled={Boolean(busy)} onClick={fn} className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-xl border border-line bg-canvas px-3 py-2.5 sm:min-h-14 sm:p-3 text-left hover:border-brand hover:bg-brand/5"><Icon size={20} className="shrink-0 text-brand"/><span className="min-w-0 flex-1"><span className="block text-sm font-bold leading-5 text-ink">{label}</span>{!turns.length&&<span className="mt-1 hidden text-xs leading-5 text-subtle sm:block">{detail}</span>}</span><ArrowRight size={15} className="hidden shrink-0 text-subtle lg:block"/></button>)}
    </div>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-subtle"><label htmlFor="notice-language">{tr('Stock-out message language','স্টক শেষের মেসেজের ভাষা')}</label><select id="notice-language" value={noticeLanguage} disabled={Boolean(busy)} onChange={e=>setNoticeLanguage(e.target.value==='en'?'en':'bn')} className="min-h-11 rounded-xl border border-line bg-panel px-3 py-2 text-sm font-semibold text-ink"><option value="bn">বাংলা</option><option value="en">English</option></select></div>
    {guided&&<form className="mt-4 space-y-3 border-t border-line pt-4" onSubmit={e=>{e.preventDefault();void run({action:'message-preview',identifier,text:message},tr('Message customer ','কাস্টমারকে মেসেজ: ')+identifier+'\n'+message);}}>
     <div className="flex items-center justify-between gap-2"><h4 className="font-bold">{tr('Create a customer message','কাস্টমারের মেসেজ তৈরি করুন')}</h4><button type="button" aria-label={tr('Close message form','মেসেজ ফর্ম বন্ধ করুন')} className={secondary} onClick={()=>setGuided(false)}><X size={17}/></button></div>
     <label className="block text-sm font-semibold">{tr('Phone or order number','ফোন বা অর্ডার নম্বর')}<input ref={guidedInput} required maxLength={40} value={identifier} onChange={e=>setIdentifier(e.target.value)} placeholder={tr('e.g. 01XXXXXXXXX or #123456','যেমন 01XXXXXXXXX বা #123456')} className={field+' mt-1.5'}/></label>
     <label className="block text-sm font-semibold">{tr('What should the customer hear?','কাস্টমারকে কী বলতে চান?')}<textarea required maxLength={2000} rows={3} value={message} onChange={e=>setMessage(e.target.value)} placeholder={tr('Write the message here…','এখানে মেসেজ লিখুন…')} className={field+' mt-1.5 resize-y'}/></label>
     <p className="text-xs leading-5 text-subtle">{tr('Your exact message is kept. No AI model is needed for this task.','আপনার লেখা মেসেজ অপরিবর্তিত থাকবে। এই কাজের জন্য AI মডেল প্রয়োজন নেই।')}</p>
     <button type="submit" disabled={Boolean(busy)||!identifier.trim()||!message.trim()} className={primary+' w-full sm:w-auto'}>{tr('Find customer & preview','কাস্টমার খুঁজে প্রিভিউ দেখুন')}<ArrowRight size={17}/></button>
    </form>}
    <CopilotBusinessTools language={language} busy={Boolean(busy)} onRun={(input,label)=>void run({action:'business-task',input},label)}/>
   </div>
   <div role="log" aria-live="polite" aria-label={tr('Chat history','চ্যাটের ইতিহাস')} className="space-y-3">
    {moreTurns&&threadId&&<button type="button" className={secondary+' w-full'} disabled={historyBusy||Boolean(busy)} onClick={()=>void openHistory(threadId,true)}>{tr('Load earlier messages','পুরোনো মেসেজ দেখুন')}</button>}
    {turns.map((t,i)=><div key={i} ref={i===turns.length-1?latest:undefined} className={'flex min-w-0 gap-2 '+(t.role==='admin'?'justify-end':'items-start')}>
     {t.role==='assistant'&&<span className="mt-1 hidden h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand/10 text-brand sm:grid"><Bot size={17}/></span>}
     <div className={'min-w-0 max-w-[96%] rounded-2xl px-4 py-3 text-sm leading-6 sm:max-w-[88%] '+(t.role==='admin'?'bg-brand text-white dark:text-slate-950':'border border-line bg-panel text-ink')}>
      <p className="mb-1 text-xs font-bold opacity-80">{t.role==='admin'?(t.historical&&!t.own?tr('Team member','টিম সদস্য'):tr('You','আপনি')):'AI Copilot'}</p>
      {t.role==='admin'?<p className="whitespace-pre-wrap break-words">{t.text}</p>:'preview' in t?<><p className="whitespace-pre-wrap break-words">{summaryText(t.preview)}</p>{Boolean(t.preview.items?.length)&&<BusinessItems items={t.preview.items!}/>} {t.preview.summary&&scanDetails(t.preview.summary)}{t.preview.kind==='order-count'&&<div className="mt-3 flex flex-wrap items-center gap-2"><span className="flex items-center gap-1.5 text-xs text-subtle"><ShieldCheck size={14} className="text-brand"/>{tr('Workspace data · read-only','Workspace-এর তথ্য · শুধু পড়া')}</span><button type="button" className={secondary} onClick={onOpenOrders}>{tr('View Orders','Orders দেখুন')}<ArrowRight size={16}/></button></div>}</>:<><p>{tr(number(t.results.filter(accepted).length)+' request(s) accepted or already in outbox.',number(t.results.filter(accepted).length)+'টি মেসেজের অনুরোধ গ্রহণ করা হয়েছে বা Outbox-এ আছে।')}</p>{t.results.some(r=>!accepted(r))&&<p>{tr('Some requests need review.','কিছু মেসেজের অনুরোধ যাচাই করতে হবে।')}</p>}<p className="mt-1 text-subtle">{tr('Check Inbox to verify actual delivery.','বাস্তবে মেসেজ পৌঁছেছে কি না Inbox-এ দেখুন।')}</p></>}
     </div>
    </div>)}
    {busy==='preview'&&<div role="status" className="flex items-center gap-2 px-3 py-2 text-sm text-subtle"><LoaderCircle size={18} className="animate-spin text-brand"/>{tr('Checking your request…','আপনার নির্দেশ যাচাই করা হচ্ছে…')}</div>}
   </div>
   {preview?.businessApproval&&<div className={panel+' space-y-3 p-3 sm:p-4'}>
    <h4 className="font-bold">{tr('Review business change','ব্যবসার পরিবর্তন যাচাই করুন')}</h4>
    <p className="text-xs text-subtle break-all">{preview.businessApproval.id}</p>
    {preview.businessApproval.before.length>0&&<div><p className="font-semibold text-sm">{tr('Before','আগের তথ্য')}</p><BusinessItems items={preview.businessApproval.before}/></div>}
    <div><p className="font-semibold text-sm">{tr('After approval','অনুমোদনের পর')}</p>{preview.businessApproval.task==='knowledge-delete'?<p className="text-rose-500">{tr('Permanently delete article','আর্টিকেল স্থায়ীভাবে মুছে ফেলুন')}</p>:<BusinessItems items={preview.businessApproval.after}/>}</div>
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
     {t.text&&<div className="rounded-lg border border-line bg-panel p-3"><div className="mb-1 flex flex-wrap items-center justify-between gap-1"><p className="text-xs font-semibold text-subtle">{tr('Message preview','মেসেজের প্রিভিউ')}</p>{preview?.kind==='message'&&t.token&&!result&&!approvalUncertain&&<button type="button" className="min-h-11 text-sm font-semibold text-brand hover:underline" disabled={Boolean(busy)} onClick={()=>{setIdentifier(t.id);setMessage(t.text);setGuided(true);guidedInput.current?.focus();}}>{tr('Edit draft','মেসেজ সম্পাদনা')}</button>}</div><p className="whitespace-pre-wrap break-words text-sm leading-6">{t.text}</p></div>}
     {t.blocked||selectable&&!t.token?<p className="flex items-start gap-2 text-sm text-amber-800 dark:text-amber-200"><AlertCircle size={16} className="mt-0.5 shrink-0"/>{blockedReason(t)}</p>:null}
     {result&&<div className={'flex items-start gap-2 text-sm font-semibold '+(accepted(result)?'text-emerald-700 dark:text-emerald-300':'text-amber-800 dark:text-amber-200')}>{accepted(result)?<CheckCircle2 size={18} className="shrink-0"/>:<AlertCircle size={18} className="shrink-0"/>}<span>{status(result)}{result.error&&<details className="mt-1 text-xs font-normal"><summary>{tr('Details','বিস্তারিত')}</summary>{result.error}</details>}</span></div>}
    </div>})}
    </div>
    {eligible.length>0&&!approvalUncertain&&<div className="space-y-2 border-t border-line pt-3"><div className="flex flex-wrap items-center justify-between gap-2 text-xs text-subtle"><p>{number(chosen.length)} {tr('selected','জন নির্বাচিত')}</p>{Number.isFinite(expires)&&<p className="flex items-center gap-1"><Clock3 size={14}/>{tr('Preview valid for about ','প্রিভিউর মেয়াদ প্রায় ')}{number(Math.max(1,Math.ceil((expires-now)/60000)))} {tr('min','মিনিট')}</p>}</div><button type="button" className={primary+' w-full'} disabled={Boolean(busy)||chosen.length===0||chosen.length!==selected.length} onClick={()=>setConfirming(true)}><Check size={18}/>{tr('Review & approve','যাচাই ও অনুমোদন করুন')} ({number(chosen.length)})</button><p className="text-xs leading-5 text-subtle">{tr('Nothing is sent without your approval. Check that the orders are not already fulfilled.','আপনার অনুমতি ছাড়া কিছু পাঠানো হবে না। অর্ডারগুলো আগে ডেলিভারি হয়েছে কি না দেখে নিন।')}</p></div>}
    {expired&&<div className="space-y-2 rounded-xl bg-amber-500/10 p-3 text-sm"><p>{tr('This preview has expired. Create a fresh preview after checking Inbox if you already attempted to approve.','এই প্রিভিউর মেয়াদ শেষ। আগে পাঠানোর চেষ্টা করে থাকলে Inbox দেখে নতুন প্রিভিউ তৈরি করুন।')}</p>{lastRequest&&!approvalUncertain&&<button type="button" className={secondary} disabled={Boolean(busy)} onClick={()=>void run(lastRequest.request,lastRequest.label)}>{tr('Refresh preview','নতুন প্রিভিউ তৈরি করুন')}</button>}</div>}
    {(results.length>0||approvalUncertain)&&<button type="button" className={secondary+' w-full sm:w-auto'} onClick={onOpenInbox}><MessageSquare size={16}/>{tr('Open Inbox to check delivery','ডেলিভারি দেখতে Inbox খুলুন')}<ArrowRight size={16}/></button>}
   </div>}
   {error&&<div role="alert" className={panel+' space-y-2 p-3 sm:p-4'}><p className="flex items-start gap-2 text-sm font-semibold text-rose-700 dark:text-rose-300"><AlertCircle size={18} className="shrink-0"/>{errorText()}</p>{language==='bn'&&<details className="text-xs text-subtle"><summary>{tr('Details','বিস্তারিত')}</summary>{error}</details>}{approvalUncertain?<p className="text-sm text-subtle">{tr('Do not create another message until you check Inbox; the previous request may already be queued.','আগের মেসেজ পাঠানোর তালিকায় থাকতে পারে। Inbox না দেখে আবার মেসেজ তৈরি করবেন না।')}</p>:lastRequest&&<button type="button" className={secondary} disabled={Boolean(busy)} onClick={()=>void run(lastRequest.request,lastRequest.label)}>{tr('Try again','আবার চেষ্টা করুন')}</button>}</div>}
  </div>
  <form className={panel+' copilot-composer shrink-0 p-3 sm:p-4 shadow-soft'} onSubmit={e=>{e.preventDefault();if(command.trim())void run({action:'preview',command,stockContext,readContext},command);}}>
   <div className="mb-1 flex flex-wrap items-center justify-between gap-1"><label htmlFor="copilot-command" className="block text-sm font-bold">{tr('Ask AI Copilot','AI-কে নির্দেশ দিন')}</label>
   {!turns.length&&!guided&&<button type="button" className="flex min-h-11 items-center gap-1.5 text-left text-xs font-semibold text-brand hover:underline sm:text-sm" disabled={Boolean(busy)} onClick={()=>{setCommand(tr('Tell customer #ORDER_NUMBER: Sorry, your product is out of stock.','#অর্ডার_নম্বর-এর কাস্টমারকে বলো: দুঃখিত, আপনার প্রোডাক্ট শেষ হয়ে গেছে।'));composer.current?.focus();}}><Plus size={16} className="shrink-0"/>{tr('Use example','উদাহরণ দেখুন')}</button>}</div>
   <div className="mb-2 flex flex-wrap gap-1.5" aria-label={tr('Suggested read-only questions','শুধু তথ্য দেখার উদাহরণ')}>
    {[tr('How many confirmed orders today?','আজকের কনফার্ম অর্ডার কয়টা?'),tr('Business overview','ব্যবসার অবস্থা কেমন?'),tr('Last 7 days sales report','গত ৭ দিনের সেলস রিপোর্ট')].map(example=><button key={example} type="button" disabled={Boolean(busy)} className="rounded-full border border-line bg-canvas px-2.5 py-1.5 text-xs leading-4 text-subtle hover:border-brand hover:text-brand disabled:opacity-50" onClick={()=>{setCommand(example);composer.current?.focus();}}>{example}</button>)}
   </div>
   {(readContext||restoredContext)&&<p role="status" className="mb-2 flex items-center gap-1.5 text-xs text-brand"><CheckCircle2 size={14}/>{tr('You can follow up on the previous verified answer, e.g. “Yesterday?”.','আগের যাচাইকৃত উত্তরের ভিত্তিতে ফলো-আপ করতে পারেন, যেমন “গতকাল?”।')}</p>}
   <textarea ref={composer} id="copilot-command" aria-label={tr('Admin command','AI-কে নির্দেশ দিন')} maxLength={1600} rows={2} value={command} onChange={e=>setCommand(e.target.value)} placeholder={tr('e.g. Orders today, business overview, or message a customer…','যেমন: আজ কয়টা অর্ডার, ব্যবসার সারাংশ, বা কাস্টমারকে মেসেজ…')} className={field+' resize-y'} disabled={Boolean(busy)||historyBusy}/>
   <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between"><p className="flex max-w-md items-start gap-1.5 text-xs leading-5 text-subtle"><ShieldCheck size={16} className="mt-0.5 shrink-0 text-brand"/>{tr('Commands may be processed by your AI provider. Never enter passwords or API keys.','নির্দেশ AI প্রোভাইডারের কাছে যেতে পারে। পাসওয়ার্ড বা API key লিখবেন না।')}</p><button type="submit" className={primary+' shrink-0 sm:min-w-36'} disabled={Boolean(busy)||historyBusy||!command.trim()}>{busy?<LoaderCircle size={17} className="animate-spin"/>:<Send size={17}/>} {busy?tr('Working…','কাজ চলছে…'):tr('Ask Copilot','নির্দেশ দিন')}</button></div>
  </form>
  <dialog ref={dialog} aria-labelledby="copilot-confirm-title" onCancel={e=>{e.preventDefault();setConfirming(false);}} className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-line bg-panel p-0 text-ink shadow-2xl backdrop:bg-black/60">
   {confirming&&<div className="space-y-4 p-4 sm:p-6"><div className="flex items-start gap-3"><span className="rounded-xl bg-brand/10 p-2.5 text-brand"><ShieldCheck size={24}/></span><div><h4 id="copilot-confirm-title" className="text-lg font-bold">{tr('Confirm selected messages','নির্বাচিত মেসেজ নিশ্চিত করুন')}</h4><p className="mt-1 text-sm text-subtle">{number(chosen.length)} {tr('selected conversation(s)','টি নির্বাচিত চ্যাট')}</p></div></div>
    <div className="max-h-[40dvh] space-y-2 overflow-y-auto rounded-xl border border-line bg-canvas p-3">{chosen.map(t=><div key={t.id} className="border-b border-line pb-2 last:border-0 last:pb-0"><p className="break-words text-sm font-bold">{t.name} · {t.channel}</p><p className="break-all text-xs text-subtle">{t.recipient}</p><p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6">{t.text}</p></div>)}</div>
    <p className="text-sm leading-6 text-subtle">{tr('This will queue the exact messages above. A manual reply may pause customer AI and assign the chat to you. Queueing is not proof of delivery.','ওপরের মেসেজগুলো পাঠানোর তালিকায় যোগ হবে। এতে কাস্টমার AI সাময়িক বন্ধ হতে পারে এবং চ্যাট আপনার দায়িত্বে আসতে পারে। তালিকায় যোগ হওয়া মানেই ডেলিভারি নয়।')}</p>
    <div className="grid gap-2 sm:grid-cols-2"><button type="button" autoFocus className={secondary} onClick={()=>setConfirming(false)}>{tr('Cancel','বাতিল')}</button><button type="button" className={primary} disabled={Boolean(busy)||!chosen.length||chosen.length!==selected.length} onClick={()=>void approve()}><Send size={16}/>{tr('Approve & queue','অনুমোদন করে পাঠান')}</button></div></div>}
  </dialog>
 </section>;
}
