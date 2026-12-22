import type {SupabaseClient} from '@supabase/supabase-js';
import {routedKeys,healthCooldown,type AiRoute,type HealthStatus,type RoutableKey} from '@/lib/ai-key-routing';
import {providerTokenUsage} from '@/lib/support-ai-usage';
type StoredKey=RoutableKey&{provider:string;model:string;key_ciphertext:string};
/** Query only enabled, route-authorized keys of the selected business. Fail closed on schema errors. */
export async function loadRoutedKeys(db:SupabaseClient,businessId:string,route:AiRoute){
 const {data,error}=await db.from('support_ai_api_keys')
  .select('id,provider,model,key_ciphertext,purpose,priority,enabled,cooldown_until')
  .eq('business_id',businessId).eq('enabled',true).in('purpose',[route,'shared','backup'])
  .order('priority',{ascending:true}).order('id',{ascending:true}).limit(20);
 if(error)throw Error('business_keys_unavailable');
 return routedKeys((data??[]) as StoredKey[],route);
}
/** Only sanitized status, time and cooldown. Older in-flight checks cannot overwrite newer checks. */
export async function recordKeyHealth(db:SupabaseClient,businessId:string,key:StoredKey,status:HealthStatus,attemptStartedAt:string,retryAfter:string|null=null){
 try{
  const {error}=await db.from('support_ai_api_keys')
   .update({last_health_status:status,last_health_at:attemptStartedAt,cooldown_until:healthCooldown(status,retryAfter)})
   .eq('business_id',businessId).eq('id',key.id).eq('model',key.model).eq('enabled',true)
   .or('last_health_at.is.null,last_health_at.lte.'+attemptStartedAt).abortSignal(AbortSignal.timeout(1500));
  if(error)console.error('AI key health unavailable',error.code);
 }catch{console.error('AI key health unavailable');}
}
/** Successful HTTP responses may be billable even if their answer is unusable. */
export async function recordRoutedUsage(db:SupabaseClient,businessId:string,key:StoredKey,route:AiRoute,payload:any,jobId:string|null){
 const usage=providerTokenUsage(key.provider,payload);
 const resolved=String(payload?.modelVersion??payload?.model??'').replace(/^models\//,'');
 try{
  const {error}=await db.from('support_ai_usage').insert({
   business_id:businessId,job_id:jobId,api_key_id:key.id,purpose:route,provider:key.provider,
   model:/^[a-zA-Z0-9._:-]{2,120}$/.test(resolved)?resolved:key.model,
   input_tokens:usage.inputTokens,output_tokens:usage.outputTokens,total_tokens:usage.totalTokens
  }).abortSignal(AbortSignal.timeout(1500));
  if(error)console.error('AI usage logging unavailable',error.code);
 }catch{console.error('AI usage logging unavailable');}
}
