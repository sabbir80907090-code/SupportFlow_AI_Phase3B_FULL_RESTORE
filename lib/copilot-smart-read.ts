// Local, bounded interpretation of common business questions. No provider
// sees the verified results or any previous conversation content.
import {normalizeIdentifier,recognizeOrderCount,type OrderCountStatus,type ProductCountFilter} from './admin-copilot';
import {recognizeBusinessCommand,type BusinessInput} from './copilot-business-commands';

type Period={from:string;to:string;dateTimezone:'Asia/Dhaka'};
const DAY=86400000;
const normalize=(raw:string)=>normalizeIdentifier(raw.normalize('NFKC')).toLowerCase().replace(/[?!.।]+$/g,'').replace(/\s+/g,' ').trim();
const language=(s:string):'bn'|'en'=>/[\u0980-\u09ff]/.test(s)||/\b(?:koy|koyta|koto|ache|ase|aj|gotokal|bolo)\b/i.test(s)?'bn':'en';
const dateString=(d:number)=>new Date(d).toISOString().slice(0,10);
function bdDate(now:number){
 if(!Number.isFinite(now))throw Error('Invalid date clock');
 // Convert the current instant to a civil date in the explicit business zone.
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dhaka',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now));
 const get=(type:string)=>Number(parts.find(p=>p.type===type)?.value);
 return Date.UTC(get('year'),get('month')-1,get('day'));
}
const patterns=[
 ['today',/^(?:আজ(?:কে|কের)?|today(?:'s)?|aj(?:ke|ker)?)$/u],
 ['yesterday',/^(?:গতকাল(?:কের|কে)?|yesterday(?:'s)?|gotokal)$/u],
 ['7',/^(?:গত|শেষ)\s*7\s*দিন(?:ের)?$|^(?:last|past)\s*7\s*days?$/u],
 ['30',/^(?:গত|শেষ)\s*30\s*দিন(?:ের)?$|^(?:last|past)\s*30\s*days?$/u],
 ['this-week',/^(?:এই|চলতি)\s*সপ্তাহ(?:ের)?$|^this week$/u],
 ['last-week',/^গত\s*সপ্তাহ(?:ের)?$|^last week$/u],
 ['this-month',/^(?:এই|চলতি)\s*মাস(?:ের)?$|^this month$/u],
 ['last-month',/^গত\s*মাস(?:ের)?$|^last month$/u],
] as const;
export function recognizeRelativePeriod(raw:string,now=Date.now()):Period|null{
 const s=normalize(raw),key=patterns.find(([,re])=>re.test(s))?.[0];
 if(!key)return null;
 const today=bdDate(now),d=new Date(today);let from=today,to=today;
 switch(key){
 case 'yesterday':from=to=today-DAY;break;
 case '7':from=today-6*DAY;break;
 case '30':from=today-29*DAY;break;
 case 'this-week':from=today-((d.getUTCDay()+6)%7)*DAY;break;
 case 'last-week':to=today-((d.getUTCDay()+6)%7+1)*DAY;from=to-6*DAY;break;
 case 'this-month':from=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1);break;
 case 'last-month':from=Date.UTC(d.getUTCFullYear(),d.getUTCMonth()-1,1);to=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1)-DAY;break;
 }
 return {from:dateString(from),to:dateString(to),dateTimezone:'Asia/Dhaka'};
}
function reportQuestion(raw:string){
 const s=normalize(raw);
 if(/^(?:সেলস|বিক্রি(?:র)?|অর্ডার) (?:রিপোর্ট|হিসাব|কত|কতটা|কত হয়েছে|কত হয়েছে)(?: (?:দেখাও|বলো|দাও))?$/.test(s)||/^(?:how much (?:did we sell|was sold)|sales total|order summary|sales summary)$/.test(s))return true;
 const report=recognizeBusinessCommand(s);
 return report?.task==='report'&&report.from===undefined&&report.to===undefined;
}
export function recognizeSmartRead(raw:string,now=Date.now()):BusinessInput|null{
 const s=normalize(raw),lang=language(raw);
 if(/^(?:business overview|workspace overview|business summary|dashboard summary|how is my business doing|(?:আমার |আমাদের )?ব্যবসার (?:অবস্থা কেমন|সারাংশ|ওভারভিউ|সংক্ষিপ্ত রিপোর্ট)(?: (?:দাও|বলো|দেখাও))?|ব্যবসার সারাংশ দেখাও)$/.test(s))return {task:'overview',language:lang};
 if(reportQuestion(s))return {task:'report',language:lang};
 const product='(?:products?|পণ্য|পণ্যগুলো|প্রোডাক্ট|প্রোডাক্টগুলো|product)';
 const qty='(?:কয়টা|কয়টা|কয়টি|কয়টি|কত|কতটি|কতটা|কয় টি|কয় টি)';
 const variants:[ProductCountFilter,string,string][]=[
  ['active','active','(?:সক্রিয়|সক্রিয়|active)'],
  ['in-stock','(?:in[ -]stock)','(?:স্টকে থাকা|স্টকে|in[ -]stock)'],
  ['out-of-stock','(?:out[ -]of[ -]stock|sold[ -]out)','(?:স্টক শেষ|স্টক নেই|out[ -]of[ -]stock)']
 ];
 for(const [filter,en,ba] of variants){
  const english=new RegExp('^(?:how many|count|total) (?:'+en+' products?|products? (?:are )?'+en+')(?: are there)?$','i');
  const bangla=new RegExp('^(?:(?:মোট )?'+ba+' '+product+' '+qty+'(?: আছে)?|'+qty+' '+product+' '+ba+'(?: আছে)?)$','u');
  if(english.test(s)||bangla.test(s))return {task:'product-count',filter,language:lang};
 }
 // Remove precisely one complete time phrase at a word boundary. The remaining
 // command must independently match an existing narrow read-only grammar.
 const words=s.split(' ');
 for(let count=Math.min(4,words.length-1);count>=1;count--){
  for(const edge of ['prefix','suffix'] as const){
   const phrase=(edge==='prefix'?words.slice(0,count):words.slice(-count)).join(' ');
   const period=recognizeRelativePeriod(phrase,now);
   if(!period)continue;
   const remainder=(edge==='prefix'?words.slice(count):words.slice(0,-count)).join(' ');
   // "ওয়ার্ড এসেছে" is a common speech transcription of "অর্ডার এসেছে".
   // Accept this spelling only in a complete, dated order-arrival count,
   // never as a general synonym or in a command containing other qualifiers.
   const arrival=/^(?:কয়টি|কয়টি|কয়টা|কয়টা|কত|কতটি|কতটা|কতগুলো) (?:ওয়ার্ড|ওয়ার্ড) এসেছে$/u.test(remainder)
    ?remainder.replace(/ওয়ার্ড|ওয়ার্ড/u,'অর্ডার'):remainder;
   const order=recognizeOrderCount(arrival.replace(/ (?:এসেছে|এসেছিল|came in|arrived|were received)$/u,''));
   if(order)return {task:'order-count',status:order.status,language:lang,...period};
   if(reportQuestion(remainder))return {task:'report',language:lang,...period};
  }
 }
 return null;
}

const statusAliases:Record<string,OrderCountStatus>={all:'all',total:'all',মোট:'all',সব:'all',pending:'pending',পেন্ডিং:'pending',অপেক্ষমাণ:'pending',confirmed:'confirmed',confirm:'confirmed',কনফার্ম:'confirmed',কনফার্মড:'confirmed',অনুমোদিত:'confirmed',cancelled:'cancelled',canceled:'cancelled',বাতিল:'cancelled',ক্যানসেল:'cancelled',rejected:'rejected',রিজেক্ট:'rejected',প্রত্যাখ্যাত:'rejected'};
type FollowUp={kind:'period';text:string}|{kind:'all-time'}|{kind:'status';status:OrderCountStatus}|{kind:'product-filter';filter:ProductCountFilter}|{kind:'report'};
export function recognizeFollowUp(raw:string):FollowUp|null{
 let s=normalize(raw);
 if(!s)return null;
 s=s.replace(/^(?:আর |এর মধ্যে |তার মধ্যে |আগেরগুলোর মধ্যে |and |what about |of those )/,'').trim();
 if(patterns.some(([,re])=>re.test(s)))return {kind:'period',text:s};
 if(/^(?:all time|সব সময়|সব সময়|সর্বমোট সময়)$/.test(s))return {kind:'all-time'};
 if(/^(?:sales report|order report|সেলস রিপোর্ট|অর্ডার রিপোর্ট|বিক্রির রিপোর্ট)$/.test(s)&&s!==normalize(raw))return {kind:'report'};
 const stock=s.match(/^(active|সক্রিয়|সক্রিয়|in stock|স্টকে|স্টক আছে|out of stock|স্টক শেষ)(?: (?:কয়টা|কয়টা|কত|কতটি|কয়টি|কয়টি|how many|count|আছে))?$/);
 if(stock){const key=stock[1];return {kind:'product-filter',filter:/^(?:active|সক্রিয়|সক্রিয়)$/.test(key)?'active':/^(?:out of stock|স্টক শেষ)$/.test(key)?'out-of-stock':'in-stock'};}
 const match=s.match(/^([^ ]+)(?: (?:কয়টা|কয়টা|কত|কতটি|কয়টি|কয়টি|how many|count|আছে))?$/);
 const status=match&&statusAliases[match[1]];
 if(status)return {kind:'status',status};
 return null;
}
export function resolveReadFollowUp(raw:string,previous:BusinessInput|null,now=Date.now()):BusinessInput|null{
 const follow=recognizeFollowUp(raw);
 if(!follow||!previous)return null;
 const lang=language(raw);
 if(previous.task==='product-count'){
  if(follow.kind==='product-filter')return {task:'product-count',filter:follow.filter,language:lang};
  return null;
 }
 if(previous.task!=='order-count'&&previous.task!=='report')return null;
 const dates={...(previous.from&&previous.to?{from:previous.from,to:previous.to,...(previous.dateTimezone?{dateTimezone:previous.dateTimezone}:{})}:{})};
 const base:BusinessInput={task:previous.task,language:lang,...(previous.task==='order-count'?{status:previous.status??'all'}:{}),...dates};
 if(follow.kind==='period'){
  const period=recognizeRelativePeriod(follow.text,now);return period?{...base,...period}:null;
 }
 if(follow.kind==='all-time')return {task:base.task,language:lang,...(base.task==='order-count'?{status:base.status}: {})};
 if(follow.kind==='status')return {task:'order-count',status:follow.status,language:lang,...dates};
 if(follow.kind==='report')return {task:'report',language:lang,...dates};
 return null;
}
export function isProductAddQuestion(raw:string):boolean{
 const s=normalize(raw);
 return /^(?:(?:তুমি|আপনি) (?:কি|কী) )?(?:(?:নতুন )?(?:পণ্য|প্রোডাক্ট|প্রডাক্ট|প্রোডাট) (?:যোগ|অ্যাড|এড) (?:করতে পারবে|করতে পারবেন|করতে পারো|করতে পারেন|করো|করুন)|(?:can you |could you |how do i )?add (?:a |new )?products?)$/.test(s);
}
export function simpleConversation(raw:string):string|null{
 const s=normalize(raw),bn=language(raw)==='bn';
 if(isProductAddQuestion(raw)){
  return bn?'হ্যাঁ, Owner বা Admin হলে পণ্য যোগ করতে পারি। পণ্যের নাম ও দাম বলুন; স্টক, SKU, ক্যাটাগরি ও বিবরণ থাকলে সেগুলোও দিন। যেমন: “নীল জুতা, দাম ১২০০ টাকা, স্টক ২০, যোগ করো”। সবকিছু যাচাই করে অনুমোদনের জন্য দেখাব।':'Yes, for an owner or admin. Tell me the product name and price, plus stock, SKU, category and description if known. For example: “add product | Blue shoes | 1200 | 20”. I’ll show you a preview before saving.';
 }
 if(/^(?:hi|hello|hey|হ্যালো|হাই|আসসালামু আলাইকুম|আসসালামুয়ালাইকুম|আসসালামুয়ালাইকুম|কেমন আছ(?:ো|েন)?|how are you|help|what can you do|তুমি কি করতে পারো|তুমি কী করতে পারো|কি করতে পারো|কী করতে পারো|সাহায্য করো|সাহায্য)$/.test(s)){
  return bn?'আমি আপনার BartaCare Copilot, ব্যবসার AI Agent। পণ্য যোগ ও সম্পাদনা, অর্ডার তৈরি ও কনফার্ম, Knowledge আপডেট, কাস্টমারকে মেসেজের খসড়া এবং যাচাইকৃত ব্যবসার রিপোর্ট প্রস্তুত করতে পারি। যেমন: "আজকের কনফার্ম অর্ডার কয়টা?", "ব্যবসার অবস্থা কেমন?", তারপর "গতকাল?"। কোনো মেসেজ বা ব্যবসার পরিবর্তনের আগে আপনার অনুমোদন লাগবে।':'I’m your BartaCare Copilot, a business AI agent. I can prepare product additions and edits, order changes, knowledge updates, customer message drafts and verified business reports. Try “How many confirmed orders today?”, “Business overview”, then “Yesterday?”. Messages and business changes always require your approval.';
 }
 if(/^(?:thanks|thank you|ধন্যবাদ|অনেক ধন্যবাদ)$/.test(s))return bn?'স্বাগতম! আর কোনো ব্যবসার তথ্য জানতে চাইলে বলুন।':'You’re welcome! Ask me any other business question.';
 return null;
}
