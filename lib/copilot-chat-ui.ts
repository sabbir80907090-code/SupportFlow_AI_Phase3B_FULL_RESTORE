type Thread={id:string;title:string;updated_at:string};
type DayGroup='today'|'yesterday'|'earlier';
const formatDay=(date:Date,zone:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
export function groupThreads<T extends Thread>(threads:T[],query:string,now=new Date(),zone='Asia/Dhaka'):{key:DayGroup;threads:T[]}[]{
 const today=formatDay(now,zone);
 const parts=today.split('-').map(Number);
 const yesterday=new Date(Date.UTC(parts[0],parts[1]-1,parts[2]-1)).toISOString().slice(0,10);
 const search=query.normalize('NFKC').trim().toLocaleLowerCase();
 const buckets:Record<DayGroup,T[]>={today:[],yesterday:[],earlier:[]};
 for(const thread of [...threads].sort((a,b)=>(Date.parse(b.updated_at)||0)-(Date.parse(a.updated_at)||0)||a.id.localeCompare(b.id))){
  if(search&&!thread.title.normalize('NFKC').toLocaleLowerCase().includes(search))continue;
  const date=new Date(thread.updated_at),day=Number.isFinite(date.getTime())?formatDay(date,zone):'';
  buckets[day===today?'today':day===yesterday?'yesterday':'earlier'].push(thread);
 }
 return (['today','yesterday','earlier'] as const).filter(key=>buckets[key].length>0).map(key=>({key,threads:buckets[key]}));
}
export function shouldSendOnEnter(event:{key:string;shiftKey:boolean;ctrlKey:boolean;altKey:boolean;metaKey:boolean;isComposing:boolean},desktop:boolean){
 return desktop&&event.key==='Enter'&&!event.shiftKey&&!event.ctrlKey&&!event.altKey&&!event.metaKey&&!event.isComposing;
}

// Local view policy only: never deletes history or creates an empty database thread.
export const COPILOT_IDLE_MS=10*60*1000;
export type CopilotSession={threadId:string|null;lastActivityAt:number};
export function parseCopilotSession(raw:string|null):CopilotSession|null{
 if(!raw)return null;
 try{
  const s=JSON.parse(raw);
  if(!s||!(s.threadId===null||typeof s.threadId==='string'&&s.threadId.length>0&&s.threadId.length<=128)||!Number.isFinite(s.lastActivityAt)||s.lastActivityAt<0)return null;
  return {threadId:s.threadId,lastActivityAt:s.lastActivityAt};
 }catch{return null;}
}
const recent=(timestamp:number,now:number)=>Number.isFinite(timestamp)&&Number.isFinite(now)&&timestamp<=now&&now-timestamp<COPILOT_IDLE_MS;
export function initialCopilotThread(threads:Thread[],session:CopilotSession|null,now=Date.now()):string|null{
 // A locally chosen blank/new view or older thread is respected for this signed-in user/tab.
 if(session)return recent(session.lastActivityAt,now)?session.threadId:null;
 const latest=threads[0];
 return latest&&recent(Date.parse(latest.updated_at),now)?latest.id:null;
}
export function shouldStartNewCopilotChat({now,lastActivityAt,hasChat,protectedWork}:{now:number;lastActivityAt:number;hasChat:boolean;protectedWork:boolean}):boolean{
 return hasChat&&!protectedWork&&Number.isFinite(now)&&Number.isFinite(lastActivityAt)&&now-lastActivityAt>=COPILOT_IDLE_MS;
}

// Keep the latest prompt in view when an answer is taller than the chat viewport.
// Interactive approval panels still scroll to the bottom so their controls are reachable.
export function latestExchangeScrollTop({scrollHeight,clientHeight,questionTop,preferQuestion}:{scrollHeight:number;clientHeight:number;questionTop:number|null;preferQuestion:boolean}):number{
 const bottom=Math.max(0,scrollHeight-clientHeight);
 return preferQuestion&&questionTop!==null?Math.max(0,Math.min(bottom,questionTop)):bottom;
}

/** Name shown in the private Copilot UI, not a provider or system prompt. */
export function copilotDisplayName(workspaceName:string,profileName:string|null){
 return (profileName?.trim()||workspaceName.trim()||"Business")+" AI";
}
