import type {SupabaseClient} from '@supabase/supabase-js';
import {decryptChannelCredential} from '@/lib/support-channel-credentials';
import {parseIntent,type Intent} from '@/lib/admin-copilot';
const instruction=`You are BartaCare's internal admin command interpreter. Return ONLY a JSON object.
Allowed actions:
{"action":"message","identifier":"exact numeric phone, order number prefixed #, numeric sender ID, or UUID copied verbatim from the admin's command","text":"customer-facing message"}
{"action":"stockout","text":"generic message for confirmed orders with zero stock, or empty string if no notification requested"}
{"action":"clarify","text":"a short clarification in the admin's language"}
Never invent a recipient, infer a customer from their name, claim actions completed, execute anything, create SQL or access data. If there is more than one explicit recipient in a message command or ambiguous instructions, clarify. Only draft messages explicitly requested. No new facts, promises, discounts or delivery dates. Interpret Bangla and English naturally. Stockout action only when explicitly requested to find/notify confirmed out-of-stock orders. Customer-facing draft language should follow the admin's instruction. Ordinary all-time order-count questions (total, pending, confirmed, cancelled, rejected) are answered by a server-side read-only action before you are called. If a count question reaches you, its wording or filters may not be supported: ask the admin to use a simple precise count question such as "How many confirmed orders?" or "কয়টা order আছে?". Never fabricate counts, revenue, order state or database results. Business Tools also handle exact customer/product totals, date-range order reports, chat keyword analysis and explicitly approved business changes. If an unrecognized management command reaches you, return clarify directing the admin to Business Tools; never interpret a stock/price change, order change, knowledge change or settings change as a customer notification. Do not substitute an all-time count for a filtered count.`;
export async function interpretCommand(database:SupabaseClient,businessId:string,command:string,stockContext=false):Promise<Intent>{
 const guidance=instruction+(stockContext?'\nThe preceding screen showed a confirmed stock-out scan. If the admin explicitly refers to those customers, prepare a fresh stock-out notification preview. Never claim the earlier list is still current.':'');
 const {data,error}=await database.from('support_ai_api_keys').select('id,provider,model,key_ciphertext').eq('business_id',businessId).eq('enabled',true).order('priority',{ascending:true}).limit(3);
 if(error||!data?.length)throw Error('Configure an enabled AI model in AI setup first.');
 for(const key of data){
  try{
   const secret=decryptChannelCredential(key.key_ciphertext,key.id);
   const common={method:'POST',cache:'no-store' as const,signal:AbortSignal.timeout(10000),redirect:'error' as const};
   let response:Response;
   if(key.provider==='gemini')response=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(key.model)+':generateContent',{...common,headers:{'content-type':'application/json','x-goog-api-key':secret},body:JSON.stringify({systemInstruction:{parts:[{text:guidance}]},contents:[{role:'user',parts:[{text:command}]}],generationConfig:{responseMimeType:'application/json',temperature:0.1,maxOutputTokens:1024}})});
   else if(key.provider==='openai')response=await fetch('https://api.openai.com/v1/chat/completions',{...common,headers:{'content-type':'application/json',authorization:'Bearer '+secret},body:JSON.stringify({model:key.model,messages:[{role:'system',content:guidance},{role:'user',content:command}],max_completion_tokens:1024,response_format:{type:'json_object'}})});
   else if(key.provider==='anthropic')response=await fetch('https://api.anthropic.com/v1/messages',{...common,headers:{'content-type':'application/json','x-api-key':secret,'anthropic-version':'2023-06-01'},body:JSON.stringify({model:key.model,system:guidance,max_tokens:1024,messages:[{role:'user',content:command}]})});
   else continue;
   if(!response.ok)continue;
   const result=await response.json();
   const raw=key.provider==='gemini'?result.candidates?.[0]?.content?.parts?.map((p:{text?:string})=>p.text??'').join(''):key.provider==='openai'?result.choices?.[0]?.message?.content:result.content?.filter((p:{type:string})=>p.type==='text').map((p:{text:string})=>p.text).join('');
   if(typeof raw==='string')return parseIntent(raw.trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/g,''),command);
  }catch{/* Fail closed without logging command or credentials. */}
 }
 throw Error('AI could not interpret the command safely. Try one clear instruction with a customer or order number.');
}
