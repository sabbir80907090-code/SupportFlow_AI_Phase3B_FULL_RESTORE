'use client';
import {useRef,useState} from 'react';
import {Check,ChevronDown,LoaderCircle,KeyRound,Sparkles,X} from 'lucide-react';
import {modelDisplay} from '@/lib/copilot-model-display';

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
 const currentKey=keys.find(k=>k.id===keyId);
 return <>
  <button type="button" ref={trigger} disabled={disabled} onClick={()=>void open()} aria-haspopup="dialog" aria-label={tr('Choose Copilot model','Copilot মডেল বেছে নিন')} title={value?providerName[value.provider]+' · '+value.model:tr('Automatic model selection','স্বয়ংক্রিয় মডেল নির্বাচন')} className="copilot-model-trigger">
   <Sparkles size={16} className="shrink-0"/>
   <span className="min-w-0 truncate">{value?modelDisplay(value.provider,value.model,language).name:tr('Auto · Model','Auto · মডেল')}</span><ChevronDown size={15} className="shrink-0"/>
  </button>
  <dialog ref={dialog} aria-labelledby="copilot-model-title" onCancel={e=>{e.preventDefault();close();}} onClose={()=>{if(!dialog.current?.open){seq.current++;setBusy(false);}}} className="copilot-model-dialog">
   <div className="copilot-model-dialog-head">
    <button type="button" className="copilot-icon-button" aria-label={tr('Close model picker','মডেল বাছাই বন্ধ করুন')} onClick={close}><X size={24} strokeWidth={1.8}/></button>
    <h3 id="copilot-model-title">{tr('Model','মডেল')}</h3><span aria-hidden="true" className="h-11 w-11"/>
   </div>
   <div className="copilot-model-sheet-body">
    {!canSelect&&<p className="copilot-model-notice">{tr('The business owner or admin controls model selection.','ব্যবসার Owner বা Admin মডেল নির্বাচন করেন।')}</p>}
    {canSelect&&keys.length>0&&<>
     {keys.length>1?<label className="copilot-model-key-row"><KeyRound size={17} className="shrink-0 text-subtle"/><span className="copilot-model-key-label">{tr('API key','API key')}</span><select aria-label={tr('Select an enabled API key','চালু API key বেছে নিন')} value={keyId} onChange={e=>{setBusy(true);void discover(e.target.value,++seq.current);}}>{keys.map(k=><option key={k.id} value={k.id}>{providerName[k.provider]} · {k.label}</option>)}</select><ChevronDown size={15} className="shrink-0 text-subtle"/></label>:
     <p className="copilot-model-source"><KeyRound size={15} className="shrink-0"/><span className="min-w-0 truncate">{currentKey?providerName[currentKey.provider]+' · '+currentKey.label:tr('Connected API key','সংযুক্ত API key')}</span></p>}
     {!busy&&choices.length>0&&<div className="copilot-model-group" aria-label={tr('Available model suggestions','ব্যবহারযোগ্য মডেল সাজেশন')}>
      {choices.map((choice,index)=>{
       const selected=value?.keyId===choice.keyId&&value?.model===choice.model;
       const display=modelDisplay(choice.provider,choice.model,language);
       return <button key={choice.keyId+':'+choice.model} type="button" title={choice.model} className={'copilot-model-option '+(selected?'is-selected':'')} aria-pressed={selected} onClick={()=>choose(choice)}>
        <span className="copilot-model-info"><span className="copilot-model-name">{display.name}{index===0&&<span className="copilot-model-badge">{tr('Top pick','সেরা সাজেশন')}</span>}</span><span className="copilot-model-hint">{display.hint}</span><span className="sr-only">Model ID: {choice.model}</span></span>
        <span className="copilot-model-check">{selected&&<Check size={24} strokeWidth={2.1}/>}</span>
       </button>;
      })}
     </div>}
    </>}
    {busy&&<div className="copilot-model-notice flex items-center gap-3" role="status"><LoaderCircle size={20} className="animate-spin text-brand"/>{tr('Finding available models…','ব্যবহারযোগ্য মডেল খুঁজছি…')}</div>}
    {!busy&&canSelect&&!keys.length&&!error&&<p className="copilot-model-notice">{tr('Add and enable an API key in AI setup first.','আগে AI setup-এ API key যোগ করে চালু করুন।')}</p>}
    {!busy&&error&&<div role="alert" className="copilot-model-notice space-y-2"><p>{tr(error,'এই API key থেকে মডেল পাওয়া যায়নি। Provider access যাচাই করুন।')}</p>{keyId&&<button type="button" className="min-h-11 font-semibold text-brand" onClick={()=>{setBusy(true);void discover(keyId,++seq.current);}}>{tr('Retry discovery','আবার খুঁজুন')}</button>}</div>}
    {canSelect&&keys.length>0&&!busy&&!error&&<p className="copilot-model-footnote">{tr('Suggestions ranked from this key by family and version. Provider usage rates apply.','এই key-এর model family ও version অনুযায়ী সাজানো। Provider-এর usage rate প্রযোজ্য।')}</p>}
    <div className="copilot-model-group copilot-model-auto">
     <button type="button" className={'copilot-model-option '+(!value?'is-selected':'')} aria-pressed={!value} onClick={()=>choose(null)}><span className="copilot-model-info"><span className="copilot-model-name">{tr('Auto','Auto')}</span><span className="copilot-model-hint">{tr('Use configured model priority.','ব্যবসার সেট করা মডেলের অগ্রাধিকার।')}</span></span><span className="copilot-model-check">{!value&&<Check size={24} strokeWidth={2.1}/>}</span></button>
    </div>
    <p className="copilot-model-footnote">{tr('Verified local reads do not use an API.','যাচাইকৃত স্থানীয় তথ্যে API লাগে না।')}</p>
   </div>
  </dialog>
 </>;
}
