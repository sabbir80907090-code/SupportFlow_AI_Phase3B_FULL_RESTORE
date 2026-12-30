'use client';
import {useEffect,useState} from 'react';
import {Bot,ChevronDown,MessageSquareText} from 'lucide-react';
import {getSupabase} from '@/lib/supabase';

export function SupportAiSettings({businessId,canEdit}:{businessId:string;canEdit:boolean}){
 const [prompt,setPrompt]=useState(''),[savedPrompt,setSavedPrompt]=useState(''),[promptSaving,setPromptSaving]=useState(false);
 const [enabled,setEnabled]=useState(false),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false);
 const [loadError,setLoadError]=useState(''),[attempt,setAttempt]=useState(0);
 const [error,setError]=useState(''),[notice,setNotice]=useState('');
 const [promptError,setPromptError]=useState(''),[promptNotice,setPromptNotice]=useState('');

 useEffect(()=>{
  let live=true;
  setLoading(true);setLoadError('');
  async function load(){
   try{
    const db=getSupabase();if(!db)throw Error('Sign in required');
    const {data,error}=await db.from('support_ai_settings').select('enabled,system_prompt').eq('business_id',businessId).maybeSingle();
    if(error)throw error;
    if(live){setEnabled(Boolean(data?.enabled));setPrompt(data?.system_prompt??'');setSavedPrompt(data?.system_prompt??'');}
   }catch(e){if(live)setLoadError(e instanceof Error?e.message:'Unable to load AI settings');}
   finally{if(live)setLoading(false);}
  }
  void load();return()=>{live=false};
 },[businessId,attempt]);
 async function save(){
  const db=getSupabase();if(!db||saving||promptSaving||loading||loadError||!canEdit)return;
  setSaving(true);setError('');setNotice('');const next=!enabled;
  try{
   const {error}=await db.from('support_ai_settings').upsert({business_id:businessId,enabled:next,updated_at:new Date().toISOString()},{onConflict:'business_id'});
   if(error)throw error;
   setEnabled(next);setNotice(next?'AI preference saved. Automatic replies require an active server worker.':'Automatic replies turned off.');
  }catch(e){setError(e instanceof Error?e.message:'Could not save reply settings');}
  finally{setSaving(false);}
 }
 async function savePrompt(){
  const db=getSupabase();if(!db||!canEdit||promptSaving||saving||loading||loadError||prompt.length>8000)return;
  setPromptSaving(true);setPromptError('');setPromptNotice('');
  try{
   const next=prompt.trim();
   const {error}=await db.from('support_ai_settings').upsert({business_id:businessId,system_prompt:next,updated_at:new Date().toISOString()},{onConflict:'business_id'});
   if(error)throw error;
   setPrompt(next);setSavedPrompt(next);setPromptNotice(next?'Instructions saved.':'Default instructions restored.');
  }catch(e){setPromptError(e instanceof Error?e.message:'Could not save instructions');}
  finally{setPromptSaving(false);}
 }
 const locked=!canEdit||loading||!!loadError||saving||promptSaving;
 const status=loading?'Checking…':loadError?'Unavailable':enabled?'On':'Off';
 return <section aria-label="Customer replies" className="overflow-hidden rounded-2xl border border-line bg-panel shadow-soft">
  <div className="p-4 sm:p-5">
   <div className="flex flex-wrap items-center gap-3">
    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand"><Bot size={22} aria-hidden="true"/></span>
    <div className="min-w-0 flex-1">
     <div className="flex flex-wrap items-center gap-2"><h3 className="text-lg font-bold text-ink">Automatic replies</h3><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${!loading&&!loadError&&enabled?'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400':'bg-slate-500/10 text-subtle'}`}>{status}</span></div>
     <p className="mt-1 text-sm text-subtle">Let AI answer customer messages using your business knowledge.</p>
    </div>
    <button type="button" role="switch" aria-label="Automatic AI replies" aria-checked={enabled} disabled={!canEdit||loading||!!loadError||saving||promptSaving} onClick={()=>void save()} className={`flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold disabled:opacity-50 min-[420px]:w-auto ${enabled?'border-line text-ink hover:bg-canvas':'border-brand bg-brand text-white'}`}>
     <span aria-hidden="true" className={`relative h-5 w-9 shrink-0 rounded-full ${enabled?'bg-emerald-600':'bg-black/20'}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-[left] ${enabled?'left-[18px]':'left-0.5'}`}/></span>
     {loading?'Loading…':saving?'Saving…':loadError?'Unavailable':enabled?'Turn off':'Turn on'}
    </button>
   </div>
   <p className="mt-3 text-xs leading-5 text-subtle">Replies require an active server worker. You can pause AI for individual conversations in Inbox.</p>
   {loadError&&<div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/30 p-3 text-sm"><span className="min-w-0 break-words text-rose-500">Could not load AI settings. {loadError}</span><button type="button" className="min-h-11 rounded-lg border border-line px-3 font-semibold text-ink" onClick={()=>setAttempt(n=>n+1)}>Try again</button></div>}
   {error&&<p role="alert" className="mt-3 text-sm text-rose-500">{error}</p>}
   {notice&&<p role="status" className="mt-3 text-sm text-subtle">{notice}</p>}
  </div>
  <details className="group border-t border-line">
   <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-4 sm:px-5 [&::-webkit-details-marker]:hidden">
    <span className="flex min-w-0 flex-1 items-center gap-3"><MessageSquareText size={19} className="shrink-0 text-subtle" aria-hidden="true"/><span className="min-w-0"><span className="block text-base font-bold text-ink">Business instructions</span><span className="mt-1 block text-xs text-subtle">{loading||loadError?'Choose the AI’s tone and language':savedPrompt?'Custom reply style saved':'Default reply style · customize if needed'}</span></span></span>
    <ChevronDown size={20} aria-hidden="true" className="shrink-0 text-subtle transition-transform group-open:rotate-180"/>
   </summary>
   <div className="px-4 pb-4 sm:px-5">
    <p className="text-sm leading-5 text-subtle">Tell AI how to speak to customers. Bengali, English and Banglish work. Product and order safety rules still apply.</p>
    <label htmlFor="business-ai-prompt" className="mt-4 block text-sm font-semibold text-ink">Reply instructions (optional)</label>
    <textarea id="business-ai-prompt" rows={6} maxLength={8000} disabled={locked} value={prompt} onChange={e=>{setPrompt(e.target.value);setPromptNotice('');setPromptError('')}} placeholder="Example: Reply politely in Bengali. Keep answers short and ask for delivery details when needed." className="mt-2 w-full resize-y rounded-xl border border-line bg-canvas p-3 text-sm text-ink outline-none focus:border-brand disabled:opacity-60"/>
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-subtle"><span>{prompt.length.toLocaleString()}/8,000 characters</span><span>{prompt.trim()!==savedPrompt?'Unsaved changes':'Leave blank to use defaults'}</span></div>
    <div className="mt-3 flex flex-wrap gap-2 sm:justify-end">
     <button type="button" disabled={locked||!prompt} onClick={()=>{setPrompt('');setPromptNotice('');setPromptError('')}} className="min-h-11 rounded-xl border border-line px-4 text-sm text-ink disabled:opacity-50">Clear</button>
     <button type="button" disabled={locked||prompt.trim()===savedPrompt} onClick={()=>void savePrompt()} className="min-h-11 flex-1 rounded-xl bg-brand px-4 text-sm font-semibold text-white disabled:opacity-50 sm:flex-none">{promptSaving?'Saving…':'Save instructions'}</button>
    </div>
    {promptError&&<p role="alert" className="mt-3 text-sm text-rose-500">{promptError}</p>}
    {promptNotice&&<p role="status" className="mt-3 text-sm text-subtle">{promptNotice}</p>}
   </div>
  </details>
 </section>;
}
