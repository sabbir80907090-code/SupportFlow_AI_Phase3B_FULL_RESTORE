'use client';
import {useRef,useState} from 'react';
import {Check,ChevronDown,LoaderCircle,Sparkles,X} from 'lucide-react';

export type CopilotChoice={keyId:string;provider:'openai'|'anthropic'|'gemini';model:string;token:string;recommended:boolean};
type Key={id:string;label:string;provider:CopilotChoice['provider'];configuredModel:string};
type Props={language:'bn'|'en';value:CopilotChoice|null;disabled:boolean;onChange:(choice:CopilotChoice|null)=>void;request:(payload:object)=>Promise<any>};
const providerName={openai:'OpenAI',anthropic:'Anthropic',gemini:'Google Gemini'};
export function CopilotModelPicker({language,value,disabled,onChange,request}:Props){
 const tr=(en:string,bn:string)=>language==='bn'?bn:en;
 const dialog=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null),seq=useRef(0);
 const [keys,setKeys]=useState<Key[]>([]),[keyId,setKeyId]=useState(''),[choices,setChoices]=useState<CopilotChoice[]>([]);
 const [busy,setBusy]=useState(false),[canSelect,setCanSelect]=useState(true),[error,setError]=useState('');
 function close(){seq.current++;setBusy(false);dialog.current?.close();trigger.current?.focus();}
 function choose(choice:CopilotChoice|null){onChange(choice);close();}
 async function discover(id:string,run:number){
  setKeyId(id);setChoices([]);setError('');
  if(!id){setBusy(false);return;}
  try{
   const result=await request({action:'models-discover',keyId:id});
   if(seq.current===run)setChoices(Array.isArray(result.choices)?result.choices.slice(0,4):[]);
  }catch(e){if(seq.current===run)setError(e instanceof Error?e.message:'Model discovery unavailable.');}
  finally{if(seq.current===run)setBusy(false);}
 }
 async function open(){
  if(disabled)return;
  const run=++seq.current;
  setBusy(true);setError('');setChoices([]);setKeys([]);setCanSelect(true);
  dialog.current?.showModal();
  try{
   const result=await request({action:'models-list'});
   if(seq.current!==run)return;
   setCanSelect(result.canSelect===true);
   const available:Key[]=Array.isArray(result.keys)?result.keys:[];
   setKeys(available);
   const id=available.some(k=>k.id===value?.keyId)?value!.keyId:available[0]?.id??'';
   await discover(id,run);
  }catch(e){if(seq.current===run){setError(e instanceof Error?e.message:'Could not load API keys.');setBusy(false);}}
 }
 return <>
  <button type="button" ref={trigger} disabled={disabled} onClick={()=>void open()} aria-haspopup="dialog" aria-label={tr('Choose Copilot model','Copilot মডেল বেছে নিন')} title={value?providerName[value.provider]+' · '+value.model:tr('Automatic model selection','স্বয়ংক্রিয় মডেল নির্বাচন')} className="copilot-model-trigger">
   <span className="truncate">{value?value.model:tr('Auto · Select model','Auto · মডেল বাছাই')}</span><ChevronDown size={13} className="shrink-0"/>
  </button>
  <dialog ref={dialog} aria-labelledby="copilot-model-title" onCancel={e=>{e.preventDefault();close();}} onClose={()=>{if(!dialog.current?.open){seq.current++;setBusy(false);}}} className="copilot-model-dialog">
   <div className="copilot-model-dialog-head"><div className="min-w-0"><h3 id="copilot-model-title" className="flex items-center gap-2 text-lg font-bold"><Sparkles size={20} className="text-brand"/>{tr('Choose a model','মডেল বেছে নিন')}</h3><p className="mt-1 text-xs leading-5 text-subtle">{tr('Suggestions come from the enabled API key you choose.','নির্বাচিত চালু API key থেকেই মডেল সাজেস্ট হবে।')}</p></div><button type="button" className="copilot-icon-button" aria-label={tr('Close model picker','মডেল বাছাই বন্ধ করুন')} onClick={close}><X size={20}/></button></div>
   <div className="space-y-4 overflow-y-auto p-4 sm:p-5">
    <button type="button" className={'copilot-model-option '+(!value?'is-selected':'')} aria-pressed={!value} onClick={()=>choose(null)}><span><strong>{tr('Auto','Auto')}</strong><span className="block text-xs text-subtle">{tr('Use the business’s configured model priority.','ব্যবসার সেট করা মডেলের অগ্রাধিকার ব্যবহার করুন।')}</span></span>{!value&&<Check size={19} className="shrink-0 text-brand"/>}</button>
    {!canSelect&&<p className="text-sm text-subtle">{tr('The business owner or admin controls model selection.','ব্যবসার Owner বা Admin মডেল নির্বাচন করেন।')}</p>}
    {canSelect&&keys.length>0&&<>
     <label className="block text-sm font-semibold">{tr('Select an enabled API key','চালু API key বেছে নিন')}<select className="mt-2 w-full min-h-11 rounded-xl border border-line bg-canvas p-2.5 text-sm text-ink" value={keyId} onChange={e=>{setBusy(true);void discover(e.target.value,++seq.current);}}>{keys.map(k=><option key={k.id} value={k.id}>{providerName[k.provider]} · {k.label}</option>)}</select></label>
     {!busy&&choices.length>0&&<><div><p className="text-xs font-semibold uppercase tracking-wide text-subtle">{tr('Suggested models','সাজেস্টেড মডেল')} · {choices.length}</p><p className="mt-1 text-xs text-subtle">{tr('Ranked by model family and version from this key’s available list.','এই key-তে পাওয়া মডেলগুলো family ও version অনুযায়ী সাজানো।')}</p></div>
      <div className="space-y-2">{choices.map((choice,index)=><button key={choice.model} type="button" className={'copilot-model-option '+(value?.keyId===choice.keyId&&value?.model===choice.model?'is-selected':'')} aria-pressed={value?.keyId===choice.keyId&&value?.model===choice.model} onClick={()=>choose(choice)}><span className="min-w-0"><strong className="block break-words">{choice.model}</strong><span className="block text-xs text-subtle">{providerName[choice.provider]} · {index===0?tr('Top suggestion','সেরা সাজেশন'):tr('Suggestion','সাজেশন')+' '+(index+1)}</span></span>{value?.keyId===choice.keyId&&value?.model===choice.model&&<Check size={19} className="shrink-0 text-brand"/>}</button>)}</div></>}
    </>}
    {busy&&<p role="status" className="flex items-center gap-2 text-sm text-subtle"><LoaderCircle size={18} className="animate-spin text-brand"/>{tr('Finding available models…','ব্যবহারযোগ্য মডেল খুঁজছি…')}</p>}
    {!busy&&canSelect&&!keys.length&&!error&&<p className="rounded-xl border border-line bg-canvas p-3 text-sm text-subtle">{tr('Add and enable an API key in AI setup first.','আগে AI setup-এ API key যোগ করে চালু করুন।')}</p>}
    {!busy&&error&&<div role="alert" className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-sm"><p>{tr(error,'এই API key থেকে মডেল পাওয়া যায়নি। Provider access যাচাই করুন।')}</p>{keyId&&<button type="button" className="min-h-11 font-semibold text-brand" onClick={()=>{setBusy(true);void discover(keyId,++seq.current);}}>{tr('Retry discovery','আবার খুঁজুন')}</button>}</div>}
    <p className="text-xs leading-5 text-subtle">{tr('Your choice applies to Copilot AI requests only. Verified local reads do not call the provider. Model access and usage charges depend on your API plan.','নির্বাচনটি শুধু Copilot AI অনুরোধে প্রযোজ্য। যাচাইকৃত লোকাল তথ্যের জন্য API লাগে না। মডেল access ও খরচ আপনার API plan অনুযায়ী।')}</p>
   </div>
  </dialog>
 </>;
}
