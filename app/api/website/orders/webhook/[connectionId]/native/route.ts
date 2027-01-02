import {NextRequest,NextResponse} from 'next/server';
import {adminDb} from '@/lib/telegram-server';
import {decryptChannelCredential} from '@/lib/support-channel-credentials';
import {uuidPattern,WebsiteOrderBodyError} from '@/lib/website-order-input';
import {verifyNativeWebsiteSignature,normalizeNativeWebsiteOrder} from '@/lib/website-platform-orders';

export const runtime='nodejs';
const headers={'Cache-Control':'no-store'};
function fail(error:string,status:number){return NextResponse.json({error},{status,headers});}
async function boundedBytes(req:Request,max:number){
 const length=req.headers.get('content-length');
 if(length&&(!/^\d+$/.test(length)||Number(length)>max))throw new WebsiteOrderBodyError('Request too large',413);
 const reader=req.body?.getReader();
 if(!reader)throw new WebsiteOrderBodyError('Invalid request body',400);
 const chunks:Buffer[]=[];let size=0;
 try{
  while(true){
   const {value,done}=await reader.read();if(done)break;
   size+=value.length;
   if(size>max){await reader.cancel().catch(()=>{});throw new WebsiteOrderBodyError('Request too large',413);}
   chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks,size);
 }finally{reader.releaseLock();}
}
export async function POST(req:NextRequest,{params}:{params:Promise<{connectionId:string}>}){
 const {connectionId}=await params;
 const unauthorized=()=>fail('Invalid or disabled website order credential',401);
 if(!uuidPattern.test(connectionId))return unauthorized();
 const type=req.headers.get('content-type')??'';
 const form=/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(type);
 const json=/^application\/json(?:\s*;|$)/i.test(type);
 if(!form&&!json)return fail('JSON content type required',415);
 // WooCommerce pings the delivery URL when first activated. This bounded
 // unsigned form is a connectivity acknowledgement only: no credential lookup,
 // existence disclosure, authorization or order insert.
 if(form){
  try{
   const raw=await boundedBytes(req,128);
   if(!/^webhook_id=\d{1,20}$/.test(raw.toString('utf8')))return fail('Invalid activation ping',400);
   return new NextResponse(null,{status:204,headers});
  }catch(e){return e instanceof WebsiteOrderBodyError?fail(e.message,e.status):fail('Invalid activation ping',400);}
 }
 if(!req.headers.get('x-wc-webhook-signature')&&!req.headers.get('x-shopify-hmac-sha256'))return unauthorized();
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key)return fail('Website order service unavailable',503);
 try{
  const db=adminDb(url,key);
  const {data:credential,error:credentialError}=await db.from('website_order_credentials')
   .select('business_id,platform,token_hash,signing_ciphertext').eq('connection_id',connectionId).maybeSingle();
  if(credentialError)return fail('Website order service unavailable',503);
  if(!credential||!['woocommerce','shopify'].includes(credential.platform)||!credential.signing_ciphertext)return unauthorized();
  const platform=credential.platform as 'woocommerce'|'shopify';
  const signature=req.headers.get(platform==='woocommerce'?'x-wc-webhook-signature':'x-shopify-hmac-sha256');
  if(!signature)return unauthorized();
  const raw=await boundedBytes(req,262144);
  const secret=decryptChannelCredential(credential.signing_ciphertext,`website-order:${credential.business_id}:${connectionId}:${platform}`);
  if(!verifyNativeWebsiteSignature(platform,raw,signature,secret))return unauthorized();
  const topic=req.headers.get(platform==='woocommerce'?'x-wc-webhook-topic':'x-shopify-topic');
  if(topic!==(platform==='woocommerce'?'order.created':'orders/create'))return fail('Only new order events are supported',400);
  let input;
  try{input=normalizeNativeWebsiteOrder(platform,JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw)));}
  catch{return fail('Invalid or unsupported order payload',400);}
  // The RPC checks the same internal hash again under the website row lock.
  // Rotation, platform switching, disable and disconnect invalidate this request.
  const {data,error}=await db.rpc('intake_website_order',{p_connection_id:connectionId,p_token_hash:credential.token_hash,p_input:input});
  if(error)return error.code==='22023'?fail('Invalid order payload',400):fail('Order could not be saved; retry later',503);
  if(data?.error==='unauthorized')return unauthorized();
  if(data?.error==='conflict')return fail('This external order ID already exists with different details',409);
  if(typeof data?.orderId!=='string'||typeof data?.duplicate!=='boolean'||!['pending','confirmed','rejected','cancelled'].includes(data?.status))
   return fail('Order could not be saved; retry later',503);
  return NextResponse.json({orderId:data.orderId,status:data.status,duplicate:data.duplicate},{status:200,headers});
 }catch(e){
  if(e instanceof WebsiteOrderBodyError)return fail(e.message,e.status);
  return fail('Website order service unavailable',503);
 }
}
