import type {SupabaseClient} from '@supabase/supabase-js';
import {INBOX_MEDIA_BUCKET,INBOX_MEDIA_CAPTION_LIMIT,inboxMediaPath,validateInboxMediaBlob} from '@/lib/inbox-media';

export async function telegramSendMedia(token:string,recipient:string,blob:Blob,mime:string,caption:string,request:typeof fetch=fetch){
 const format=await validateInboxMediaBlob(blob,mime);
 if(!/^-?\d+$/.test(recipient)||caption.length>INBOX_MEDIA_CAPTION_LIMIT)throw Error('invalid_media_recipient_or_caption');
 const form=new FormData();
 form.append('chat_id',recipient);
 form.append(format.kind,new Blob([blob],{type:format.mime}),'attachment.'+format.extension);
 if(caption)form.append('caption',caption);
 const response=await request('https://api.telegram.org/bot'+token+'/'+(format.kind==='photo'?'sendPhoto':'sendVideo'),{
  method:'POST',body:form,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(30000),
 });
 const result=await response.json().catch(()=>null) as null|{ok?:boolean;result?:{message_id?:number}};
 if(!response.ok||!result?.ok||!Number.isSafeInteger(result.result?.message_id)||Number(result.result?.message_id)<=0)throw Error('telegram_media_delivery_unconfirmed');
 return String(result.result!.message_id);
}

type MediaItem={id:string;business_id:string;conversation_id:string|null;channel:string;recipient:string;claim_token:string;request_id:string;media_path:string|null;media_mime:string|null;media_caption:string|null;media_size:number|string|null;media_uploaded_by:string|null};
export async function deliverClaimedInboxMedia(db:SupabaseClient,businessId:string,token:string,item:MediaItem,request:typeof fetch=fetch){
 let sent=false,providerId:string|null=null;
 try{
  if(item.business_id!==businessId||item.channel!=='telegram'||!item.conversation_id||!item.media_path||!item.media_mime||!item.media_uploaded_by||item.media_caption===null)throw Error('invalid_media_item');
  const {data:conversation,error}=await db.from('support_conversations').select('channel,sender_id').eq('business_id',businessId).eq('id',item.conversation_id).maybeSingle();
  if(error||!conversation||conversation.channel!=='telegram'||conversation.sender_id!==item.recipient)throw Error('conversation_not_sendable');
  // The path is generated in the authenticated SQL RPC, not chosen by the caller.
  const extension=item.media_mime==='image/jpeg'?'jpg':item.media_mime==='image/png'?'png':item.media_mime==='video/mp4'?'mp4':null;
  if(!extension||item.media_path!==inboxMediaPath(businessId,item.conversation_id,item.media_uploaded_by,item.request_id,extension))throw Error('invalid_media_path');
  const {data:blob,error:downloadError}=await db.storage.from(INBOX_MEDIA_BUCKET).download(item.media_path,{}, {signal:AbortSignal.timeout(12000)});
  if(downloadError||!blob||blob.size!==Number(item.media_size))throw Error('media_unavailable');
  providerId=await telegramSendMedia(token,item.recipient,blob,item.media_mime,item.media_caption,request);
  sent=true;
 }catch{
  // Timeouts and provider errors are ambiguous. Never automatically retry a claim.
  // Avoid logging bot tokens, paths, filenames, message text or provider responses.
 }
 const {data:acked,error:ackError}=await db.rpc('ack_support_outbox',{
  p_business_id:businessId,p_id:item.id,p_claim_token:item.claim_token,p_sent:sent,p_provider_id:providerId,
 });
 if(ackError||acked!==true)return {sent,acknowledged:false,cleanupPending:true};
 if(sent&&providerId){
  await db.from('support_messages').update({telegram_delivery:{bot:token.split(':')[0],chat:item.recipient,message:providerId}})
   .eq('business_id',businessId).eq('conversation_id',item.conversation_id).eq('direction','outbound').eq('event_id','outbox:'+item.id);
  // The message receipt/transcript stays; do not retain the original file on free storage.
  // A cleanup error is handled by the scheduled private-media cleanup route.
  try{
   const {error}=await db.storage.from(INBOX_MEDIA_BUCKET).remove([item.media_path!]);
   return {sent:true,acknowledged:true,cleanupPending:!!error};
  }catch{return {sent:true,acknowledged:true,cleanupPending:true};}
 }
 return {sent:false,acknowledged:true,cleanupPending:true};
}
