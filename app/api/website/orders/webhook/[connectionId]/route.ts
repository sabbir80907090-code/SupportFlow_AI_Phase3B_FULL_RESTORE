import {NextRequest,NextResponse} from 'next/server';
import {adminDb} from '@/lib/telegram-server';
import {hashWebsiteOrderToken,normalizeWebsiteOrder,readWebsiteOrderToken,readBoundedJson,uuidPattern,WebsiteOrderBodyError} from '@/lib/website-order-input';

export const runtime='nodejs';
const headers={'Cache-Control':'no-store'};
function fail(error:string,status:number){return NextResponse.json({error},{status,headers});}
export async function POST(req:NextRequest,{params}:{params:Promise<{connectionId:string}>}){
 const {connectionId}=await params;
 const token=readWebsiteOrderToken(req.headers.get('authorization'));
 if(!uuidPattern.test(connectionId)||!token)return fail('Invalid or disabled website order credential',401);
 // Do not accept workspace IDs, payment credentials or approval status from callers.
 let input;
 try{input=normalizeWebsiteOrder(await readBoundedJson(req,32000));}
 catch(e){if(e instanceof WebsiteOrderBodyError)return fail(e.message,e.status);return fail(e instanceof Error?e.message:'Invalid order payload',400);}
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key)return fail('Website order service unavailable',503);
 try{
  // The database resolves the workspace solely from this connection and credential.
  const {data,error}=await adminDb(url,key).rpc('intake_website_order',{
   p_connection_id:connectionId,p_token_hash:hashWebsiteOrderToken(token),p_input:input
  });
  if(error)return error.code==='22023'?fail('Invalid order payload',400):fail('Order could not be saved; retry later',503);
  if(data?.error==='unauthorized')return fail('Invalid or disabled website order credential',401);
  if(data?.error==='conflict')return fail('This external order ID already exists with different details',409);
  if(typeof data?.orderId!=='string'||typeof data?.duplicate!=='boolean'||!['pending','confirmed','rejected','cancelled'].includes(data?.status))
   return fail('Order could not be saved; retry later',503);
  return NextResponse.json({orderId:data.orderId,status:data.status,duplicate:data.duplicate},{status:data.duplicate?200:201,headers});
 }catch{return fail('Website order service unavailable',503);}
}
