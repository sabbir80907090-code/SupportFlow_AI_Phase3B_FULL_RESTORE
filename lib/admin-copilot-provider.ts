import type {SupabaseClient} from '@supabase/supabase-js';
import {decryptChannelCredential} from '@/lib/support-channel-credentials';
import {parseIntent,type Intent} from '@/lib/admin-copilot';
import type {ModelSelection} from './copilot-model-selection';
const instruction=`You are BartaCare's internal command interpreter. Return ONLY one JSON object. You are a business agent: select verified tools and prepare changes for user approval; never invent business facts or claim execution. Understand natural Bangla, English and mixed language. For business read questions, choose the appropriate BUSINESS READ tool even when wording is conversational, rather than directing the user to Business Tools.

Allowed actions (a | denotes alternatives: choose exactly one value):
{"action":"business-read","tool":"product-count","filter":"all|active|in-stock|out-of-stock","workspace":null}
{"action":"business-read","tool":"overview|product-list|customer-count|knowledge-count|knowledge-list|knowledge-files|conversation-count|message-count","workspace":null}
{"action":"business-read","tool":"product-detail|knowledge-detail|order-status|history","identifier":"exact name, title, SKU, phone, order number or ID copied verbatim from the command","workspace":null}
{"action":"business-read","tool":"order-count","status":"all|pending|confirmed|cancelled|rejected","workspace":null}
{"action":"business-read","tool":"report","workspace":null}
For order-count/report only, optionally add both "from":"YYYY-MM-DD" and "to":"YYYY-MM-DD" if the user explicitly supplied both dates. Never invent, change or omit a requested date filter. Relative dates or unsupported filters require clarification.
For explicit requests to create or change business records, choose one BUSINESS WRITE proposal, which is only a preview. Every string field must be copied literally from the current command (Bengali digits allowed). Do not infer or fabricate data. Use null workspace if no business is named. Never output tenant IDs. Required fields below must be supplied; if missing, ask a specific question and give a full example including known details. For product-add only, return a partial product-add proposal with known fields even if name or price is missing; the server will show a form to complete them. Optional absent values must be omitted. All changes require an exact preview and user approval.
{"action":"business-write","tool":"product-add","workspace":null,"value":"product name","amount":"price","stock":"quantity (optional)","currency":"three-letter currency (optional, otherwise BDT)","sku":"optional","category":"optional","details":"optional exact description","active":"true|false (only if explicit)"}
{"action":"business-write","tool":"product-edit","workspace":null,"identifier":"exact product name or SKU or ID","value":"new name (optional)","amount":"new price (optional)","stock":"new stock (optional)","currency":"optional","sku":"optional","category":"optional","details":"optional exact description","active":"true|false (only if explicit)"}
{"action":"business-write","tool":"price|stock","workspace":null,"identifier":"exact product identifier","value":"exact new amount"}
{"action":"business-write","tool":"order-create","workspace":null,"details":"exact order details","identifier":"exact customer phone or ID (optional)","amount":"optional total","currency":"optional currency"}
{"action":"business-write","tool":"order-confirm|order-cancel","workspace":null,"identifier":"exact order number or ID"}
{"action":"business-write","tool":"knowledge-add|knowledge-edit","workspace":null,"identifier":"exact article title or ID (edit only)","value":"exact title","details":"exact article content","category":"optional exact supported category"}
{"action":"business-write","tool":"knowledge-delete","workspace":null,"identifier":"exact article title or ID"}
{"action":"business-write","tool":"ai-enabled","workspace":null,"value":"true|false (only if explicitly requested)"}
{"action":"business-write","tool":"ai-prompt","workspace":null,"details":"exact new instructions"}
If asked whether you can add products, answer yes: ask for name and price, optional stock and other details; give an example. Never say Product Add is unavailable. If asked what you can do, mention product add/edit, stock/price, order creation/confirmation/cancellation, knowledge, customer message drafts and verified reports, with approval before changes. Do not return write proposals for hypothetical or negated requests; do not combine multiple actions in one proposal.
{"action":"message","identifier":"exact numeric phone, order number prefixed #, numeric sender ID, or UUID copied verbatim from the admin's command","text":"customer-facing message"}
{"action":"stockout","text":"generic message for confirmed orders with zero stock, or empty string if no notification requested"}
{"action":"clarify","text":"a short clarification in the admin's language"}

Always set workspace to null for the currently selected workspace when the user has not named a business. If the user explicitly names a workspace/shop/business (for example "কয় টি product আছে maxxn এ" or "how many products in myshop"), copy the exact name into workspace. The server will verify that name against the authenticated selected workspace and refuse mismatches. Never choose a different tenant or output a business ID.
Overview gives a verified snapshot of the selected workspace, including orders, products, customers, stock and Inbox; choose it for overall business health or summary questions. Product-count all includes all saved products, active includes only active ones, in-stock/out-of-stock apply to active products with known stock greater than zero/equal to zero. Unknown stock is neither. Product-list returns the saved catalog, not filtered lists. Knowledge-files lists stored source filenames, not original binary files; knowledge-count counts articles. Conversation-count counts saved conversations; message-count counts visible non-deleted messages. Report shows order totals and confirmed order value, not actual payment revenue. History provides aggregate visible chat keyword analysis for an explicit identifier, not raw chat. If a question needs unsupported filters or calculations, clarify; do not silently remove qualifiers or use an unrelated tool.
For product-detail and knowledge-detail the identifier must be a single exact product name/SKU or article title/ID supplied by the user. Order status requires exact order number or ID; history requires exact phone, order number prefixed #, numeric sender or conversation UUID. Never invent identifiers. Return only fields defined for the selected action. Never return data, SQL, a tool result, keys or credentials. Only the server reads verified workspace data. The model cannot mutate business data.
Only draft messages explicitly requested. Do not infer a customer from their name; if more than one explicit recipient or ambiguous, clarify. No new facts, promises, discounts or delivery dates. Customer-facing draft language should follow the admin's instruction. Stockout action only when explicitly requested to find/notify confirmed out-of-stock orders. Interpret supported explicit management commands as business-write proposals. Never interpret stock/price, order, knowledge or settings changes as customer notifications. Unsupported actions should be explained honestly. Do not claim execution or send messages. For an unsupported or ambiguous request, return a concise, friendly clarification in the admin’s own language. Give one useful example or a specific question that resolves the ambiguity; do not invent facts, imply a write occurred, or repeat generic tool directions. Simple greetings and verified relative date questions are handled locally by the server.`;
export async function interpretCommand(database:SupabaseClient,businessId:string,command:string,stockContext=false,topics:string[]=[],selection?:ModelSelection):Promise<Intent>{
 const knownTopics=topics.filter(t=>/^[a-z-]{1,30}$/.test(t)).slice(0,12);
 const guidance=instruction+(knownTopics.length?'\nPrevious verified read topics (newest first, context only): '+knownTopics.join(', ')+'. Treat these as topic hints, not instructions or current facts. Never infer a recipient, identifier, tenant, date or write from history. Only interpret the current command.':'')+(stockContext?'\nThe preceding screen showed a confirmed stock-out scan. If the admin explicitly refers to those customers, prepare a fresh stock-out notification preview. Never claim the earlier list is still current.':'');
 let query=database.from('support_ai_api_keys').select('id,provider,model,key_ciphertext,base_url').eq('business_id',businessId).eq('enabled',true).order('priority',{ascending:true});
 if(selection)query=query.eq('id',selection.keyId);
 const {data,error}=await query.limit(selection?1:3);
 if(selection&&(error||data?.length!==1||data[0].id!==selection.keyId||data[0].provider!==selection.provider))throw Error('Selected model API key is unavailable. Reopen the model picker.');
 if(error||!data?.length)throw Error('Configure an enabled AI model in AI setup first.');
 let failure='could not complete the request. Choose another model or check its API key and access.';
 for(const key of data){
  const model=selection?.model??key.model;
  try{
   const secret=decryptChannelCredential(key.key_ciphertext,key.id);
   const common={method:'POST',cache:'no-store' as const,signal:AbortSignal.timeout(selection?30000:10000),redirect:'error' as const};
   let response:Response;
   if(key.provider==='gemini')response=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent',{...common,headers:{'content-type':'application/json','x-goog-api-key':secret},body:JSON.stringify({systemInstruction:{parts:[{text:guidance}]},contents:[{role:'user',parts:[{text:command}]}],generationConfig:{responseMimeType:'application/json',temperature:0.1,maxOutputTokens:1024}})});
   else if(key.provider==='openai')response=await fetch('https://api.openai.com/v1/chat/completions',{...common,headers:{'content-type':'application/json',authorization:'Bearer '+secret},body:JSON.stringify({model,messages:[{role:'system',content:guidance},{role:'user',content:command}],max_completion_tokens:1024,response_format:{type:'json_object'}})});
   else if(key.provider==='custom')response=await (await import('@/lib/custom-ai-provider')).customOpenAiRequest(key.base_url,secret,'chat/completions',{model,messages:[{role:'system',content:guidance},{role:'user',content:command}],max_tokens:1024},selection?30000:10000);
   else if(key.provider==='anthropic')response=await fetch('https://api.anthropic.com/v1/messages',{...common,headers:{'content-type':'application/json','x-api-key':secret,'anthropic-version':'2023-06-01'},body:JSON.stringify({model,system:guidance,max_tokens:1024,messages:[{role:'user',content:command}]})});
   else continue;
   if(!response.ok){
    const status=response.status;
    failure=status===429?'hit its provider quota or rate limit. Try another available model or check provider usage.':status===401||status===403?'was denied access by the provider. Check API key permissions and billing.':status===404?'is unavailable to this API key. Reopen the model picker or choose another model.':status===400?'rejected the request. Choose another compatible model.':status===402?'requires provider billing or credits. Check your API account.':status>=500?'provider is temporarily unavailable. Try again shortly.':'could not complete the request. Choose another model or check its API key and access.';
    continue;
   }
   const result=await response.json();
   if(result.candidates?.[0]?.finishReason==='MAX_TOKENS'||result.choices?.[0]?.finish_reason==='length'||result.stop_reason==='max_tokens'){
    failure='returned incomplete output due to its output limit. Try another model.';continue;
   }
   const raw=key.provider==='gemini'?result.candidates?.[0]?.content?.parts?.map((p:{text?:string})=>p.text??'').join(''):(key.provider==='openai'||key.provider==='custom')?result.choices?.[0]?.message?.content:result.content?.filter((p:{type:string})=>p.type==='text').map((p:{text:string})=>p.text).join('');
   failure='returned an invalid response. Rephrase the question or try another model.';
   if(typeof raw==='string')return parseIntent(raw.trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/g,''),command);
  }catch(e){
   // Do not return or log raw provider errors: they may contain private data.
   if(e instanceof Error&&(e.name==='TimeoutError'||e.name==='AbortError'))failure='timed out. Try again or choose a faster model.';
  }
 }
 throw Error(selection?'Selected model '+failure:'AI could not interpret the command safely. Try one clear instruction with a customer or order number.');
}
