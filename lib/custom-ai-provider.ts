import {resolve4,resolve6} from 'node:dns/promises';
import {request} from 'node:https';
import {BlockList,isIP} from 'node:net';

const MAX_REQUEST=20_000_000,MAX_RESPONSE=2_000_000;
const blocked4=new BlockList();
for(const [address,prefix] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]] as const)blocked4.addSubnet(address,prefix,'ipv4');
const global6=new BlockList();global6.addSubnet('2000::',3,'ipv6');
const blocked6=new BlockList();
for(const [address,prefix] of [['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]] as const)blocked6.addSubnet(address,prefix,'ipv6');
export function isPublicCustomAddress(ip:string){
 const family=isIP(ip);
 return family===4?!blocked4.check(ip,'ipv4'):family===6&&global6.check(ip,'ipv6')&&!blocked6.check(ip,'ipv6');
}
export function normalizeCustomBaseUrl(value:unknown){
 const invalid='Enter a public HTTPS API base URL without credentials, query or fragment';
 if(typeof value!=='string'||value.length>2048)throw Error(invalid);
 // A pasted URL can contain invisible surrounding whitespace (e.g. NBSP).
 // Trim only the edges; validate the entire remaining destination as before.
 const cleaned=value.trim();
 if(!/^https:\/\//i.test(cleaned)||/[?#\\\s]/.test(cleaned))throw Error(invalid);
 const raw=cleaned.match(/^https:\/\/([^/]+)(\/.*)?$/i);
 if(!raw||raw[1].includes('@')||raw[1].includes(':')||raw[2]?.split('/').some(p=>p==='.'||p==='..'||!/^[A-Za-z0-9._~-]*$/.test(p)))throw Error('Use a canonical public HTTPS API base URL without custom ports');
 const u=new URL(cleaned),host=u.hostname;
 if(u.protocol!=='https:'||u.username||u.password||u.port||isIP(host)||!host.includes('.')||host.endsWith('.')||!/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/i.test(host)||/\.(?:local|internal|localhost|test|invalid|onion|home|arpa)$/i.test(host))throw Error('Use a public HTTPS API hostname');
 return u.origin+u.pathname.replace(/\/+$/,'');
}
export function validCustomModel(id:unknown):id is string{
 return typeof id==='string'&&id.length>=2&&id.length<=100&&/^[A-Za-z0-9@][A-Za-z0-9._:/@+-]*$/.test(id)&&!id.split('/').some(p=>!p||p==='.'||p==='..');
}
export function normalizeCustomProviderName(value:unknown){
 if(typeof value!=='string'||value.trim().length<1||value.trim().length>80||/[\u0000-\u001f\u007f]/.test(value))throw Error('Enter a custom provider name (1–80 characters)');
 return value.trim();
}
export function validCustomKey(value:unknown):value is string{return typeof value==='string'&&value.length>=8&&value.length<=512&&/^[!-~]+$/.test(value);}
type Dependencies={resolve4:typeof resolve4;resolve6:typeof resolve6;request:typeof request};
const normalDeps={resolve4,resolve6,request};
function withAbort<T>(promise:Promise<T>,signal:AbortSignal):Promise<T>{
 return new Promise((resolve,reject)=>{
  const aborted=()=>reject(new DOMException('Custom provider timed out','TimeoutError'));
  if(signal.aborted){aborted();return;}
  signal.addEventListener('abort',aborted,{once:true});
  promise.then(resolve,reject).finally(()=>signal.removeEventListener('abort',aborted));
 });
}
async function addresses(host:string,signal:AbortSignal,deps:Dependencies){
 const lookup=(p:Promise<string[]>)=>p.catch((e:NodeJS.ErrnoException)=>{if(e.code==='ENODATA'||e.code==='ENOTFOUND')return [];throw Error('Unable to resolve custom provider');});
 const [v4,v6]=await withAbort(Promise.all([lookup(deps.resolve4(host)),lookup(deps.resolve6(host))]),signal);
 if(v4.some(ip=>isIP(ip)!==4||!isPublicCustomAddress(ip))||v6.some(ip=>isIP(ip)!==6||!isPublicCustomAddress(ip))||v4.length+v6.length===0||v4.length+v6.length>64)throw Error('Custom provider DNS must resolve only to public IP addresses');
 return v4.length?{address:v4[0],family:4}:{address:v6[0],family:6};
}
/** Server-only: custom destination must pass validation on EVERY request. No
 * redirect, proxy, reusable socket or resolver-selected address can receive
 * the API key. The original host remains the TLS SNI/certificate target. */
export async function customOpenAiRequest(baseUrl:string,apiKey:string,endpoint:'models'|'chat/completions',body?:unknown,timeoutMs=12000,deps:Dependencies=normalDeps):Promise<Response>{
 const base=normalizeCustomBaseUrl(baseUrl);
 if(!validCustomKey(apiKey))throw Error('Invalid custom provider API key');
 if(endpoint!=='models'&&endpoint!=='chat/completions'||endpoint==='models'&&body!==undefined||endpoint==='chat/completions'&&body===undefined)throw Error('Unsupported custom provider endpoint');
 const u=new URL(base+'/'+endpoint),signal=AbortSignal.timeout(Math.max(1000,Math.min(30000,timeoutMs)));
 const raw=body===undefined?undefined:JSON.stringify(body);
 if(raw!==undefined&&Buffer.byteLength(raw)>MAX_REQUEST)throw Error('Custom provider request is too large');
 const {address,family}=await addresses(u.hostname,signal,deps);
 return await new Promise<Response>((resolve,reject)=>{
  const headers:Record<string,string>={authorization:'Bearer '+apiKey,accept:'application/json','accept-encoding':'identity'};
  if(raw!==undefined){headers['content-type']='application/json';headers['content-length']=String(Buffer.byteLength(raw));}
  const req=deps.request(u,{method:raw===undefined?'GET':'POST',agent:false,family,...{autoSelectFamily:false},signal,servername:u.hostname,rejectUnauthorized:true,
   lookup:(_host,options,callback)=>{if(options.all)callback(null,[{address,family}]);else callback(null,address,family);},headers},res=>{
   const status=res.statusCode??0;
   if(status>=300&&status<400){res.destroy();reject(Error('Custom provider redirects are not allowed'));return;}
   if(status<200||status>599){res.destroy();reject(Error('Invalid custom provider response'));return;}
   if(status<200||status>=300){res.destroy();resolve(new Response(null,{status}));return;}
   const type=String(res.headers['content-type']??'').split(';')[0].trim().toLowerCase();
   if(type!=='application/json'&&!type.endsWith('+json')||res.headers['content-encoding']&&res.headers['content-encoding']!=='identity'){res.destroy();reject(Error('Custom provider must return JSON'));return;}
   let bytes=0;const chunks:Buffer[]=[];
   res.on('data',(chunk:Buffer)=>{bytes+=chunk.length;if(bytes>MAX_RESPONSE){res.destroy();req.destroy(Error('Custom provider response is too large'));reject(Error('Custom provider response is too large'));return;}chunks.push(chunk);});
   res.on('end',()=>{if(bytes>MAX_RESPONSE)return;try{resolve(new Response(status===204||status===205?null:Buffer.concat(chunks),{status,headers:{'content-type':'application/json'}}));}catch{reject(Error('Invalid custom provider response'));}});
   res.on('error',reject);res.on('aborted',()=>reject(Error('Custom provider response interrupted')));
  });
  req.on('error',reject);req.end(raw);
 });
}
export async function discoverCustomModels(baseUrl:string,apiKey:string,limit=1000){
 const response=await customOpenAiRequest(baseUrl,apiKey,'models');
 if(response.status===401||response.status===403)throw Error('Provider rejected the API key or access is restricted');
 if(!response.ok)throw Error('Custom model lookup failed');
 const payload=await response.json();
 if(!payload||!Array.isArray(payload.data))throw Error('Provider returned an invalid model list');
 const models=[...new Set<string>(payload.data.flatMap((row:unknown)=>row&&typeof row==='object'&&validCustomModel((row as {id?:unknown}).id)?[(row as {id:string}).id]:[]))].slice(0,Math.max(1,Math.min(1000,limit)));
 if(!models.length)throw Error('No compatible text-generation models were returned by this API key');
 return {models,recommended:models[0],discoveredAt:new Date().toISOString()};
}
/** Verify generation of the exact returned model using only a synthetic prompt. */
export async function verifyCustomTextModel(baseUrl:string,apiKey:string,model:string){
 if(!validCustomModel(model))throw Error('Invalid model ID');
 const response=await customOpenAiRequest(baseUrl,apiKey,'chat/completions',{model,messages:[{role:'user',content:'Reply with OK.'}],max_tokens:12},20000);
 if(!response.ok)throw Error('Custom model verification failed');
 const payload=await response.json();
 if(typeof payload?.choices?.[0]?.message?.content!=='string'||!payload.choices[0].message.content.trim())throw Error('Custom model did not return text');
}
