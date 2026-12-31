// Minimal Web Speech API typings: the API is not part of TypeScript's DOM
// declarations in every supported browser. No audio is recorded or uploaded by us.
export type VoiceLanguage='bn-BD'|'en-US';
type VoiceResult={isFinal:boolean;[index:number]:{transcript:string}};
type VoiceEvent={resultIndex:number;results:ArrayLike<VoiceResult>};
export type Recognition={
 lang:string;continuous:boolean;interimResults:boolean;maxAlternatives:number;
 onstart:(()=>void)|null;onresult:((e:VoiceEvent)=>void)|null;onerror:((e:{error:string})=>void)|null;onend:(()=>void)|null;
 start:()=>void;stop:()=>void;abort:()=>void;
};
export type RecognitionConstructor=new()=>Recognition;
export function recognitionConstructor(browser:{SpeechRecognition?:RecognitionConstructor;webkitSpeechRecognition?:RecognitionConstructor}){
 return browser.SpeechRecognition??browser.webkitSpeechRecognition;
}
export function appendVoiceText(current:string,spoken:string,maxLength:number){
 const text=spoken.trim();
 if(!text)return {value:current,truncated:false};
 const separator=current&&!/\s$/.test(current)&&!/^[,.!?;:।…]/.test(text)?' ':'';
 const room=Math.max(0,maxLength-current.length-separator.length);
 if(!room)return {value:current,truncated:true};
 let fragment=text.slice(0,room);
 // The textarea length limit is in UTF-16 code units; don't leave half an emoji.
 if(/[\uD800-\uDBFF]$/.test(fragment))fragment=fragment.slice(0,-1);
 return {value:fragment?current+separator+fragment:current,truncated:fragment.length<text.length};
}
type Callbacks={onStart:()=>void;onText:(text:string)=>void;onEnd:()=>void;onError:(code:string)=>void};
export function createVoiceSession(Ctor:RecognitionConstructor,language:VoiceLanguage,cb:Callbacks){
 const engine=new Ctor();
 engine.lang=language;engine.continuous=true;engine.interimResults=false;engine.maxAlternatives=1;
 let closed=false,started=false,stopping=false;
 const seen=new Set<number>();
 const detach=()=>{closed=true;engine.onstart=null;engine.onresult=null;engine.onerror=null;engine.onend=null;};
 const fail=(code:string)=>{if(closed)return;detach();try{engine.abort();}catch{}cb.onError(code);};
 engine.onstart=()=>{if(!closed&&!stopping)cb.onStart();};
 engine.onresult=e=>{
  if(closed)return;
  const chunks:string[]=[];
  for(let i=e.resultIndex;i<e.results.length;i++){
   const result=e.results[i];if(!result?.isFinal||seen.has(i))continue;
   seen.add(i);const value=result[0]?.transcript?.trim();if(value)chunks.push(value);
  }
  if(chunks.length)cb.onText(chunks.join(' '));
 };
 engine.onerror=e=>fail(e.error||'unknown');
 engine.onend=()=>{if(closed)return;detach();cb.onEnd();};
 return {
  start(){if(closed||started)return;started=true;try{engine.start();}catch{fail('start-failed');}},
  stop(){if(closed||stopping)return;stopping=true;try{engine.stop();}catch{fail('stop-failed');}},
  cancel(){if(closed)return;detach();try{engine.abort();}catch{}},
 };
}
