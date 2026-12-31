'use client';
import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {Mic,Square,Check} from 'lucide-react';
import {appendVoiceText,createVoiceSession,recognitionConstructor,type RecognitionConstructor,type VoiceLanguage} from '@/lib/voice-typing';

type Phase='idle'|'starting'|'listening'|'stopping';
type VoiceOptions={value:string;onChange:(value:string)=>void;maxLength:number;disabled:boolean};
type Session=ReturnType<typeof createVoiceSession>;
const browserRecognition=()=>recognitionConstructor(window as unknown as {SpeechRecognition?:RecognitionConstructor;webkitSpeechRecognition?:RecognitionConstructor});
export function useVoiceTyping(options:VoiceOptions){
 const [phase,setPhase]=useState<Phase>('idle'),[notice,setNotice]=useState(''),[chosenLanguage,setChosenLanguage]=useState<VoiceLanguage>('bn-BD');
 const live=useRef(options),session=useRef<Session|null>(null),started=useRef(false),timeout=useRef<ReturnType<typeof setTimeout>|null>(null);
 useLayoutEffect(()=>{live.current=options;},[options.value,options.onChange,options.maxLength,options.disabled]);
 function clearTimer(){if(timeout.current!==null){clearTimeout(timeout.current);timeout.current=null;}}
 function cancel(update=true){
  const old=session.current;session.current=null;started.current=false;clearTimer();old?.cancel();
  if(update){setPhase('idle');setNotice('');}
 }
 useLayoutEffect(()=>{if(options.disabled)cancel();},[options.disabled]);
 useLayoutEffect(()=>()=>cancel(false),[]);
 useEffect(()=>{
  const onVisibility=()=>{if(document.visibilityState==='hidden')cancel();};
  const onHide=()=>cancel();
  document.addEventListener('visibilitychange',onVisibility);
  window.addEventListener('pagehide',onHide);
  return()=>{document.removeEventListener('visibilitychange',onVisibility);window.removeEventListener('pagehide',onHide);};
 },[]);
 function stop(){
  const active=session.current;if(!active)return;
  if(!started.current){cancel();return;}
  clearTimer();setPhase('stopping');active.stop();
  if(session.current===active)timeout.current=setTimeout(()=>{cancel();setNotice('finished');},4000);
 }
 function start(language:VoiceLanguage){
  if(session.current||live.current.disabled)return;
  const Ctor=browserRecognition();
  if(!window.isSecureContext||!Ctor){setNotice('unsupported');return;}
  if(live.current.value.length>=live.current.maxLength){setNotice('limit');return;}
  started.current=false;setChosenLanguage(language);setNotice('');setPhase('starting');
  let gotText=false,atLimit=false;
  try{
   const active=createVoiceSession(Ctor,language,{
    onStart(){if(session.current===active){started.current=true;setPhase('listening');}},
    onText(text){
     if(session.current!==active||live.current.disabled)return;
     const next=appendVoiceText(live.current.value,text,live.current.maxLength);
     if(next.value!==live.current.value){live.current.value=next.value;live.current.onChange(next.value);gotText=true;}
     if(next.truncated||next.value.length>=live.current.maxLength){atLimit=true;stop();}
    },
    onEnd(){
     if(session.current!==active)return;session.current=null;started.current=false;clearTimer();setPhase('idle');setNotice(atLimit?'limit':gotText?'finished':'no-speech');
    },
    onError(code){
     if(session.current!==active)return;session.current=null;started.current=false;clearTimer();setPhase('idle');setNotice(atLimit?'limit':code);
    },
   });
   session.current=active;
   // A bounded, explicitly started dictation; never automatically restart the mic.
   timeout.current=setTimeout(()=>{if(session.current===active)stop();},60000);
   active.start();
  }catch{cancel();setNotice('start-failed');}
 }
 return {phase,notice,chosenLanguage,active:phase!=='idle',isActive:()=>session.current!==null,start,stop,cancel};
}
type Voice=ReturnType<typeof useVoiceTyping>;
type Language='bn'|'en';
export function VoiceTypingControl({voice,disabled,language='en',onOpen}:{voice:Voice;disabled:boolean;language?:Language;onOpen?:()=>void}){
 const tr=(en:string,bn:string)=>language==='bn'?bn:en;
 const [open,setOpen]=useState(false),[supported,setSupported]=useState(true);
 const wrapper=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),id=useId();
 useEffect(()=>{if(disabled||voice.active)setOpen(false);},[disabled,voice.active]);
 useEffect(()=>{
  if(!open)return;
  const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!wrapper.current?.contains(e.target))setOpen(false);};
  const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();setOpen(false);trigger.current?.focus();}};
  document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
  return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};
 },[open]);
 const active=voice.active;
 function toggle(){
  if(active){voice.stop();return;}
  if(disabled)return;
  if(open){setOpen(false);return;}
  onOpen?.();setSupported(window.isSecureContext&&!!browserRecognition());setOpen(true);
 }
 return <div ref={wrapper} className="voice-typing-control">
  <button ref={trigger} type="button" className="voice-typing-trigger" disabled={disabled||voice.phase==='stopping'} aria-label={active?tr('Stop voice typing','ভয়েস টাইপিং বন্ধ করুন'):tr('Voice typing','ভয়েস টাইপিং')} title={active?tr('Stop voice typing','ভয়েস টাইপিং বন্ধ করুন'):tr('Voice typing','ভয়েস টাইপিং')} aria-pressed={active} aria-expanded={open} aria-controls={open?id:undefined} onClick={toggle}>{active?<Square size={16} fill="currentColor"/>:<Mic size={20}/>}</button>
  {open&&<div id={id} className="voice-typing-menu" role="region" aria-label={tr('Voice typing language','ভয়েস টাইপিংয়ের ভাষা')}>
   <p className="font-semibold text-sm">{tr('Voice typing','ভয়েস টাইপিং')}</p>
   {supported?<><p className="mt-1 text-xs text-subtle">{tr('Choose what you will speak. Your browser may process audio online. BartaCare does not store recordings.','যে ভাষায় কথা বলবেন সেটি বাছুন। ব্রাউজার অনলাইনে অডিও প্রক্রিয়া করতে পারে। BartaCare রেকর্ডিং সংরক্ষণ করে না।')}</p>
   {([{code:'bn-BD',label:'বাংলা'},{code:'en-US',label:'English'}] as const).map(option=><button type="button" key={option.code} className="voice-language-option" onClick={()=>{setOpen(false);trigger.current?.focus({preventScroll:true});voice.start(option.code);}}><Mic size={16}/><span>{option.label}</span>{voice.chosenLanguage===option.code&&<Check size={16} className="ml-auto text-brand"/>}</button>)}
   <p className="mt-1 text-xs text-subtle">{tr('Review and send the typed text yourself.','লেখা যাচাই করে নিজে Send করুন।')}</p></>:<p className="mt-2 text-sm text-subtle">{tr('Voice typing is not supported in this browser. Try Chrome or your device keyboard microphone.','এই ব্রাউজারে ভয়েস টাইপিং সমর্থিত নয়। Chrome অথবা ফোনের কিবোর্ডের মাইক ব্যবহার করুন।')}</p>}
  </div>}
 </div>;
}
export function VoiceTypingStatus({voice,language='en'}:{voice:Voice;language?:Language}){
 const tr=(en:string,bn:string)=>language==='bn'?bn:en;
 let message='';
 if(voice.phase==='starting')message=tr('Allow microphone access to start speaking…','মাইক্রোফোনের অনুমতি দিন…');
 else if(voice.phase==='listening')message=tr('Listening… Tap the red stop button when finished.','শুনছি… শেষ হলে লাল বাটনে চাপ দিন।');
 else if(voice.phase==='stopping')message=tr('Finishing voice typing…','ভয়েস টাইপিং শেষ হচ্ছে…');
 else if(voice.notice==='finished')message=tr('Voice typing finished. Review your draft.','ভয়েস টাইপিং শেষ। লেখাটি যাচাই করুন।');
 else if(voice.notice==='limit')message=tr('Text limit reached. Review or shorten the draft.','লেখার সীমা পূর্ণ। খসড়াটি যাচাই বা ছোট করুন।');
 else if(voice.notice==='no-speech')message=tr('No speech detected. Try again.','কথা শনাক্ত হয়নি। আবার চেষ্টা করুন।');
 else if(['not-allowed','service-not-allowed'].includes(voice.notice))message=tr('Microphone access denied. Check browser permissions.','মাইক্রোফোনের অনুমতি নেই। ব্রাউজার সেটিংস দেখুন।');
 else if(voice.notice==='audio-capture')message=tr('No microphone available. Check your device.','মাইক্রোফোন পাওয়া যায়নি। ডিভাইস যাচাই করুন।');
 else if(voice.notice==='network')message=tr('Speech service unavailable. Check your internet connection.','ভয়েস সার্ভিস পাওয়া যাচ্ছে না। ইন্টারনেট যাচাই করুন।');
 else if(['language-not-supported','language-unavailable'].includes(voice.notice))message=tr('This speech language is unavailable in your browser. Try your keyboard microphone.','এই ভাষা ব্রাউজারে পাওয়া যাচ্ছে না। কিবোর্ডের মাইক ব্যবহার করুন।');
 else if(voice.notice)message=tr('Voice typing could not start or continue. Try again or use your keyboard microphone.','ভয়েস টাইপিং সম্ভব হয়নি। আবার চেষ্টা করুন বা কিবোর্ডের মাইক ব্যবহার করুন।');
 return <p role="status" aria-live="polite" className={message?'voice-typing-status'+(voice.active?' is-listening':''):'sr-only'}>{message}</p>;
}
