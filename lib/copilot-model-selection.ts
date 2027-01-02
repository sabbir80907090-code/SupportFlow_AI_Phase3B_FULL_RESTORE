import {createHmac,timingSafeEqual} from 'node:crypto';
import type {AiProvider} from './support-ai-model-discovery';
type Actor={businessId:string;userId:string;secret:string};
export type ModelSelection={keyId:string;provider:AiProvider;model:string};
const TTL=8*60*60_000;
const providers=new Set(['gemini','openai','anthropic','custom']);
const idPattern=/^[a-zA-Z0-9._:-]{2,100}$/;
const customId=(value:string)=>/^[A-Za-z0-9@][A-Za-z0-9._:/@+-]{1,99}$/.test(value)&&!value.split('/').some(p=>!p||p==='.'||p==='..');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const canChooseCopilotModel=(role:unknown)=>role==='owner'||role==='admin';
function valid(selection:unknown):selection is ModelSelection{
 if(!selection||typeof selection!=='object')return false;
 const s=selection as ModelSelection;
 return typeof s.keyId==='string'&&uuid.test(s.keyId)&&typeof s.provider==='string'&&providers.has(s.provider)&&typeof s.model==='string'&&(s.provider==='custom'?customId(s.model):idPattern.test(s.model));
}
const mac=(body:string,secret:string)=>createHmac('sha256',secret).update('bartacare-copilot-model:v1:'+body).digest('base64url');
export function signModelSelection(selection:ModelSelection,actor:Actor,now=Date.now()){
 if(!valid(selection))throw Error('Invalid model selection');
 const body=Buffer.from(JSON.stringify({selection,businessId:actor.businessId,userId:actor.userId,expires:now+TTL})).toString('base64url');
 return body+'.'+mac(body,actor.secret);
}
export function readModelSelection(token:unknown,actor:Actor,now=Date.now()):ModelSelection{
 const invalid=()=>Error('Selected model expired or invalid. Reopen the model picker.');
 if(typeof token!=='string'||token.length>2048)throw invalid();
 const [body,sig,...extra]=token.split('.');
 if(extra.length||!body||!sig||!/^[\w-]+$/.test(body)||!/^[\w-]+$/.test(sig))throw invalid();
 const expected=mac(body,actor.secret);
 if(sig.length!==expected.length||!timingSafeEqual(Buffer.from(sig),Buffer.from(expected)))throw invalid();
 let saved;try{saved=JSON.parse(Buffer.from(body,'base64url').toString());}catch{throw invalid();}
 if(!saved||saved.businessId!==actor.businessId||saved.userId!==actor.userId||!Number.isSafeInteger(saved.expires)||saved.expires<=now||saved.expires>now+TTL||!valid(saved.selection))throw invalid();
 return saved.selection;
}
// Rank only real provider-returned IDs. Family/tier and version are suggestions,
// not claims about benchmark results, price or actual generation availability.
export function rankCopilotChoices(provider:AiProvider,available:string[]):string[]{
 if(provider==='custom')return [...new Set(available.filter(m=>typeof m==='string'&&customId(m)))];
 const score=(model:string)=>{
  const s=model.toLowerCase();
  const tier=provider==='gemini'?(/\bpro\b/.test(s)?3:/lite/.test(s)?1:/flash/.test(s)?2:0):
   provider==='anthropic'?(/opus/.test(s)?3:/sonnet/.test(s)?2:/haiku/.test(s)?1:0):
   (/\bpro\b/.test(s)?4:/nano/.test(s)?1:/mini/.test(s)?2:3);
  const raw=provider==='gemini'?s.match(/^gemini-(\d+)(?:[.-](\d+))?/):provider==='anthropic'?s.match(/^claude-(?:(?:opus|sonnet|haiku)-)?(\d+)(?:[.-](\d+))?/):s.match(/^(?:chat)?gpt-(\d+)(?:\.(\d+))?/);
  const major=raw?Number(raw[1]):provider==='openai'&&/^o[134](?:-|$)/.test(s)?4:0;
  const minor=raw?Math.min(99,Number(raw[2]??0)):0;
  const latest=/latest$/.test(s)?1:0;
  const preview=/(?:preview|exp|experimental|beta)/.test(s)?0:1;
  return provider==='openai'?[major,tier,minor,preview,latest]:[tier,major,minor,preview,latest];
 };
 const sorted=[...new Set(available.filter(m=>typeof m==='string'&&idPattern.test(m)))].sort((a,b)=>{
  const aa=score(a),bb=score(b);for(let i=0;i<aa.length;i++)if(aa[i]!==bb[i])return bb[i]-aa[i];return a.localeCompare(b);
 });
 // Avoid crowding out distinct model families with dated snapshots where possible.
 const families=new Set<string>(),first:string[]=[],duplicates:string[]=[];
 for(const model of sorted){const family=model.replace(/-\d{4}-\d{2}-\d{2}$|-\d{8}$/,'');if(families.has(family))duplicates.push(model);else{families.add(family);first.push(model);}}
 return [...first,...duplicates].slice(0,4);
}
