import {createHash,randomBytes} from 'node:crypto';

const MAX_AMOUNT=999999999999.99; // orders.total_amount numeric(14,2)
export const websiteOrderPaymentStatuses=['unknown','unpaid','pending','authorized','paid','partially_paid','failed','refunded','partially_refunded'] as const;
export type WebsiteOrderPaymentStatus=typeof websiteOrderPaymentStatuses[number];
export type WebsiteOrderItem={name:string;quantity:number;unitPrice:number;sku?:string};
export type WebsiteOrderInput={
 externalOrderId:string; customer:{name:string;phone:string|null;email:string|null;address:string|null};
 items:WebsiteOrderItem[];currency:string;totalAmount:number;paymentStatus:WebsiteOrderPaymentStatus;
};
export const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function record(value:unknown,allowed:readonly string[],label:string):Record<string,unknown>{
 if(value===null||typeof value!=='object'||Array.isArray(value))throw Error('Invalid '+label);
 const result=value as Record<string,unknown>;
 if(Object.keys(result).some(key=>!allowed.includes(key)))throw Error('Unsupported '+label+' field');
 return result;
}
function requiredText(value:unknown,max:number,label:string,allowNewlines=false):string{
 if(typeof value!=='string'||!value.trim()||value.length>max|| (allowNewlines?/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/:/[\u0000-\u001f\u007f]/).test(value))throw Error('Invalid '+label);
 return value.trim();
}
function optionalText(value:unknown,max:number,label:string,allowNewlines=false):string|null{
 if(value===undefined||value===null||typeof value==='string'&&!value.trim())return null;
 return requiredText(value,max,label,allowNewlines);
}
function price(value:unknown,label:string):number{
 if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>MAX_AMOUNT||Number(value.toFixed(2))!==value)throw Error('Invalid '+label);
 return value;
}
export function normalizeWebsiteOrder(input:unknown):WebsiteOrderInput{
 const body=record(input,['externalOrderId','customer','items','currency','totalAmount','paymentStatus'],'order');
 const externalOrderId=requiredText(body.externalOrderId,200,'external order ID');
 const person=record(body.customer,['name','phone','email','address'],'customer');
 const name=requiredText(person.name,160,'customer name');
 const rawPhone=optionalText(person.phone,40,'phone');
 const phone=rawPhone?.replace(/[ ()-]/g,'')??null;
 if(phone!==null&&!/^\+?\d{7,15}$/.test(phone))throw Error('Invalid phone');
 const email=optionalText(person.email,254,'email');
 if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error('Invalid email');
 const address=optionalText(person.address,1000,'delivery address',true);
 if(!Array.isArray(body.items)||body.items.length<1||body.items.length>20)throw Error('Items must contain 1–20 products');
 const items=body.items.map(item=>{
  const value=record(item,['name','quantity','unitPrice','sku'],'item');
  const name=requiredText(value.name,100,'item name');
  const quantity=value.quantity;
  if(typeof quantity!=='number'||!Number.isInteger(quantity)||quantity<1||quantity>10000)throw Error('Invalid item quantity');
  const unitPrice=price(value.unitPrice,'unit price');
  const sku=optionalText(value.sku,80,'SKU');
  return {name,quantity,unitPrice,...(sku?{sku}:{})};
 });
 const currency=requiredText(body.currency,3,'currency').toUpperCase();
 if(!/^[A-Z]{3}$/.test(currency))throw Error('Invalid currency');
 const totalAmount=price(body.totalAmount,'order total');
 const paymentStatus=body.paymentStatus??'unknown';
 if(typeof paymentStatus!=='string'||!(websiteOrderPaymentStatuses as readonly string[]).includes(paymentStatus))throw Error('Unsupported payment status');
 return {externalOrderId,customer:{name,phone,email,address},items,currency,totalAmount,paymentStatus:paymentStatus as WebsiteOrderPaymentStatus};
}
export function createWebsiteOrderToken(){return 'bcwo_'+randomBytes(32).toString('base64url');}
export function readWebsiteOrderToken(authorization:string|null):string|null{return authorization?.match(/^Bearer (bcwo_[A-Za-z0-9_-]{43})$/)?.[1]??null;}
export function hashWebsiteOrderToken(token:string){return createHash('sha256').update(token,'utf8').digest('hex');}
export class WebsiteOrderBodyError extends Error{
 constructor(message:string,public status:number){super(message)}
}
export async function readBoundedJson(req:Request,maxBytes:number):Promise<unknown>{
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')??''))throw new WebsiteOrderBodyError('JSON content type required',415);
 const length=req.headers.get('content-length');
 if(length&&(!/^\d+$/.test(length)||Number(length)>maxBytes))throw new WebsiteOrderBodyError('Request too large',413);
 const reader=req.body?.getReader();
 if(!reader)throw new WebsiteOrderBodyError('Invalid JSON',400);
 const decoder=new TextDecoder('utf-8',{fatal:true});
 let size=0,raw='';
 try{
  while(true){
   const {value,done}=await reader.read();if(done)break;
   size+=value.length;
   if(size>maxBytes){await reader.cancel().catch(()=>{});throw new WebsiteOrderBodyError('Request too large',413);}
   raw+=decoder.decode(value,{stream:true});
  }
  raw+=decoder.decode();
  return JSON.parse(raw);
 }catch(e){if(e instanceof WebsiteOrderBodyError)throw e;throw new WebsiteOrderBodyError('Invalid JSON',400);}
 finally{reader.releaseLock();}
}
