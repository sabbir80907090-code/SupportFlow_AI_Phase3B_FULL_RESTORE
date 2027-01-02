import {NextRequest,NextResponse} from 'next/server';
import {adminDb} from '@/lib/telegram-server';
import {encryptChannelCredential} from '@/lib/support-channel-credentials';
import {createWebsiteOrderToken,hashWebsiteOrderToken,readBoundedJson,uuidPattern,WebsiteOrderBodyError} from '@/lib/website-order-input';

export const runtime='nodejs';
const headers={'Cache-Control':'no-store'};
const platforms=['custom','woocommerce','shopify','magento','opencart'] as const;
function fail(error:string,status:number){return NextResponse.json({error},{status,headers});}
async function access(req:NextRequest){
 const businessId=req.headers.get('x-business-id')??'';
 const session=req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key)throw Error('Service unavailable');
 if(!uuidPattern.test(businessId)||!session)return null;
 const db=adminDb(url,key);
 const {data:{user},error}=await db.auth.getUser(session);
 if(error||!user)return null;
 const {data:member,error:memberError}=await db.from('business_members').select('role').eq('business_id',businessId).eq('user_id',user.id).maybeSingle();
 if(memberError||!member||!['owner','admin'].includes(member.role))return null;
 return {db,businessId,user};
}
export async function GET(req:NextRequest){
 try{
  const auth=await access(req);if(!auth)return fail('Owner or Admin access required',403);
  const {data:sites,error}=await auth.db.from('website_sync_connections').select('id,website_url,status').eq('business_id',auth.businessId).neq('status','disconnected').order('created_at',{ascending:false});
  if(error)return fail('Website connections unavailable',503);
  // Never select a credential hash or return the secret on a subsequent read.
  const {data:credentials,error:credentialsError}=await auth.db.from('website_order_credentials').select('connection_id,updated_at,platform').eq('business_id',auth.businessId);
  if(credentialsError)return fail('Website order intake is unavailable',503);
  const byId=new Map((credentials??[]).map(c=>[c.connection_id,c]));
  return NextResponse.json({connections:(sites??[]).map(site=>({id:site.id,websiteUrl:site.website_url,status:site.status,enabled:byId.has(site.id),updatedAt:byId.get(site.id)?.updated_at??null,platform:byId.get(site.id)?.platform??'custom'}))},{headers});
 }catch{return fail('Website order settings unavailable',503);}
}
export async function POST(req:NextRequest){
 try{
  const auth=await access(req);if(!auth)return fail('Owner or Admin access required',403);
  const raw=await readBoundedJson(req,2048);
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail('Invalid setup request',400);
  const body=raw as Record<string,unknown>;
  if(Object.keys(body).some(k=>!['connectionId','action','platform','signingSecret'].includes(k))||typeof body.connectionId!=='string'||!uuidPattern.test(body.connectionId)||
   body.action!=='rotate'&&body.action!=='disable'||body.platform!==undefined&&!(platforms as readonly unknown[]).includes(body.platform))return fail('Invalid setup request',400);
  const platform=(body.platform??'custom') as typeof platforms[number];
  const rotate=body.action==='rotate',native=platform==='woocommerce'||platform==='shopify';
  const supplied=body.signingSecret;
  if(rotate&&platform==='shopify'){
   if(typeof supplied!=='string'||supplied.length<16||supplied.length>256||!/^[\x21-\x7e]+$/.test(supplied))return fail('Enter the Shopify webhook signing key from your store',400);
  }else if(supplied!==undefined)return fail('Invalid setup request',400);
  // For signed webhooks the internal intake token is independent of the HMAC key.
  // It is never revealed; its hash fences concurrent rotations in the intake RPC.
  const token=rotate?createWebsiteOrderToken():null;
  const signingSecret=rotate&&native?(platform==='woocommerce'?createWebsiteOrderToken():supplied as string):null;
  const signingCiphertext=signingSecret?encryptChannelCredential(signingSecret,`website-order:${auth.businessId}:${body.connectionId}:${platform}`):null;
  const {data,error}=await auth.db.rpc('configure_website_order_platform',{
   p_business_id:auth.businessId,p_connection_id:body.connectionId,p_actor_id:auth.user.id,p_token_hash:token?hashWebsiteOrderToken(token):null,
   p_platform:platform,p_signing_ciphertext:signingCiphertext
  });
  if(error)return fail('Could not update website order settings',503);
  if(data!==true)return fail('Website connection not found or not authorized',404);
  // Reveal generated secrets exactly once. Shopify's supplied signing key is not echoed.
  const secret=rotate?(platform==='woocommerce'?signingSecret:platform==='shopify'?null:token):null;
  return NextResponse.json({enabled:!!token,platform,...(secret?{secret}:{}),updatedAt:new Date().toISOString()},{headers});
 }catch(e){
  if(e instanceof WebsiteOrderBodyError)return fail(e.message,e.status);
  return fail('Website order settings unavailable',503);
 }
}
