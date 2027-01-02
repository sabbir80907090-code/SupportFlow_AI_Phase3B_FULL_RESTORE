import {NextRequest,NextResponse} from 'next/server';
import {authorizedBusiness,failure} from '@/lib/support-telegram-connect';
import {detectAiProvider,isKnownCustomKey,type AiProvider} from '@/lib/ai-provider-detection';
import {discoverAiModels} from '@/lib/support-ai-model-discovery';
import {normalizeCustomBaseUrl,normalizeCustomProviderName,validCustomKey} from '@/lib/custom-ai-provider';
import {rankCopilotChoices} from '@/lib/copilot-model-selection';
export const runtime='nodejs';
export async function POST(req:NextRequest){
 const ctx=await authorizedBusiness(req).catch(()=>null);
 if(!ctx)return failure('Unauthorized',403);
 let input:{apiKey?:string;provider?:string;providerName?:string;baseUrl?:string};
 try{input=await req.json()}catch{return failure('Invalid request')}
 const key=String(input.apiKey??'').trim();
 const custom=input.provider==='custom';
 if(custom?!validCustomKey(key):key.length<20||key.length>512)return failure('Enter a valid API key first');
 if(!custom&&isKnownCustomKey(key))return failure('Choose Custom API for this key');
 if(!custom&&(input.baseUrl!==undefined||input.providerName!==undefined))return failure('Choose Custom API to configure an API base URL');
 let baseUrl:string|undefined;
 if(custom){try{normalizeCustomProviderName(input.providerName);baseUrl=normalizeCustomBaseUrl(input.baseUrl);}catch(e){return failure(e instanceof Error?e.message:'Invalid Custom API settings');}}
 const detected=detectAiProvider(key);
 const provider=custom?'custom':detected??input.provider;
 if(!provider||!['gemini','openai','anthropic','custom'].includes(provider))return failure('Select the AI provider');
 if(!custom&&detected&&input.provider&&input.provider!==detected)return failure('Provider does not match this key');
 try{
  const result=await discoverAiModels(provider as AiProvider,key,1000,baseUrl);
  const models=rankCopilotChoices(provider as AiProvider,result.models);
  return NextResponse.json({...result,models,recommended:models[0]??'',provider},{headers:{'Cache-Control':'no-store'}});
 }catch(e){
  const message=e instanceof Error?e.message:'';
  return failure(message==='Provider rejected the API key or access is restricted'?message:'Could not load models for this key. Check the key or choose a custom model.',400);
 }
}
