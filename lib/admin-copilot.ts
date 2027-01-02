import type {BusinessInput, BusinessTask} from './copilot-business-commands';
import {createHmac,randomUUID,timingSafeEqual} from 'node:crypto';

export const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type Intent={action:'message';identifier:string;text:string}|{action:'stockout';text:string}|{action:'clarify';text:string}|AiBusinessReadIntent|AiBusinessWriteIntent;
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
// A model only selects a fixed read capability. No model-supplied tenant ID,
// arbitrary SQL, result text, write action, or unsupported parameter is accepted.
export const AI_READ_TOOLS=['overview','product-count','product-list','product-detail','customer-count','order-count','order-status','report','knowledge-count','knowledge-list','knowledge-files','knowledge-detail','conversation-count','message-count','history'] as const;
export type AiReadTool=typeof AI_READ_TOOLS[number];
export const PRODUCT_COUNT_FILTERS=['all','active','in-stock','out-of-stock'] as const;
export type ProductCountFilter=typeof PRODUCT_COUNT_FILTERS[number];
export type AiBusinessReadIntent={action:'business-read';tool:AiReadTool;workspace:string|null;language:'bn'|'en';identifier?:string;status?:OrderCountStatus;filter?:ProductCountFilter;from?:string;to?:string};
const literal=(s:string)=>normalizeIdentifier(s.normalize('NFKC')).toLowerCase().replace(/\s+/g,' ');
export const sameWorkspaceName=(a:string,b:string)=>literal(a)===literal(b);
function copied(value:unknown,command:string,max=160){
 if(!validText(value,max))throw Error('Missing or invalid read parameter');
 const v=value.trim(),source=literal(command),needle=literal(v);
 let offset=source.indexOf(needle);
 if(offset<0)throw Error('Read parameter was not supplied by the user');
 // A number may occur earlier inside a longer one (e.g. stock 20 in price 1200).
 if(/^#?\+?[0-9][0-9 .-]*$/.test(needle)){
  while(offset>=0&&(/[0-9+#.-]/.test(source[offset-1]??'')||/[0-9.-]/.test(source[offset+needle.length]??'')))offset=source.indexOf(needle,offset+1);
  if(offset<0)throw Error('Partial read identifier');
 }
 return v;
}
// Independently recognize common explicit named-workspace suffixes. A model
// omitting the name must not silently read the selected workspace instead.
export function namedWorkspaceSuffix(command:string):{name:string;command:string}|null{
 const s=command.normalize('NFKC').replace(/[?!.।]+$/g,'').trim();
 const named=s.match(/\b(?:in|for|at)\s+(?:workspace|business|shop|store)\s+(?:named\s+)?["']?([^"'?!.]{1,80})["']?$/i);
 const bangla=s.match(/\b([A-Za-z0-9][A-Za-z0-9._-]{0,79})\s+(?:এ|তে)$/u);
 const english=s.match(/\b(?:in|at)\s+["']?([A-Za-z0-9][A-Za-z0-9._-]{0,79})["']?$/i);
 const match=named??bangla??english;
 const name=(match?.[1]??'').trim();
 if(!match||!name||/^(?:this|my|our|the|stock|catalog|catalogue|knowledge|products?|orders?|inbox|analytics|workspace|business|shop|store|database|all)$/i.test(name))return null;
 const stripped=s.slice(0,match.index??0).trim();
 return stripped?{name,command:stripped}:null;
}
export function explicitWorkspaceHint(command:string):string|null{return namedWorkspaceSuffix(command)?.name??null;}
function parseBusinessReadIntent(data:Record<string,unknown>,command:string):AiBusinessReadIntent{
 if(typeof data.tool!=='string'||!AI_READ_TOOLS.includes(data.tool as AiReadTool))throw Error('Unsupported read tool');
 const tool=data.tool as AiReadTool;
 const allowed=new Set(['action','tool','workspace']);
 const identifierTools:AiReadTool[]=['product-detail','order-status','knowledge-detail','history'];
 if(identifierTools.includes(tool))allowed.add('identifier');
 if(tool==='order-count')allowed.add('status');
 if(tool==='product-count')allowed.add('filter');
 if(tool==='report'||tool==='order-count'){allowed.add('from');allowed.add('to');}
 if(Object.keys(data).some(k=>!allowed.has(k)))throw Error('Unexpected read parameter');
 if(data.workspace!==null&&!validText(data.workspace,120))throw Error('Invalid workspace scope');
 let workspace=data.workspace===null?null:copied(data.workspace,command,120);
 const hint=explicitWorkspaceHint(command);
 if(hint){
  if(workspace&&!sameWorkspaceName(hint,workspace))throw Error('Conflicting workspace scope');
  workspace=hint;
 }
 const intent:AiBusinessReadIntent={action:'business-read',tool,workspace,language:/[\u0980-\u09ff]/.test(command)||/\b(?:koy|koyta|koto|ache|ase|bolo|dekhao)\b/i.test(command)?'bn':'en'};
 if(identifierTools.includes(tool)){
  intent.identifier=copied(data.identifier,command);
  if((tool==='order-status'||tool==='history')&&!isRecipientIdentifier(normalizeIdentifier(intent.identifier)))throw Error('Use an exact order, phone or conversation identifier');
  if(tool==='order-status'&&!UUID.test(intent.identifier)&&!/^#?\d{1,20}$/.test(normalizeIdentifier(intent.identifier)))throw Error('Use an exact order number or ID');
 }
 if(tool==='order-count'){
  if(typeof data.status!=='string'||!ORDER_COUNT_STATUSES.includes(data.status as OrderCountStatus))throw Error('Unsupported order status');
  intent.status=data.status as OrderCountStatus;
 }
 if(tool==='product-count'){
  if(typeof data.filter!=='string'||!PRODUCT_COUNT_FILTERS.includes(data.filter as ProductCountFilter))throw Error('Unsupported product filter');
  intent.filter=data.filter as ProductCountFilter;
 }
 const temporal=/\b(?:today|yesterday|tomorrow|last\s+(?:(?:[0-9]+\s+)?(?:weeks?|months?|years?|days?))|past\s+[0-9]+\s+days?|this\s+(?:week|month|year)|recent(?:ly)?)\b|আজ|গতকাল|আগামীকাল|গত\s*(?:সপ্তাহ|মাস|বছর|[০-৯0-9]+\s*দিন)|শেষ\s*[০-৯0-9]+\s*দিন|এই\s*(?:সপ্তাহ|মাস|বছর)/i.test(command);
 if(temporal)throw Error('Ask with explicit start and end dates');
 const inputHasDates=/\d{4}-\d{2}-\d{2}/.test(normalizeIdentifier(command));
 if(data.from!==undefined||data.to!==undefined||inputHasDates){
  if(tool!=='order-count'&&tool!=='report')throw Error('Date filter unsupported');
  const from=copied(data.from,command,10),to=copied(data.to,command,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to))throw Error('Use explicit YYYY-MM-DD dates');
  intent.from=from;intent.to=to;
 }
 return intent;
}
// Model-generated writes are proposals only. All supplied values must come
// from the current user command; the server still signs an exact preview.
export type AiBusinessWriteIntent={action:'business-write';workspace:string|null;input:BusinessInput};
const writeFields={
 'product-add':['value','amount','stock','currency','sku','category','details','active'],
 'product-edit':['identifier','value','amount','stock','currency','sku','category','details','active'],
 'price':['identifier','value'],'stock':['identifier','value'],
 'order-create':['identifier','details','amount','currency'],
 'order-confirm':['identifier'],'order-cancel':['identifier'],
 'knowledge-add':['value','details','category'],'knowledge-edit':['identifier','value','details','category'],'knowledge-delete':['identifier'],
 'ai-enabled':['value'],'ai-prompt':['details']
} as const;
function parseBusinessWriteIntent(data:Record<string,unknown>,command:string):AiBusinessWriteIntent{
 if(typeof data.tool!=='string'||!Object.hasOwn(writeFields,data.tool))throw Error('Unsupported write tool');
 const tool=data.tool as keyof typeof writeFields;
 const fields=writeFields[tool] as readonly string[];
 const allowed=new Set(['action','tool','workspace',...fields]);
 if(Object.keys(data).some(k=>!allowed.has(k)))throw Error('Unexpected write parameter');
 const hint=explicitWorkspaceHint(command);
 if(data.workspace!==null&&!validText(data.workspace,120))throw Error('Invalid workspace scope');
 let workspace=data.workspace===null?null:copied(data.workspace,command,120);
 if(hint){if(workspace&&!sameWorkspaceName(workspace,hint))throw Error('Conflicting workspace scope');workspace=hint;}
 const input:BusinessInput={task:tool as BusinessTask,language:/[\u0980-\u09ff]/.test(command)?'bn':'en'};
 // No history, guessed identifiers, or model-generated text in mutable values.
 for(const k of fields){
  if(data[k]===undefined||data[k]===null)continue;
  if((k==='active'||tool==='ai-enabled'&&k==='value')){
   const v=data[k];
   if(v!=='true'&&v!=='false')throw Error('Invalid on/off value');
   const on=/(?:\benable\b|\bactivate\b|\bactive\b|\bturn on\b|চালু|সক্রিয়|সক্রিয়)/i.test(command);
   const off=/(?:\bdisable\b|\bdeactivate\b|\binactive\b|\bturn off\b|বন্ধ|নিষ্ক্রিয়|নিষ্ক্রিয়)/i.test(command);
   if(on===off||v==='true'&&!on||v==='false'&&!off)throw Error('On/off preference was not explicit');
   Object.assign(input,{[k]:v});
   continue;
  }
  const max=k==='details'?tool==='ai-prompt'?8000:tool.startsWith('knowledge-')?12000:5000:k==='sku'?80:k==='category'?100:k==='currency'?3:k==='amount'||k==='stock'||(k==='value'&&(tool==='price'||tool==='stock'))?20:160;
  Object.assign(input,{[k]:copied(data[k],command,max)});
 }
 // Incomplete product proposals may return a draft, never an approval.
 if(tool==='product-edit'&&(!input.identifier||!fields.some(k=>k!=='identifier'&&Object.hasOwn(input,k))))throw Error('Provide product and exact changes');
 if(['price','stock','order-confirm','order-cancel','knowledge-edit','knowledge-delete'].includes(tool)&&!input.identifier)throw Error('Provide exact identifier');
 if((tool==='order-confirm'||tool==='order-cancel')&&input.identifier&&!UUID.test(input.identifier)&&!/^#?\d{1,20}$/.test(normalizeIdentifier(input.identifier)))throw Error('Use exact order number');
 if((tool==='price'||tool==='stock'||tool==='ai-enabled')&&!input.value)throw Error('Provide exact value');
 if(tool==='order-create'&&!input.details||tool.startsWith('knowledge-')&&tool!=='knowledge-delete'&&(!input.value||!input.details)||tool==='ai-prompt'&&!input.details)throw Error('Provide exact content');
 return {action:'business-write',workspace,input};
}
export function parseIntent(raw:string,command:string):Intent{
 const data=JSON.parse(raw) as Record<string,unknown>;
 if(!data||typeof data!=='object'||Array.isArray(data))throw Error('Invalid AI response');
 if(data.action==='business-read')return parseBusinessReadIntent(data,command);
 if(data.action==='business-write')return parseBusinessWriteIntent(data,command);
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
