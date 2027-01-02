import {NextRequest,NextResponse} from 'next/server';
import {randomUUID} from 'node:crypto';
import {authorizedBusiness,failure} from '@/lib/support-telegram-connect';
import {encryptChannelCredential,decryptChannelCredential} from '@/lib/support-channel-credentials';
import {detectAiProvider,isKnownCustomKey} from '@/lib/ai-provider-detection';
import {discoverAiModels,type AiProvider} from '@/lib/support-ai-model-discovery';
import {normalizeCustomBaseUrl,normalizeCustomProviderName,validCustomKey,validCustomModel,verifyCustomTextModel,CustomAiVerificationError} from '@/lib/custom-ai-provider';
export const runtime='nodejs';
const noStore={'Cache-Control':'no-store'};
async function owner(req:NextRequest){try{return await authorizedBusiness(req)}catch{return null}}
export async function GET(req:NextRequest){
 const ctx=await owner(req);if(!ctx)return failure('Unauthorized',401);
 const {data,error}=await ctx.database.from('support_ai_api_keys').select('id,label,provider,provider_name,base_url,model,key_hint,priority,enabled,created_at').eq('business_id',ctx.businessId).order('priority',{ascending:true}).limit(20);
 if(error)return failure('Unable to load API keys',503);
 return NextResponse.json({keys:data??[]},{headers:noStore});
}
export async function POST(req:NextRequest){
 const ctx=await owner(req);if(!ctx)return failure('Unauthorized',401);
 let input:{label?:string;apiKey?:string;priority?:number;provider?:string;model?:string;providerName?:string;baseUrl?:string};
 try{input=await req.json()}catch{return failure('Invalid request')}
 const label=String(input.label??'').trim(),apiKey=String(input.apiKey??'').trim();
 const custom=input.provider==='custom';
 const detected=detectAiProvider(apiKey);
 const provider=custom?'custom':detected??input.provider;
 if(!custom&&isKnownCustomKey(apiKey))return failure('Choose Custom API for this key');
 if(!custom&&(input.providerName!==undefined||input.baseUrl!==undefined))return failure('Choose Custom API to configure an API base URL');
 let providerName:string|null=null,baseUrl:string|null=null;
 if(custom){try{providerName=normalizeCustomProviderName(input.providerName);baseUrl=normalizeCustomBaseUrl(input.baseUrl);}catch(e){return failure(e instanceof Error?e.message:'Invalid Custom API provider');}}
 if(!provider)return failure('Could not recognize provider. Select Google Gemini, OpenAI or Anthropic manually.');
 if(!custom&&detected&&input.provider&&input.provider!==detected)return failure('Selected provider does not match this API key.');
 if(!['gemini','openai','anthropic','custom'].includes(provider))return failure('Unsupported AI provider');
 const model=String(input.model??'').trim();
 if(label.length<1||label.length>80||(custom?!validCustomModel(model)||!validCustomKey(apiKey):model.length<2||model.length>100||!/^[a-zA-Z0-9._:-]+$/.test(model)||apiKey.length<20||apiKey.length>512))return failure('Invalid label, model or API key');
 const {count,error:ce}=await ctx.database.from('support_ai_api_keys').select('id',{count:'exact',head:true}).eq('business_id',ctx.businessId);
 if(ce)return failure('Unable to check key limit',503);
 if((count??0)>=10)return failure('Maximum 10 API keys per business');
 const id=randomUUID();
 // Official endpoints stay on their existing verification flow. Custom uses only the pinned transport.
 if(!custom)try{
  const endpoint=provider==='gemini'?'https://generativelanguage.googleapis.com/v1beta/models':provider==='openai'?'https://api.openai.com/v1/models':'https://api.anthropic.com/v1/models';
  const response=await fetch(endpoint,{headers:provider==='gemini'?{'x-goog-api-key':apiKey}:provider==='openai'?{authorization:'Bearer '+apiKey}:{'x-api-key':apiKey,'anthropic-version':'2023-06-01'},signal:AbortSignal.timeout(12000),cache:'no-store'});
  if(!response.ok)return failure('Provider rejected the API key',400);
 }catch{return failure('Unable to verify provider API key',503)}
 // Validate provider access and choose only a model returned for this key.
 let discovered;
 try{discovered=await discoverAiModels(provider as AiProvider,apiKey,1000,baseUrl??undefined)}catch{return failure('Could not verify API key or available text models',400)}
 if(!discovered.models.includes(model))return failure('Selected model is not available for this API key. Discover models again.',400);
 if(custom){try{await verifyCustomTextModel(baseUrl!,apiKey,model);}catch(e){return failure(e instanceof CustomAiVerificationError?e.message:'Custom API model did not pass text generation verification. Check the model or endpoint.',400);}}
 const selectedModel=model;
 let cipher:string;try{cipher=encryptChannelCredential(apiKey,id)}catch{return failure('Encryption unavailable',503)}
 const {error}=await ctx.database.from('support_ai_api_keys').insert({id,business_id:ctx.businessId,label,provider,provider_name:providerName,base_url:baseUrl,model:selectedModel,key_ciphertext:cipher,key_hint:apiKey.slice(-4),priority:Math.max(1,Math.min(9999,Number.isInteger(input.priority)?input.priority!:100))});
 if(error)return failure('Unable to save API key',503);
 return NextResponse.json({ok:true},{headers:noStore});
}
export async function PATCH(req:NextRequest){
 const ctx=await owner(req);if(!ctx)return failure('Unauthorized',401);
 let input:{id?:string;enabled?:boolean;priority?:number;label?:string;model?:string};try{input=await req.json()}catch{return failure('Invalid request')}
 if(!/^[0-9a-f-]{36}$/i.test(input.id??''))return failure('Invalid key ID');
 const changes:Record<string,unknown>={};
 if(typeof input.enabled==='boolean')changes.enabled=input.enabled;
 if(Number.isInteger(input.priority)&&input.priority!>=1&&input.priority!<=9999)changes.priority=input.priority;
 if(typeof input.label==='string'&&input.label.trim().length>=1&&input.label.trim().length<=80)changes.label=input.label.trim();
 if(typeof input.model==='string'){
  const model=input.model.trim();if(!/^[a-zA-Z0-9._:/@+-]{2,100}$/.test(model))return failure('Invalid model ID');
  const {data:key,error:ke}=await ctx.database.from('support_ai_api_keys').select('id,provider,key_ciphertext,base_url').eq('id',input.id).eq('business_id',ctx.businessId).maybeSingle();
  if(ke)return failure('Unable to load API key',503);
  if(!key||!['gemini','openai','anthropic','custom'].includes(key.provider))return failure('API key not found',404);
  if(key.provider==='custom'?!validCustomModel(model):!/^[a-zA-Z0-9._:-]{2,100}$/.test(model))return failure('Invalid model ID');
  try{const secret=decryptChannelCredential(key.key_ciphertext,key.id);const available=await discoverAiModels(key.provider as AiProvider,secret,1000,key.base_url??undefined);if(!available.models.includes(model))return failure('Selected model is not available for this API key. Discover models again.',400);if(key.provider==='custom')await verifyCustomTextModel(key.base_url,secret,model);}
  catch(e){return failure(e instanceof CustomAiVerificationError?e.message:'Unable to verify model access for this API key.',503);}
  changes.model=model;
 }
 if(!Object.keys(changes).length)return failure('No valid changes');
 const {error}=await ctx.database.from('support_ai_api_keys').update(changes).eq('id',input.id).eq('business_id',ctx.businessId);
 if(error)return failure('Update failed',503);
 return NextResponse.json({ok:true},{headers:noStore});
}
export async function DELETE(req:NextRequest){
 const ctx=await owner(req);if(!ctx)return failure('Unauthorized',401);
 let input:{id?:string};try{input=await req.json()}catch{return failure('Invalid request')}
 if(!/^[0-9a-f-]{36}$/i.test(input.id??''))return failure('Invalid key ID');
 const {error}=await ctx.database.from('support_ai_api_keys').delete().eq('id',input.id).eq('business_id',ctx.businessId);
 if(error)return failure('Delete failed',503);
 return NextResponse.json({ok:true},{headers:noStore});
}
