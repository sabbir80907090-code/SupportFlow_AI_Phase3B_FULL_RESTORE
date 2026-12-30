import {NextRequest,NextResponse} from 'next/server';
import {timingSafeEqual} from 'node:crypto';
import {adminDb} from '@/lib/telegram-server';
import {deliverClaimedInboxMedia} from '@/lib/inbox-media-delivery';
import {decryptChannelCredential} from '@/lib/support-channel-credentials';

export const runtime='nodejs';
export const maxDuration=60;
export async function GET(req:NextRequest){
 const secret=process.env.CRON_SECRET??'',actual=Buffer.from(req.headers.get('authorization')??''),expected=Buffer.from('Bearer '+secret);
 if(secret.length<24||actual.length!==expected.length||!timingSafeEqual(actual,expected))return NextResponse.json({error:'Unauthorized'},{status:401});
 if(process.env.SUPPORTFLOW_NEW_AI_ENABLED!=='true'||process.env.SUPPORTFLOW_NEW_DELIVERY_ENABLED!=='true')return NextResponse.json({enabled:false,processed:0});
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key||!process.env.SUPPORTFLOW_CREDENTIAL_ENCRYPTION_KEY)return NextResponse.json({error:'Delivery not configured'},{status:503});
 const db=adminDb(url,key);
 const {data:pending,error}=await db.from('support_outbox').select('business_id').eq('status','queued').not('media_path','is',null)
  .gte('created_at',new Date(Date.now()-3600000).toISOString()).order('created_at').limit(20);
 if(error)return NextResponse.json({error:'Media queue unavailable'},{status:503});
 for(const businessId of new Set<string>((pending??[]).map(row=>row.business_id))){
  // Same tenant-specific Telegram routing as the normal reply worker, never another bot.
  const {data:connections,error:ce}=await db.from('support_channel_connections').select('id,external_account_id')
   .eq('business_id',businessId).eq('channel','telegram').eq('enabled',true).limit(2);
  if(ce||connections?.length!==1)continue;
  const connection=connections[0];
  const {data:stored}=await db.from('support_telegram_credentials').select('bot_token_ciphertext').eq('connection_id',connection.id).maybeSingle();
  if(!stored)continue;
  let token:string;
  try{token=decryptChannelCredential(stored.bot_token_ciphertext,connection.id);}catch{continue;}
  if(token.split(':')[0]!==connection.external_account_id)continue;
  const {data:claimed,error:claimError}=await db.rpc('claim_support_media_outbox',{p_business_id:businessId});
  if(claimError)return NextResponse.json({error:'Media claim failed'},{status:503});
  const item=claimed?.[0];
  if(!item)continue;
  // A separate bounded worker handles one attachment per invocation. Normal text
  // replies keep their existing throughput and can never claim an attachment.
  try{
   const result=await deliverClaimedInboxMedia(db,businessId,token,item);
   return NextResponse.json({processed:1,needsReview:result.sent?0:1,acknowledged:result.acknowledged,cleanupPending:result.cleanupPending},{headers:{'Cache-Control':'no-store'}});
  }catch{
   // Claimed rows never re-enter the send queue. Cleanup later marks stale claims for review.
   return NextResponse.json({processed:1,acknowledged:false},{status:503});
  }
 }
 return NextResponse.json({processed:0},{headers:{'Cache-Control':'no-store'}});
}
