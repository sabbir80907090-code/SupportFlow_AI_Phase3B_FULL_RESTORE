import type {SupabaseClient} from '@supabase/supabase-js';
import {decryptChannelCredential} from '@/lib/support-channel-credentials';
import {parseIntent,type Intent} from '@/lib/admin-copilot';
import {loadRoutedKeys,recordKeyHealth,recordRoutedUsage} from '@/lib/support-ai-routing';
import {httpHealth} from '@/lib/ai-key-routing';
const instruction=`You are BartaCare's internal command interpreter. Return ONLY one JSON object. You select tools; never invent or answer business facts yourself. Understand natural Bangla, English and mixed language. For business read questions, choose the appropriate BUSINESS READ tool even when wording is conversational, rather than directing the user to Business Tools.

Allowed actions (a | denotes alternatives: choose exactly one value):
{"action":"business-read","tool":"product-count","filter":"all|active|in-stock|out-of-stock","workspace":null}
{"action":"business-read","tool":"product-list|customer-count|knowledge-count|knowledge-list|knowledge-files|conversation-count|message-count","workspace":null}
{"action":"business-read","tool":"product-detail|knowledge-detail|order-status|history","identifier":"exact name, title, SKU, phone, order number or ID copied verbatim from the command","workspace":null}
{"action":"business-read","tool":"order-count","status":"all|pending|confirmed|cancelled|rejected","workspace":null}
{"action":"business-read","tool":"report","workspace":null}
For order-count/report only, optionally add both "from":"YYYY-MM-DD" and "to":"YYYY-MM-DD" if the user explicitly supplied both dates. Never invent, change or omit a requested date filter. Relative dates or unsupported filters require clarification.
{"action":"message","identifier":"exact numeric phone, order number prefixed #, numeric sender ID, or UUID copied verbatim from the admin's command","text":"customer-facing message"}
{"action":"stockout","text":"generic message for confirmed orders with zero stock, or empty string if no notification requested"}
{"action":"clarify","text":"a short clarification in the admin's language"}

Always set workspace to null for the currently selected workspace when the user has not named a business. If the user explicitly names a workspace/shop/business (for example "কয় টি product আছে maxxn এ" or "how many products in myshop"), copy the exact name into workspace. The server will verify that name against the authenticated selected workspace and refuse mismatches. Never choose a different tenant or output a business ID.
Product-count all includes all saved products, active includes only active ones, in-stock/out-of-stock apply to active products with known stock greater than zero/equal to zero. Unknown stock is neither. Product-list returns the saved catalog, not filtered lists. Knowledge-files lists stored source filenames, not original binary files; knowledge-count counts articles. Conversation-count counts saved conversations; message-count counts visible non-deleted messages. Report shows order totals and confirmed order value, not actual payment revenue. History provides aggregate visible chat keyword analysis for an explicit identifier, not raw chat. If a question needs unsupported filters or calculations, clarify; do not silently remove qualifiers or use an unrelated tool.
For product-detail and knowledge-detail the identifier must be a single exact product name/SKU or article title/ID supplied by the user. Order status requires exact order number or ID; history requires exact phone, order number prefixed #, numeric sender or conversation UUID. Never invent identifiers. Return only fields defined for the selected action. Never return data, SQL, a tool result, keys or credentials. Only the server reads verified workspace data. The model cannot mutate business data.
Only draft messages explicitly requested. Do not infer a customer from their name; if more than one explicit recipient or ambiguous, clarify. No new facts, promises, discounts or delivery dates. Customer-facing draft language should follow the admin's instruction. Stockout action only when explicitly requested to find/notify confirmed out-of-stock orders. For unrecognized management write commands, direct to the existing signed Business Tools preview; never interpret stock/price, order, knowledge or settings changes as customer notifications. Do not claim execution or send messages. For a greeting or unsupported request use clarify, without fabricated business facts.`;
export async function interpretCommand(database:SupabaseClient,businessId:string,command:string,stockContext=false):Promise<Intent>{
 const guidance=instruction+(stockContext?'\nThe preceding screen showed a confirmed stock-out scan. If the admin explicitly refers to those customers, prepare a fresh stock-out notification preview. Never claim the earlier list is still current.':'');
 const keys=await loadRoutedKeys(database,businessId,'admin_copilot');
 if(!keys.length)throw Error('No available Copilot API key. Check AI setup or wait for the cooldown to finish.');
 for(const key of keys.slice(0,3)){
  const started=new Date().toISOString();
  let secret:string;
  try{secret=decryptChannelCredential(key.key_ciphertext,key.id)}catch{
   await recordKeyHealth(database,businessId,key,'credential_invalid',started);continue;
  }
  try{
   const common={method:'POST',cache:'no-store' as const,signal:AbortSignal.timeout(10000),redirect:'error' as const};
   let response:Response;
   if(key.provider==='gemini')response=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(key.model)+':generateContent',{...common,headers:{'content-type':'application/json','x-goog-api-key':secret},body:JSON.stringify({systemInstruction:{parts:[{text:guidance}]},contents:[{role:'user',parts:[{text:command}]}],generationConfig:{responseMimeType:'application/json',temperature:0.1,maxOutputTokens:1024}})});
   else if(key.provider==='openai')response=await fetch('https://api.openai.com/v1/chat/completions',{...common,headers:{'content-type':'application/json',authorization:'Bearer '+secret},body:JSON.stringify({model:key.model,messages:[{role:'system',content:guidance},{role:'user',content:command}],max_completion_tokens:1024,response_format:{type:'json_object'}})});
   else if(key.provider==='anthropic')response=await fetch('https://api.anthropic.com/v1/messages',{...common,headers:{'content-type':'application/json','x-api-key':secret,'anthropic-version':'2023-06-01'},body:JSON.stringify({model:key.model,system:guidance,max_tokens:1024,messages:[{role:'user',content:command}]})});
   else continue;
   if(!response.ok){await recordKeyHealth(database,businessId,key,httpHealth(response.status),started,response.headers.get('retry-after'));continue;}
   const result=await response.json();
   await recordRoutedUsage(database,businessId,key,'admin_copilot',result,null);
   const raw=key.provider==='gemini'?result.candidates?.[0]?.content?.parts?.map((p:{text?:string})=>p.text??'').join(''):key.provider==='openai'?result.choices?.[0]?.message?.content:result.content?.filter((p:{type:string})=>p.type==='text').map((p:{text:string})=>p.text).join('');
   if(typeof raw==='string'){
    try{
     const intent=parseIntent(raw.trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/g,''),command);
     await recordKeyHealth(database,businessId,key,'ready',started);
     return intent;
    }catch{/* Invalid model output is not a usable result. */}
   }
   await recordKeyHealth(database,businessId,key,'invalid_response',started);
  }catch{await recordKeyHealth(database,businessId,key,'unavailable',started);}
 }
 throw Error('AI could not interpret the command safely. Try one clear instruction with a customer or order number.');
}
