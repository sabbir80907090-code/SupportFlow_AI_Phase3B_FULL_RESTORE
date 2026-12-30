import {createHmac,timingSafeEqual} from 'node:crypto';
import {ORDER_COUNT_STATUSES,PRODUCT_COUNT_FILTERS} from './admin-copilot';
import {dateRange,type BusinessInput} from './copilot-business-commands';

type Actor={businessId:string;userId:string;secret:string};
type Token={businessId:string;userId:string;expires:number;input:BusinessInput};
const TTL=20*60_000;
function clean(input:BusinessInput):BusinessInput|null{
 const language=input.language==='bn'?'bn':'en';
 if(input.task==='product-count'){
  const filter=input.filter??'all';if(!PRODUCT_COUNT_FILTERS.includes(filter))return null;
  return {task:'product-count',filter,language};
 }
 if(input.task!=='order-count'&&input.task!=='report')return null;
 if(input.task==='order-count'&&!ORDER_COUNT_STATUSES.includes(input.status??'all'))return null;
 if(input.dateTimezone!==undefined&&input.dateTimezone!=='Asia/Dhaka')return null;
 try{dateRange(input.from,input.to,input.dateTimezone);}catch{return null;}
 return {task:input.task,language,...(input.task==='order-count'?{status:input.status??'all'}:{}),...(input.from&&input.to?{from:input.from,to:input.to,...(input.dateTimezone?{dateTimezone:input.dateTimezone}:{})}: {})};
}
const mac=(body:string,secret:string)=>createHmac('sha256',secret).update('bartacare-copilot-read-context:v1:'+body).digest('base64url');
// This token is an expiring continuation of a read, never an approval token.
export function signReadContext(input:BusinessInput,actor:Actor,now=Date.now()):string|null{
 const verified=clean(input);if(!verified)return null;
 const payload:Token={businessId:actor.businessId,userId:actor.userId,expires:now+TTL,input:verified};
 const body=Buffer.from(JSON.stringify(payload)).toString('base64url');
 return body+'.'+mac(body,actor.secret);
}
export function readReadContext(value:unknown,actor:Actor,now=Date.now()):BusinessInput{
 if(typeof value!=='string'||value.length>2048)throw Error('Invalid read context');
 const [body,sig,...extra]=value.split('.');
 if(extra.length||!body||!sig||!/^[\w-]+$/.test(body)||!/^[\w-]+$/.test(sig))throw Error('Invalid read context');
 const expected=mac(body,actor.secret);
 if(sig.length!==expected.length||!timingSafeEqual(Buffer.from(sig),Buffer.from(expected)))throw Error('Invalid read context');
 let token:Token;try{token=JSON.parse(Buffer.from(body,'base64url').toString());}catch{throw Error('Invalid read context');}
 if(!token||token.businessId!==actor.businessId||token.userId!==actor.userId||!Number.isSafeInteger(token.expires)||token.expires<=now||token.expires>now+TTL||!token.input)throw Error('Read context expired or invalid');
 const verified=clean(token.input);if(!verified)throw Error('Unsupported read context');
 return verified;
}
