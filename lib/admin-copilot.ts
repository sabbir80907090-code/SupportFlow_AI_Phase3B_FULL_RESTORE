import {createHmac,randomUUID,timingSafeEqual} from 'node:crypto';

export const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const canUseCopilot=(role:unknown)=>role==='owner'||role==='admin';
export type Intent={action:'message';identifier:string;text:string}|{action:'stockout';text:string}|{action:'clarify';text:string};
export type StockEvidence={orderId:string;productId:string};
export type Approval={businessId:string;userId:string;conversationId:string;channel:string;senderId:string;text:string;requestId:string;expiresAt:number;stock?:StockEvidence};
export function validText(text:unknown,max=2000):text is string{return typeof text==='string'&&text.trim().length>0&&text.length<=max;}
export function normalizeIdentifier(value:string){return value.replace(/[০-৯]/g,d=>String('০১২৩৪৫৬৭৮৯'.indexOf(d))).trim();}
export function isRecipientIdentifier(identifier:string){return /^(?:#?[0-9]{1,20}|\+?[0-9][0-9 -]{5,22})$/.test(identifier)||UUID.test(identifier);}
// Read-only order questions use a conservative local grammar. Unknown filters
// (dates, product names, customer names, delivery status, etc.) never silently
// turn into an all-time count. The model does not generate the count.
export const ORDER_COUNT_STATUSES=['all','pending','confirmed','cancelled','rejected'] as const;
export type OrderCountStatus=typeof ORDER_COUNT_STATUSES[number];
export type OrderCountQuestion={status:OrderCountStatus;language:'bn'|'en'};
const orderWords=new Set(['order','orders','অর্ডার','অর্ডারের','অর্ডারগুলো','অর্ডারগুলি']);
const countWords=new Set(['many','count','number','total','কয়','কয়','কয়টা','কয়টা','কয়টি','কয়টি','কত','কতো','কতটি','কতটা','কতগুলো','কতগুলি','মোট','সংখ্যা','koy','koyta','koto','kotota']);
const fillers=new Set(['how','of','the','all','my','our','in','this','workspace','business','do','i','we','have','are','is','there','please','tell','me','show','what','current','currently','টা','টি','খানা','আছে','আসে','হয়েছে','হয়েছে','হল','আমার','আমাদের','এই','ব্যবসায়','ব্যবসায়','ওয়ার্কস্পেসে','ওয়ার্কস্পেসে','মধ্যে','দেখাও','বলো','বলুন','জানাও','জানান','জানতে','চাই','ache','ase','acche','ta','ti','amar','amader','ase']);
const statusWords:Record<string,OrderCountStatus>={
 pending:'pending','পেন্ডিং':'pending','অপেক্ষমাণ':'pending','অপেক্ষায়':'pending',
 confirmed:'confirmed',confirm:'confirmed',approved:'confirmed','কনফার্ম':'confirmed','কনফার্মড':'confirmed','অনুমোদিত':'confirmed',
 cancelled:'cancelled',canceled:'cancelled',cancel:'cancelled','বাতিল':'cancelled','ক্যানসেল':'cancelled','ক্যান্সেল':'cancelled',
 rejected:'rejected',reject:'rejected','রিজেক্ট':'rejected','প্রত্যাখ্যাত':'rejected',
};
export function recognizeOrderCount(command:string):OrderCountQuestion|null{
 const words=command.normalize('NFKC').toLowerCase().replace(/[?!.。।]+/g,' ').trim().split(/\s+/);
 if(!words.some(w=>orderWords.has(w))||!words.some(w=>countWords.has(w)))return null;
 const statuses=new Set<OrderCountStatus>();
 for(const word of words){
  if(Object.hasOwn(statusWords,word)){statuses.add(statusWords[word]);continue;}
  if(!orderWords.has(word)&&!countWords.has(word)&&!fillers.has(word))return null;
 }
 if(statuses.size>1)return null;
 return {status:[...statuses][0]??'all',language:/[\u0980-\u09ff]/.test(command)||words.some(w=>['koy','koyta','koto','kotota'].includes(w))?'bn':'en'};
}
export function formatOrderCount(question:OrderCountQuestion,count:number){
 if(!Number.isSafeInteger(count)||count<0)throw Error('Invalid order count');
 const en={all:'total',pending:'pending',confirmed:'confirmed',cancelled:'cancelled',rejected:'rejected'}[question.status];
 const bn={all:'মোট',pending:'পেন্ডিং',confirmed:'কনফার্ম',cancelled:'বাতিল',rejected:'রিজেক্ট করা'}[question.status];
 const value=count.toLocaleString(question.language==='bn'?'bn-BD':'en-US');
 return question.language==='bn'?'আপনার এই Workspace-এ '+bn+' '+value+'টি অর্ডার আছে।':'Your workspace has '+value+' '+en+' order'+(count===1?'':'s')+'.';
}
export function parseIntent(raw:string,command:string):Intent{
 const data=JSON.parse(raw) as Record<string,unknown>;
 if(!data||typeof data!=='object')throw Error('Invalid AI response');
 const text=typeof data.text==='string'?data.text.trim():'';
 if(data.action==='message'){
  const identifier=typeof data.identifier==='string'?normalizeIdentifier(data.identifier):'';
  // An AI-generated or invented recipient can never reach the database.
  if(!isRecipientIdentifier(identifier))throw Error('Invalid recipient identifier');
  const supplied=normalizeIdentifier(command);
  const offset=supplied.indexOf(identifier);
  const before=offset>0?supplied[offset-1]:'';
  const after=offset>=0?supplied[offset+identifier.length]??'':'';
  if(offset<0||/[0-9+#-]/.test(before)||/[0-9-]/.test(after)||!validText(text))throw Error('Recipient not explicitly provided');
  return {action:'message',identifier,text};
 }
 if(data.action==='stockout')return {action:'stockout',text:validText(text)?text:''};
 if(data.action==='clarify'&&validText(text,600))return {action:'clarify',text};
 throw Error('Unsupported AI response');
}
export function phoneVariants(identifier:string){
 const n=identifier.replace(/[ -]/g,'');
 const values=new Set([n,identifier]);
 const local=n.match(/^(?:\+?88)?(01[3-9]\d{8})$/)?.[1];
 if(local){values.add(local);values.add('+88'+local);values.add('88'+local);}
 return [...values];
}
function mac(payload:string,secret:string){return createHmac('sha256',secret).update('bartacare-copilot:v1:'+payload).digest('base64url');}
export function signApproval(input:Omit<Approval,'requestId'|'expiresAt'>,secret:string,now=Date.now()){
 const approval:Approval={...input,requestId:randomUUID(),expiresAt:now+10*60*1000};
 const payload=Buffer.from(JSON.stringify(approval)).toString('base64url');
 return payload+'.'+mac(payload,secret);
}
export function readApproval(token:unknown,secret:string,businessId:string,userId:string,now=Date.now()):Approval{
 if(typeof token!=='string'||token.length>12000)throw Error('Invalid approval');
 const parts=token.split('.');
 if(parts.length!==2||!parts.every(p=>/^[A-Za-z0-9_-]+$/.test(p)))throw Error('Invalid approval');
 const [payload,signature]=parts,expected=mac(payload,secret);
 if(signature.length!==expected.length||!timingSafeEqual(Buffer.from(signature),Buffer.from(expected)))throw Error('Invalid approval');
 const p=JSON.parse(Buffer.from(payload,'base64url').toString()) as Approval;
 if(p.businessId!==businessId||p.userId!==userId||!UUID.test(p.conversationId)||!UUID.test(p.requestId)||!validText(p.text,p.channel==='messenger'?2000:4096)||!Number.isSafeInteger(p.expiresAt)||p.expiresAt<=now)throw Error('Approval expired or invalid');
 return p;
}
export const isOutOfStock=(stock:unknown)=>typeof stock==='number'&&Number.isInteger(stock)&&stock===0;
