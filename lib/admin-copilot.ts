import {createHmac,randomUUID,timingSafeEqual} from 'node:crypto';

export const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const canUseCopilot=(role:unknown)=>role==='owner'||role==='admin';
export type Intent={action:'message';identifier:string;text:string}|{action:'stockout';text:string}|{action:'clarify';text:string};
export type StockEvidence={orderId:string;productId:string};
export type Approval={businessId:string;userId:string;conversationId:string;channel:string;senderId:string;text:string;requestId:string;expiresAt:number;stock?:StockEvidence};
export function validText(text:unknown,max=2000):text is string{return typeof text==='string'&&text.trim().length>0&&text.length<=max;}
export function normalizeIdentifier(value:string){return value.replace(/[০-৯]/g,d=>String('০১২৩৪৫৬৭৮৯'.indexOf(d))).trim();}
export function isRecipientIdentifier(identifier:string){return /^(?:#?[0-9]{1,20}|\+?[0-9][0-9 -]{5,22})$/.test(identifier)||UUID.test(identifier);}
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
