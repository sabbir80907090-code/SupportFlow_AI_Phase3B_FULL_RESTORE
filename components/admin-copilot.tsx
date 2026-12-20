'use client';
import {useRef,useState} from 'react';
import {Bot,Send,ShieldCheck,LoaderCircle,AlertTriangle} from 'lucide-react';
import {getSupabase} from '@/lib/supabase';
type Target={id:string;name:string;recipient:string;channel:string;label?:string;text:string;blocked:string|null;token:string|null};
type Result={id:string;status:string;error?:string;outboxId?:string};
type Turn={role:'admin'|'assistant';text:string};
const samples=['Find confirmed orders with out-of-stock products','এই #1000000 নম্বর অর্ডারের কাস্টমারকে বলো: দুঃখিত, আপনার প্রোডাক্টটি শেষ হয়ে গেছে।'];
export function AdminCopilot({businessId}:{businessId:string}){
 const [turns,setTurns]=useState<Turn[]>([]),[command,setCommand]=useState(''),[targets,setTargets]=useState<Target[]>([]);
 const [selected,setSelected]=useState<string[]>([]),[single,setSingle]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[results,setResults]=useState<Result[]>([]);
 const lock=useRef(false);
 const [stockContext,setStockContext]=useState(false);
 async function ask(payload:object){
  const sb=getSupabase();if(!sb)throw Error('Workspace unavailable.');
  const {data:{session}}=await sb.auth.getSession();if(!session)throw Error('Sign in again.');
  const res=await fetch('/api/copilot',{method:'POST',headers:{'content-type':'application/json',Authorization:'Bearer '+session.access_token,'x-business-id':businessId},body:JSON.stringify(payload)});
  const data=await res.json().catch(()=>null);
  if(!res.ok||!data)throw Error(data?.error??'Request failed. Check Inbox before retrying.');
  return data;
 }
 async function run(text:string,action:'preview'|'scan'|'stock-notices'='preview'){
  if(lock.current||!text.trim())return;
  lock.current=true;setBusy(true);setError('');setTargets([]);setSelected([]);setResults([]);
  setTurns(prev=>[...prev,{role:'admin',text}]);setCommand('');
  try{
   const data=await ask({action,command:text,stockContext});
   setTurns(prev=>[...prev,{role:'assistant',text:data.reply}]);setTargets(data.targets??[]);setSingle(data.single===true);setStockContext(data.stockContext===true);
  }catch(e){setError(e instanceof Error?e.message:'Request failed.')}finally{lock.current=false;setBusy(false)}
 }
 function toggle(id:string){setSelected(prev=>prev.includes(id)?prev.filter(x=>x!==id):single?[id]:[...prev,id]);}
 async function approve(){
  if(lock.current||!selected.length)return;
  const tokens=targets.filter(t=>selected.includes(t.id)&&t.token).map(t=>t.token);
  if(!tokens.length||!window.confirm('Queue '+tokens.length+' selected message(s)? This manual reply can pause customer AI and assign the conversation to you.'))return;
  lock.current=true;setBusy(true);setError('');
  try{
   const data=await ask({action:'approve',tokens});
   setResults(data.results??[]);setSelected([]);
   const queued=(data.results??[]).filter((r:Result)=>['queued','claimed','sent'].includes(r.status)).length;
   setTurns(prev=>[...prev,{role:'assistant',text:queued+' message request(s) accepted or already in outbox. Check Inbox to verify actual delivery. Other results require review.'}]);
  }catch(e){setError(e instanceof Error?e.message:'Queueing unconfirmed. Check Inbox before retrying.')}finally{lock.current=false;setBusy(false)}
 }
 return <section className="mx-auto max-w-4xl space-y-4">
  <div className="rounded-2xl border border-line bg-panel p-4 sm:p-6">
   <div className="flex items-center gap-3"><span className="rounded-xl bg-brand/10 p-3 text-brand"><Bot size={26}/></span><div><h4 className="text-lg font-bold text-ink">Your business AI assistant</h4><p className="text-sm text-subtle">Private to workspace owners and admins</p></div></div>
   <p className="mt-3 text-sm text-subtle">Ask in Bangla or English. Find confirmed stock-out orders or prepare a message for a specific customer. Nothing is sent until you approve the exact recipient and message.</p>
   <div className="mt-4 flex flex-wrap gap-2"><button className="rounded-xl border border-line px-3 py-2 text-sm hover:border-brand" disabled={busy} onClick={()=>void run('Find confirmed stock-out orders','scan')}>Find stock-out orders</button><button className="rounded-xl border border-line px-3 py-2 text-sm hover:border-brand" disabled={busy} onClick={()=>void run('Prepare stock-out notifications','stock-notices')}>Prepare stock-out notifications</button></div>
   {!turns.length&&<div className="mt-4 space-y-2">{samples.map(s=><button key={s} disabled={busy} className="block w-full rounded-xl bg-canvas p-3 text-left text-sm text-ink hover:text-brand" onClick={()=>setCommand(s)}>{s}</button>)}</div>}
  </div>
  <div role="log" aria-live="polite" className="space-y-3">{turns.map((t,i)=><div key={i} className={'flex '+(t.role==='admin'?'justify-end':'justify-start')}><div className={'max-w-[95%] whitespace-pre-wrap break-words rounded-2xl p-4 text-sm '+(t.role==='admin'?'bg-brand text-white':'border border-line bg-panel text-ink')}><p className="mb-1 text-xs font-semibold opacity-80">{t.role==='admin'?'You':'AI Copilot'}</p>{t.text}</div></div>)}</div>
  {targets.length>0&&<div className="space-y-3 rounded-2xl border border-line bg-panel p-4 sm:p-5"><h4 className="font-bold text-ink">Review recipients ({targets.length})</h4><p className="text-xs text-subtle">{single?'If multiple conversations match, choose exactly one.':'Select only customers you intend to contact. Confirmed order does not prove it is undelivered.'} Approval expires after 10 minutes.</p>
   {targets.map(t=>{const result=results.find(r=>r.id===t.id);return <div key={t.id} className="space-y-2 rounded-xl border border-line p-3"><label className="flex items-start gap-3"><input type={single?'radio':'checkbox'} name="copilot-recipient" checked={selected.includes(t.id)} disabled={busy||!t.token||Boolean(result)} onChange={()=>toggle(t.id)} className="mt-1"/><span className="min-w-0 flex-1"><strong className="block break-words">{t.name}</strong><span className="block break-all text-xs text-subtle">{t.channel} · {t.recipient}</span>{t.label&&<span className="block break-words text-sm text-brand">{t.label}</span>}</span></label>
   {t.text&&<p className="whitespace-pre-wrap break-words rounded-lg bg-canvas p-3 text-sm">{t.text}</p>}
   {t.blocked&&<p className="text-xs text-amber-600">{t.blocked}</p>}
   {!t.token&&!t.blocked&&<p className="text-xs text-subtle">No sendable message preview.</p>}
   {result&&<p role="status" className="text-sm font-semibold">{result.status==='needs_check'?'Needs review: '+result.error:result.status==='sent'?'Sent (outbox confirmed)':result.status==='needs_review'?'Delivery needs review':result.status==='claimed'?'Sending…':'Queued — not yet delivered'}</p>}</div>})}
   {targets.some(t=>t.token)&&<button className="min-h-11 w-full rounded-xl bg-brand px-4 py-3 font-semibold text-white disabled:opacity-50" disabled={busy||selected.length===0} onClick={()=>void approve()}>Approve & queue {selected.length} message(s)</button>}
  </div>}
  {error&&<p role="alert" className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-panel p-3 text-sm text-rose-500"><AlertTriangle size={18}/>{error}</p>}
  <form className="rounded-2xl border border-line bg-panel p-3 sm:p-4" onSubmit={e=>{e.preventDefault();void run(command)}}><label className="sr-only" htmlFor="copilot-command">Admin command</label><textarea id="copilot-command" maxLength={1600} rows={3} value={command} onChange={e=>setCommand(e.target.value)} placeholder="AI-কে নির্দেশ দিন…" className="w-full resize-y rounded-xl border border-line bg-canvas p-3 text-sm text-ink outline-none focus:border-brand" disabled={busy}/><div className="mt-2 flex flex-wrap items-center justify-between gap-2"><p className="flex max-w-sm items-start gap-2 text-xs text-subtle"><ShieldCheck size={16} className="shrink-0"/>Commands may be processed by your configured AI provider. Don't enter credentials.</p><button type="submit" className="flex min-h-11 items-center gap-2 rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={busy||!command.trim()}>{busy?<LoaderCircle size={16} className="animate-spin"/>:<Send size={16}/>} {busy?'Working…':'Ask Copilot'}</button></div></form>
 </section>
}
