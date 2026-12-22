// Shared routing contract. Never import server credentials into client code.
export const KEY_PURPOSES=['shared','customer_chatbot','admin_copilot','backup'] as const;
export type KeyPurpose=typeof KEY_PURPOSES[number];
export type AiRoute='customer_chatbot'|'admin_copilot';
export const PURPOSE_LABELS:Record<KeyPurpose,string>={
 shared:'Shared (both systems)',customer_chatbot:'Customer Chatbot / Inbox',
 admin_copilot:'Admin AI Copilot',backup:'Backup (both systems)'
};
export function isKeyPurpose(value:unknown):value is KeyPurpose{
 return typeof value==='string'&&(KEY_PURPOSES as readonly string[]).includes(value);
}
export type RoutableKey={id:string;purpose:KeyPurpose;priority:number;enabled:boolean;cooldown_until:string|null};
export function keyCanServe(purpose:unknown,route:AiRoute){
 return purpose===route||purpose==='shared'||purpose==='backup';
}
export function routedKeys<T extends RoutableKey>(keys:readonly T[],route:AiRoute,now=Date.now()):T[]{
 const rank=(p:KeyPurpose)=>p===route?0:p==='shared'?1:2;
 return keys.filter(k=>k.enabled&&keyCanServe(k.purpose,route)&&
  (k.cooldown_until===null||(Number.isFinite(Date.parse(k.cooldown_until))&&Date.parse(k.cooldown_until)<=now)))
  .sort((a,b)=>rank(a.purpose)-rank(b.purpose)||a.priority-b.priority||a.id.localeCompare(b.id));
}
export type HealthStatus='ready'|'rate_limited'|'auth_error'|'unavailable'|'invalid_response'|'http_error'|'credential_invalid';
export function httpHealth(status:number):HealthStatus{
 return status===429?'rate_limited':status===401||status===403?'auth_error':
  status===408||status===425||status>=500?'unavailable':'http_error';
}
export function healthCooldown(status:HealthStatus,retryAfter:string|null,now=Date.now()):string|null{
 let ms=status==='rate_limited'?60_000:status==='auth_error'||status==='credential_invalid'?300_000:status==='unavailable'?30_000:0;
 if(status==='rate_limited'&&retryAfter){
  const seconds=/^\d+(?:\.\d+)?$/.test(retryAfter.trim())?Number(retryAfter)*1000:Date.parse(retryAfter)-now;
  if(Number.isFinite(seconds))ms=Math.min(24*60*60*1000,Math.max(ms,seconds));
 }
 return ms?new Date(now+ms).toISOString():null;
}
