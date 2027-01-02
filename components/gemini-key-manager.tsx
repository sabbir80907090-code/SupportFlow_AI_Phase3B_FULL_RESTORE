'use client';
import {useEffect,useRef,useState} from 'react';
import {getSupabase} from '@/lib/supabase';
import {detectAiProvider,isKnownCustomKey} from '@/lib/ai-provider-detection';
import {AiModelPicker} from '@/components/ai-model-picker';
import {FormDialog} from '@/components/form-dialog';
import {ChevronDown,KeyRound,Plus} from 'lucide-react';
type Provider='gemini'|'openai'|'anthropic'|'custom';
type Key={id:string;label:string;provider:Provider;provider_name?:string|null;base_url?:string|null;model:string;key_hint:string;priority:number;enabled:boolean};
const names:Record<Provider,string>={gemini:'Google Gemini',openai:'OpenAI',anthropic:'Anthropic Claude',custom:'Custom API'};
export function GeminiKeyManager({businessId,canEdit}:{businessId:string;canEdit:boolean}){
 const [keys,setKeys]=useState<Key[]>([]),[adding,setAdding]=useState(false),[label,setLabel]=useState('Primary AI Key'),[secret,setSecret]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [customMode,setCustomMode]=useState(false),[providerName,setProviderName]=useState(''),[baseUrl,setBaseUrl]=useState('');
 const [loading,setLoading]=useState(true),[loadError,setLoadError]=useState('');
 const [modelDraft,setModelDraft]=useState<Record<string,string>>({});
 const [available,setAvailable]=useState<Record<string,string[]>>({}),[modelLoading,setModelLoading]=useState<Record<string,boolean>>({}),[modelErrors,setModelErrors]=useState<Record<string,string>>({});
 const suggestionRequest=useRef(0);
 const [suggestedModels,setSuggestedModels]=useState<string[]>([]),[newModel,setNewModel]=useState(''),[suggestLoading,setSuggestLoading]=useState(false),[suggestError,setSuggestError]=useState(''),[suggestProvider,setSuggestProvider]=useState<Provider|null>(null);
 async function request(method:string,body?:object){const db=getSupabase();if(!db)throw Error('Sign in required');const {data}=await db.auth.getSession();if(!data.session)throw Error('Sign in required');const res=await fetch('/api/ai/keys',{method,headers:{'x-business-id':businessId,authorization:'Bearer '+data.session.access_token,'content-type':'application/json'},body:body?JSON.stringify(body):undefined,cache:'no-store'});const json=await res.json();if(!res.ok)throw Error(json.error??'Request failed');return json;}
 async function load(){
  setLoading(true);setLoadError('');
  try{const result=await request('GET');setKeys(result.keys);setModelDraft(Object.fromEntries((result.keys as Key[]).map(k=>[k.id,k.model])));return true;}
  catch(e){setLoadError(e instanceof Error?e.message:'Unable to load AI accounts');return false;}
  finally{setLoading(false);}
 }
 useEffect(()=>{void load()},[businessId]);
 async function discoverSaved(id:string){setModelLoading(v=>({...v,[id]:true}));setModelErrors(v=>({...v,[id]:''}));try{const db=getSupabase();if(!db)throw Error('Sign in required');const {data}=await db.auth.getSession();if(!data.session)throw Error('Sign in required');const res=await fetch('/api/ai/keys/models',{method:'POST',headers:{'content-type':'application/json','x-business-id':businessId,authorization:'Bearer '+data.session.access_token},body:JSON.stringify({id,refresh:true}),cache:'no-store'});const result=await res.json();if(!res.ok)throw Error(result.error??'Unable to find models');setAvailable(v=>({...v,[id]:result.models}))}catch(e){setModelErrors(v=>({...v,[id]:e instanceof Error?e.message:'Unable to find models'}))}finally{setModelLoading(v=>({...v,[id]:false}))}}
 async function suggestModels(){
  const requestedKey=secret.trim(),requestedProvider=effectiveProvider;
  if(!requestedKey||suggestLoading)return;
  const run=++suggestionRequest.current;
  setSuggestLoading(true);setSuggestError('');setSuggestedModels([]);setNewModel('');setSuggestProvider(null);
  try{const db=getSupabase();if(!db)throw Error('Sign in required');const {data}=await db.auth.getSession();if(!data.session)throw Error('Sign in required');
   const response=await fetch('/api/ai/keys/suggest-models',{method:'POST',headers:{'content-type':'application/json','x-business-id':businessId,authorization:'Bearer '+data.session.access_token},body:JSON.stringify({apiKey:requestedKey,provider:requestedProvider,...(requestedProvider==='custom'?{providerName,baseUrl:baseUrl.trim()}:{})}),cache:'no-store'});
   const result=await response.json();if(!response.ok)throw Error(result.error??'Could not load models');
   if(suggestionRequest.current===run){setSuggestedModels(requestedProvider==='custom'?result.models:result.models.slice(0,4));setNewModel(result.recommended);setSuggestProvider(result.provider);}
  }catch(e){if(suggestionRequest.current===run)setSuggestError(e instanceof Error?e.message:'Could not load models')}finally{if(suggestionRequest.current===run)setSuggestLoading(false)}
 }
 async function act(method:string,body:object){if(!canEdit||busy||loading||loadError)return;setBusy(true);setError('');setNotice('');try{await request(method,body);if(method==='POST'){setSecret('');setAdding(false);setNewModel('');setSuggestedModels([]);setSuggestProvider(null);setProviderName('');setBaseUrl('');setCustomMode(false)}const refreshed=await load();setNotice((method==='POST'?'API key verified and saved.':method==='DELETE'?'API key deleted.':'Settings saved.')+(refreshed?'':' Refresh the account list before making more changes.'))}catch(e){setError(e instanceof Error?e.message:'Operation failed')}finally{setBusy(false)}}
 const activeCount=keys.filter(key=>key.enabled).length;
 const locked=!canEdit||busy||loading||!!loadError;
 const detectedProvider=detectAiProvider(secret);
 const knownCustom=!customMode&&isKnownCustomKey(secret);
 const effectiveProvider=customMode?'custom':detectedProvider??'gemini';
 const providerReady=customMode||Boolean(detectedProvider);
 const customReady=!customMode||!!providerName.trim()&&baseUrl.trim().startsWith('https://');
 function resetDiscovery(){suggestionRequest.current++;setSuggestLoading(false);setSuggestedModels([]);setNewModel('');setSuggestProvider(null);setSuggestError('');}
 function switchMode(custom:boolean){if(custom===customMode)return;resetDiscovery();setCustomMode(custom);setError('');if(!custom){setSecret('');setProviderName('');setBaseUrl('');}}
 const field='w-full rounded-xl border border-line bg-canvas p-3';
 function closeAdd(){if(busy)return;suggestionRequest.current++;setSuggestLoading(false);setAdding(false);setSecret('');setNewModel('');setSuggestedModels([]);setSuggestError('');setSuggestProvider(null);setError('');setCustomMode(false);setProviderName('');setBaseUrl('')}
 return <section className="rounded-2xl border border-line bg-panel p-4 shadow-soft sm:p-5">
 <div className="flex flex-wrap items-center justify-between gap-3">
  <div className="min-w-0 flex-1"><h3 className="text-lg font-bold text-ink">Connected AI accounts</h3><p className="mt-1 text-sm text-subtle">{loading?'Loading accounts…':loadError?'Account status unavailable':`${activeCount} active · ${keys.length} connected`}</p></div>
  {canEdit&&<button type="button" className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-white disabled:opacity-50 min-[420px]:w-auto" disabled={locked||keys.length>=10} onClick={()=>{setLabel(keys.length?`AI key ${keys.length+1}`:'Primary AI Key');setError('');setNotice('');setAdding(true)}}><Plus size={17} aria-hidden="true"/> Add API key</button>}
 </div>
 <div className="mt-4 space-y-2">
 {loadError&&<div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/30 p-3 text-sm"><span className="min-w-0 break-words text-rose-500">Could not load AI accounts. {loadError}</span><button type="button" disabled={loading||busy} className="min-h-11 rounded-lg border border-line px-3 font-semibold text-ink" onClick={()=>void load()}>Try again</button></div>}
 {loading&&!keys.length&&<p role="status" className="rounded-xl border border-line p-4 text-sm text-subtle">Loading AI accounts…</p>}
 {!loading&&!loadError&&keys.length>0&&<p className="px-1 pb-1 text-xs leading-5 text-subtle">Open an account to change its model or status. Enabled keys are tried in priority order (1 first).</p>}
 {keys.map(k=><details key={k.id} className="group rounded-xl border border-line p-3 sm:p-4">
  <summary className="flex min-h-14 cursor-pointer list-none items-start justify-between gap-3 [&::-webkit-details-marker]:hidden">
   <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-canvas text-brand"><KeyRound size={19} aria-hidden="true"/></span>
   <span className="min-w-0 flex-1"><span className="block break-words font-semibold text-ink">{k.label}</span><span className="mt-1 block break-words text-xs text-subtle">{k.provider_name??names[k.provider]} · Key ending ••••{k.key_hint}</span>{k.provider==='custom'&&<span className="mt-1 block break-all text-xs text-subtle">{k.base_url}</span>}<span className="mt-1 block break-all text-xs text-subtle">Model: {k.model}</span><span className="mt-2 flex flex-wrap items-center gap-2 text-xs"><span className={`rounded-full px-2 py-0.5 ${k.enabled?'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400':'bg-slate-500/10 text-subtle'}`}>{k.enabled?'Active':'Disabled'}</span><span className="text-subtle">Priority {k.priority}</span></span></span>
   <span className="flex min-h-11 shrink-0 items-center gap-1 text-xs font-semibold text-subtle"><span className="hidden sm:inline group-open:hidden">Manage</span><span className="hidden sm:group-open:inline">Close</span><ChevronDown size={19} aria-hidden="true" className="transition-transform group-open:rotate-180"/></span>
  </summary>
  <div className="mt-4 space-y-3 border-t border-line pt-4">
   <div><p className="block text-sm font-semibold text-ink">AI model</p><p className="mt-1 text-xs text-subtle">Current: {k.model}</p><div className="mt-2"><AiModelPicker provider={k.provider_name??names[k.provider]} label={k.label} models={available[k.id]??[]} allowCustom={false} value={modelDraft[k.id]??k.model} disabled={locked} loading={modelLoading[k.id]} onChange={value=>setModelDraft(d=>({...d,[k.id]:value}))}/></div><button type="button" disabled={locked||modelLoading[k.id]} className="mt-2 min-h-11 rounded-xl border border-line px-4 text-sm text-ink disabled:opacity-50" onClick={()=>void discoverSaved(k.id)}>{modelLoading[k.id]?'Finding models…':'Find available models'}</button>{modelErrors[k.id]&&<p role="alert" className="mt-2 text-xs text-amber-500">{modelErrors[k.id]}</p>}</div>
   {canEdit&&<button type="button" disabled={locked||!modelDraft[k.id]||modelDraft[k.id]===k.model} className="min-h-11 w-full rounded-xl bg-brand px-4 text-sm font-semibold text-white disabled:opacity-50" onClick={()=>void act('PATCH',{id:k.id,model:modelDraft[k.id]})}>Save model</button>}
   {canEdit&&<div className="flex flex-wrap items-center gap-2 border-t border-line pt-3"><button type="button" disabled={locked} className="min-h-11 rounded-xl border border-line px-4 text-sm" onClick={()=>void act('PATCH',{id:k.id,enabled:!k.enabled})}>{k.enabled?'Disable key':'Enable key'}</button><button type="button" disabled={locked||k.priority<=1} className="min-h-11 rounded-xl border border-line px-4 text-sm disabled:opacity-50" onClick={()=>void act('PATCH',{id:k.id,priority:Math.max(1,k.priority-1)})}>Move up</button><button type="button" disabled={locked} className="min-h-11 rounded-xl border border-rose-500 px-4 text-sm text-rose-500" onClick={()=>{if(window.confirm('Permanently delete this API key?'))void act('DELETE',{id:k.id})}}>Delete</button></div>}
  </div>
 </details>)}
 {!loading&&!loadError&&!keys.length&&<p className="rounded-xl border border-dashed border-line p-4 text-sm text-subtle">No AI provider connected yet. Add an API key to get started.</p>}
 {canEdit&&<FormDialog open={adding} title="Connect an AI provider" description="Add an API key to this business workspace" onClose={closeAdd} busy={busy}>
  <form className="grid gap-4" onSubmit={e=>{e.preventDefault();void act('POST',{label,provider:effectiveProvider,model:newModel,apiKey:secret,...(customMode?{providerName,baseUrl:baseUrl.trim()}:{}),priority:keys.length?Math.min(9999,Math.max(...keys.map(k=>k.priority))+1):1})}}>
   <div className="grid grid-cols-2 gap-2" role="group" aria-label="AI provider setup mode">
    <button type="button" aria-pressed={!customMode} disabled={busy} onClick={()=>switchMode(false)} className={`min-h-11 rounded-xl border px-3 py-2 text-sm font-semibold ${!customMode?'border-brand bg-brand/10 text-brand':'border-line text-subtle'}`}>Auto detect</button>
    <button type="button" aria-pressed={customMode} disabled={busy} onClick={()=>switchMode(true)} className={`min-h-11 rounded-xl border px-3 py-2 text-sm font-semibold ${customMode?'border-brand bg-brand/10 text-brand':'border-line text-subtle'}`}>Custom</button>
   </div>
   <label className="text-sm font-semibold">Key name<input className={field+' mt-1'} maxLength={80} required value={label} disabled={busy} onChange={e=>setLabel(e.target.value)}/></label>
   {customMode&&<>
    <label className="text-sm font-semibold">Provider name<input className={field+' mt-1'} maxLength={80} required placeholder="e.g. BazaarLink" value={providerName} disabled={busy} onChange={e=>{setProviderName(e.target.value);resetDiscovery()}}/></label>
    <label className="text-sm font-semibold">Public HTTPS API Base URL<input className={field+' mt-1'} type="url" autoComplete="off" required maxLength={2048} placeholder="https://api.example.com/v1" value={baseUrl} disabled={busy} onBlur={()=>setBaseUrl(value=>value.trim())} onChange={e=>{setBaseUrl(e.target.value);resetDiscovery()}}/><span className="mt-1 block text-xs font-normal text-subtle">OpenAI-compatible API prefix. Do not include /models, /chat/completions, credentials, a query or fragment.</span></label>
    <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-5 text-ink">Only use a trustworthy provider. Your API key, AI requests, Copilot content and relevant customer/business conversation content will be sent to this configured third-party service. Custom text verification sends a small test request and may use provider credits.</p>
   </>}
   <label className="text-sm font-semibold">API key<input className={field+' mt-1'} type="password" autoComplete="off" required maxLength={512} disabled={busy} value={secret} onChange={e=>{setSecret(e.target.value);resetDiscovery()}} placeholder="Paste provider API key"/></label>
   {!customMode&&<div className="rounded-xl border border-line bg-canvas p-3">
    <p className="text-sm font-semibold text-ink">AI provider</p>
    {knownCustom?<p className="mt-1 text-sm text-amber-600">This looks like a custom API key. Choose Custom to enter its own API base URL.</p>:detectedProvider?<p className="mt-1 text-sm text-emerald-600">Detected: {names[detectedProvider]} <span className="text-xs text-subtle">(verified when saved)</span></p>:<>
     <p className="mt-1 text-xs text-subtle">{secret.trim()?'Provider not recognized from the key format. Check the official key or choose Custom.':'Paste an API key to identify its company automatically.'}</p>

    </>}
   </div>}
   <div className="rounded-xl border border-line p-3 sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-semibold text-ink">Model suggestions</p><p className="mt-1 text-xs text-subtle">Find models available for this API key before saving it.</p></div><button type="button" disabled={busy||suggestLoading||knownCustom||!providerReady||!customReady||secret.trim().length<(customMode?8:20)} onClick={()=>void suggestModels()} className="min-h-11 rounded-xl border border-line px-4 text-sm font-semibold text-ink disabled:opacity-50">{suggestLoading?'Checking models…':suggestedModels.length?'Refresh suggestions':'Find models'}</button></div>
    {suggestedModels.length>0&&suggestProvider===effectiveProvider&&<div className="mt-3"><AiModelPicker provider={customMode?providerName:names[effectiveProvider]} label="new API key" models={suggestedModels} allowCustom={false} value={newModel} onChange={setNewModel}/><p className="mt-2 text-xs text-subtle">{suggestedModels.length} {customMode?'discovered':'suggested'} models from this API key. Select the model you want to use.</p></div>}
    {!suggestedModels.length&&<p className="mt-3 text-xs leading-5 text-subtle">Find models from this key first, then choose one to save.</p>}
    {suggestError&&<p role="alert" className="mt-2 text-xs text-rose-500">{suggestError}</p>}
   </div>
   <p className="text-xs text-subtle">Your key is encrypted and belongs only to this business.</p>
   {error&&<p role="alert" className="text-sm text-rose-500">{error}</p>}
   <div className="sticky bottom-0 -mx-4 -mb-5 flex gap-2 border-t border-line bg-panel px-4 py-3 sm:-mx-6 sm:px-6">
    <button type="button" onClick={closeAdd} disabled={busy} className="min-h-11 rounded-xl border border-line px-4 text-sm font-semibold text-ink disabled:opacity-50">Cancel</button>
    <button className="min-h-11 min-w-0 flex-1 rounded-xl bg-brand p-3 font-semibold text-white disabled:opacity-50" disabled={busy||knownCustom||!providerReady||!customReady||!secret.trim()||!suggestedModels.includes(newModel)||suggestProvider!==effectiveProvider||suggestLoading}>{busy?'Verifying…':'Verify & save key'}</button>
   </div>
  </form>
 </FormDialog>}
 {error&&<p role="alert" className="text-sm text-rose-500">{error}</p>}{notice&&<p role="status" className="text-sm text-subtle">{notice}</p>}
 </div></section>;
}
