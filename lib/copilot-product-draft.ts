import {createHmac,timingSafeEqual} from 'node:crypto';
import type {BusinessInput} from './copilot-business-commands';
import {normalizeIdentifier} from './admin-copilot';
type Actor={businessId:string;userId:string;secret:string};
const ttl=600000;
const keys={value:160,amount:20,stock:20,currency:3,sku:80,category:100,details:5000,active:5} as const;
function clean(input:BusinessInput):BusinessInput{
 if(input.task!=='product-add')throw Error('Invalid product draft');
 const result:BusinessInput={task:'product-add',language:input.language==='bn'?'bn':'en'};
 for(const [key,max] of Object.entries(keys)){
  const v=input[key as keyof typeof keys];
  if(v===undefined)continue;
  if(typeof v!=='string'||v.length>max)throw Error('Invalid product draft');
  Object.assign(result,{[key]:v});
 }
 return result;
}
const mac=(body:string,secret:string)=>createHmac('sha256',secret).update('bartacare-product-draft:v1:'+body).digest('base64url');
// Drafts are actor-scoped, short-lived, and cannot be used as approval tokens.
export function signProductDraft(input:BusinessInput,actor:Actor,now=Date.now()){
 const body=Buffer.from(JSON.stringify({input:clean(input),businessId:actor.businessId,userId:actor.userId,expires:now+ttl})).toString('base64url');
 return body+'.'+mac(body,actor.secret);
}
export function readProductDraft(token:unknown,actor:Actor,now=Date.now()):BusinessInput{
 if(typeof token!=='string'||token.length>30000)throw Error('Invalid product draft');
 const [body,sig,...extra]=token.split('.');
 if(extra.length||!body||!sig||!/^[-\w]+$/.test(body)||!/^[-\w]+$/.test(sig))throw Error('Invalid product draft');
 const expected=mac(body,actor.secret);
 if(sig.length!==expected.length||!timingSafeEqual(Buffer.from(sig),Buffer.from(expected)))throw Error('Invalid product draft');
 const p=JSON.parse(Buffer.from(body,'base64url').toString());
 if(p.businessId!==actor.businessId||p.userId!==actor.userId||!Number.isSafeInteger(p.expires)||p.expires<=now||p.expires>now+ttl)throw Error('Expired product draft');
 return clean(p.input);
}
// Bounded explicit labeled fields, or a name followed by labeled price/stock.
// Any unrelated/compound instruction falls through to ordinary interpretation.
export function continueProductDraft(input:BusinessInput,raw:string):BusinessInput|null{
 if(!raw.trim()||raw.length>1600)return null;
 const fields=raw.trim().replace(/[।.!?]+$/,'').split(/\s*[,;\n]\s*/);
 const next=clean(input);
 const seen=new Set<string>();
 for(let i=0;i<fields.length;i++){
  const part=fields[i].trim();
  const normalized=normalizeIdentifier(part);
  let m=normalized.match(/^(?:price|দাম)\s*[:=]?\s*(\d+(?:\.\d{1,2})?)\s*(?:টাকা|BDT)?$/i);
  let key: keyof typeof keys|undefined,value:string|undefined;
  if(m){key='amount';value=m[1];}
  else if((m=normalized.match(/^(?:stock|স্টক)\s*[:=]?\s*(\d+)\s*(?:টি|টা)?$/i))){key='stock';value=m[1];}
  else if((m=part.match(/^(?:name|নাম|product|পণ্যের নাম)\s*[:=]\s*(.+)$/i))){key='value';value=m[1];}
  else if(i===0&&fields.length>1&&!next.value&&/^(?:price|দাম|stock|স্টক)\s*[:=]?\s*[০-৯0-9]/i.test(fields[1])&&part.length<=160&&!/[?!]/.test(part)){key='value';value=part;}
  if(!key||value===undefined||seen.has(key)||value.length>keys[key])return null;
  seen.add(key);Object.assign(next,{[key]:value});
 }
 return seen.size?next:null;
}
