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
