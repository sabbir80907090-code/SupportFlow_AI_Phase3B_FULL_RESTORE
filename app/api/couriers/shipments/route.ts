import {NextRequest,NextResponse} from 'next/server';
import {authorizeCourierManager} from '@/lib/courier-auth';
import {decryptChannelCredential} from '@/lib/support-channel-credentials';
import {isCourier} from '@/lib/courier-config';
import {readBoundedJson,WebsiteOrderBodyError,uuidPattern} from '@/lib/website-order-input';
import {createRedxParcel,getRedxChoices,getRedxQuote,normalizeRedxDraft,readRedxParcel,resolveRedxSelection,signedCourierQuote,validCourierQuote,validateManualStatus,validateTrackingId,type RedxDraft,type RedxSelection,type RedxQuote} from '@/lib/courier-redx';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
const shipmentColumns='id,business_id,order_id,provider,mode,booking_state,tracking_state,merchant_invoice_id,tracking_id,provider_status,cod_amount,declared_value,weight_grams,estimated_delivery_charge,estimated_cod_charge,actual_charge,created_at,updated_at,last_checked_at';
const orderColumns='id,business_id,order_number,status,total_amount,currency,local_payment_method,payment_status,fulfillment_status,delivery_name,delivery_phone,delivery_address';
const headers={'Cache-Control':'no-store'};
function reply(data:object,status=200){return NextResponse.json(data,{status,headers});}
function fail(error:string,status=400){return reply({error},status);}
type Auth=NonNullable<Awaited<ReturnType<typeof authorizeCourierManager>>>;
type Order={id:string;business_id:string;order_number:string;status:string;total_amount:number|null;currency:string;local_payment_method:string;payment_status:string|null;fulfillment_status:string;delivery_name:string|null;delivery_phone:string|null;delivery_address:string|null};
type Shipment={id:string;provider:string;mode:string;booking_state:string;tracking_state:string;merchant_invoice_id:string;tracking_id?:string|null;updated_at:string};
async function orderContext(auth:Auth,orderId:string){
 const {data,error}=await auth.db.from('orders').select(orderColumns).eq('business_id',auth.businessId).eq('id',orderId).maybeSingle();
 if(error)throw Error('Orders unavailable');return data as Order|null;
}
async function shipmentContext(auth:Auth,orderId:string){
 const {data,error}=await auth.db.from('courier_shipments').select(shipmentColumns).eq('business_id',auth.businessId).eq('order_id',orderId).maybeSingle();
 if(error)throw Error('Courier shipment unavailable');return data as Shipment|null;
}
async function redxCredential(auth:Auth){
 const {data,error}=await auth.db.from('courier_connections').select('credentials_ciphertext,updated_at').eq('business_id',auth.businessId).eq('provider','redx').maybeSingle();
 if(error||!data)throw Error('Connect REDX in Settings first');
 const credential=JSON.parse(decryptChannelCredential(data.credentials_ciphertext,'courier:'+auth.businessId+':redx'));
 if(typeof credential.access_token!=='string'||!credential.access_token.trim())throw Error('REDX access token unavailable');
 return {token:credential.access_token,updatedAt:String(data.updated_at)};
}
function eligible(order:Order,draft?:RedxDraft){
 if(order.status!=='confirmed'||order.currency!=='BDT'||order.total_amount===null||!Number.isFinite(Number(order.total_amount))||!['not_started','packing'].includes(order.fulfillment_status))throw Error('Book only a confirmed BDT order with a total that is not yet shipped or delivered');
 if(draft&&(draft.codAmount>Number(order.total_amount)||draft.codAmount>0&&(order.local_payment_method!=='cod'||order.payment_status==='paid')))throw Error('Positive COD requires locally selected COD and no paid source status; enter no more than the remaining unpaid amount');
}
function quoteContext(auth:Auth,order:Order,version:string){
 return {businessId:auth.businessId,userId:auth.userId,orderId:order.id,currency:order.currency,total:Number(order.total_amount),method:order.local_payment_method,sourcePayment:order.payment_status,fulfillment:order.fulfillment_status,connectionUpdatedAt:version};
}
function readSelection(value:unknown):RedxSelection{
 const s=value as RedxSelection|null;
 if(!s||typeof s.deliveryArea!=='string'||typeof s.pickupStore!=='string'||s.deliveryArea.length>300||s.pickupStore.length>300||!Number.isInteger(s.pickupAreaId))throw Error('Review a current courier quote');
 return {deliveryArea:s.deliveryArea,pickupStore:s.pickupStore,pickupAreaId:s.pickupAreaId};
}
function readQuote(value:unknown):RedxQuote{
 const q=value as RedxQuote|null;
 if(!q||![q.deliveryCharge,q.codCharge].every(x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1000000))throw Error('Review a current courier quote');
 return {deliveryCharge:q.deliveryCharge,codCharge:q.codCharge};
}
function bookingError(value:unknown){
 switch(value){
 case 'unauthorized':return fail('Owner or admin access required',403);
 case 'not_found':return fail('Order not found',404);
 case 'exists':return fail('Shipment already registered or booking outcome needs review. Do not submit another.',409);
 case 'ineligible':return fail('Order is no longer eligible for booking',409);
 case 'order_changed':case 'connection_changed':return fail('Order or courier connection changed. Review a new quote.',409);
 case 'cod_ineligible':return fail('COD exceeds the currently unpaid balance or does not match the selected payment method',409);
 default:return fail('Courier booking could not be reserved',503);
 }
}
export async function GET(req:NextRequest){
 try{
  const auth=await authorizeCourierManager(req);if(!auth)return fail('Owner or admin access required',403);
  const orderId=req.nextUrl.searchParams.get('orderId')??'';if(!uuidPattern.test(orderId))return fail('Order required');
  const order=await orderContext(auth,orderId);if(!order)return fail('Order not found',404);
  const shipment=await shipmentContext(auth,orderId);
  if(req.nextUrl.searchParams.get('action')==='options'){
   if(shipment)return fail('Shipment already registered',409);
   try{eligible(order);const credential=await redxCredential(auth);return reply(await getRedxChoices(credential.token));}catch{return fail('Could not load active REDX areas and pickup stores. Check the saved REDX setup or order eligibility.',422);}
  }
  const {data,error}=await auth.db.from('courier_connections').select('provider').eq('business_id',auth.businessId);
  if(error)return fail('Courier connections unavailable',503);
  return reply({shipment,connections:(data??[]).map(c=>c.provider),paymentMethod:order.local_payment_method,sourcePayment:order.payment_status,fulfillment:order.fulfillment_status});
 }catch{return fail('Courier shipment settings unavailable',503);}
}
export async function POST(req:NextRequest){
 try{
  const auth=await authorizeCourierManager(req);if(!auth)return fail('Owner or admin access required',403);
  const orderId=req.nextUrl.searchParams.get('orderId')??'';if(!uuidPattern.test(orderId))return fail('Order required');
  const raw=await readBoundedJson(req,16000);if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail('Invalid request');
  const body=raw as Record<string,unknown>;
  const order=await orderContext(auth,orderId);if(!order)return fail('Order not found',404);
  const shipment=await shipmentContext(auth,orderId);
  if(body.action==='quote'||body.action==='book'){
   if(shipment)return fail('Shipment already registered or booking outcome needs review. Do not submit another.',409);
   let draft:RedxDraft;
   try{draft=normalizeRedxDraft(body.draft);eligible(order,draft);}catch(e){return fail(e instanceof Error?e.message:'Invalid parcel details',422);}
   let credential;
   try{credential=await redxCredential(auth);}catch{return fail('Connect REDX in Settings before booking',422);}
   const signingKey=process.env.SUPPORTFLOW_CREDENTIAL_ENCRYPTION_KEY??'';
   if(!signingKey)return fail('Courier review signing unavailable',503);
   const context=quoteContext(auth,order,credential.updatedAt);
   if(body.action==='quote'){
    try{
     const selection=resolveRedxSelection(draft,await getRedxChoices(credential.token)),quote=await getRedxQuote(credential.token,draft,selection);
     return reply({draft,selection,quote,quoteToken:signedCourierQuote(context,draft,selection,quote,signingKey)});
    }catch{return fail('REDX quote unavailable. No booking was made.',503);}
   }
   if(body.confirm!==true)return fail('Review the courier quote and explicitly confirm booking',409);
   let selection:RedxSelection,quote:RedxQuote;
   try{selection=readSelection(body.selection);quote=readQuote(body.quote);}catch{return fail('Review a current courier quote',409);}
   if(!validCourierQuote(body.quoteToken,context,draft,selection,quote,signingKey))return fail('Review expired or details changed. Get a fresh courier quote.',409);
   // One atomic reservation, before the only external write. Never automatically
   // retry a request whose provider outcome may be uncertain.
   const {data:reservation,error}=await auth.db.rpc('reserve_courier_shipment',{p_business_id:auth.businessId,p_order_id:orderId,p_actor:auth.userId,p_connection_updated_at:credential.updatedAt,
    p_review:{recipientName:draft.recipientName,recipientPhone:draft.recipientPhone,recipientAddress:draft.recipientAddress,deliveryAreaId:draft.deliveryAreaId,pickupStoreId:draft.pickupStoreId,weightGrams:draft.weightGrams,codAmount:draft.codAmount,declaredValue:draft.declaredValue,estimatedDeliveryCharge:quote.deliveryCharge,estimatedCodCharge:quote.codCharge,expectedTotal:Number(order.total_amount),expectedMethod:order.local_payment_method,expectedSourcePayment:order.payment_status,expectedFulfillment:order.fulfillment_status}});
   if(error||!reservation)return fail('Could not reserve shipment. No courier booking was sent by this request.',503);
   if(reservation.error)return bookingError(reservation.error);
   if(typeof reservation.id!=='string'||typeof reservation.merchantInvoiceId!=='string')return fail('Booking reservation unresolved; review shipment before trying again.',503);
   let trackingId:string;
   try{trackingId=(await createRedxParcel(credential.token,reservation.merchantInvoiceId,draft,selection)).trackingId;}
   catch{
    try{await auth.db.rpc('finish_courier_booking',{p_business_id:auth.businessId,p_shipment_id:reservation.id,p_tracking_id:null});}catch{}
    return fail('REDX booking outcome is uncertain. Check your REDX merchant panel with the invoice ID; do not book again.',409);
   }
   const completion=await auth.db.rpc('finish_courier_booking',{p_business_id:auth.businessId,p_shipment_id:reservation.id,p_tracking_id:trackingId});
   if(completion.error||completion.data!==true)return fail('REDX returned a tracking ID but saving it is unresolved. Use the merchant invoice to reconcile, not another booking.',409);
   return reply({shipment:await shipmentContext(auth,orderId)},201);
  }
  if(body.action==='manual-register'){
   if(body.confirm!==true)return fail('Confirm that this was already booked outside BartaCare',409);
   if(shipment)return fail('Shipment already registered',409);
   if(!isCourier(body.provider))return fail('Select a supported courier');
   let trackingId,trackingState;try{trackingId=validateTrackingId(body.trackingId);trackingState=validateManualStatus(body.trackingState);}catch(e){return fail(e instanceof Error?e.message:'Invalid tracking');}
   const {data,error}=await auth.db.rpc('register_manual_courier_shipment',{p_business_id:auth.businessId,p_order_id:orderId,p_actor:auth.userId,p_provider:body.provider,p_tracking_id:trackingId,p_tracking_state:trackingState});
   if(error||!data)return fail('Could not register manual shipment. Check the tracking ID for duplicates.',409);
   if(data.error)return bookingError(data.error);
   return reply({shipment:await shipmentContext(auth,orderId)},201);
  }
  if(!shipment)return fail('Shipment not found',404);
  if(body.action==='manual-status'){
   if(shipment.mode!=='manual')return fail('Only a manually recorded shipment can have a manual status',409);
   let state;try{state=validateManualStatus(body.trackingState);}catch(e){return fail(e instanceof Error?e.message:'Invalid tracking');}
   const {error,data}=await auth.db.from('courier_shipments').update({tracking_state:state,updated_at:new Date().toISOString()}).eq('business_id',auth.businessId).eq('order_id',orderId).eq('id',shipment.id).eq('mode','manual').eq('updated_at',shipment.updated_at).select('id').maybeSingle();
   if(error||!data)return fail('Shipment changed; refresh first',409);
   return reply({shipment:await shipmentContext(auth,orderId)});
  }
  if(body.action==='refresh'||body.action==='reconcile'){
   if(shipment.mode!=='api'||shipment.provider!=='redx')return fail('This courier is manually tracked',409);
   if(body.action==='reconcile'&&!(shipment.booking_state==='needs_review'||shipment.booking_state==='submitting'&&Date.now()-Date.parse(shipment.updated_at)>=120000))return fail('Booking is not ready for reconciliation',409);
   if(body.action==='refresh'&&shipment.booking_state!=='booked')return fail('Reconcile this booking before refreshing tracking',409);
   let trackingId:string;try{trackingId=validateTrackingId(body.action==='reconcile'?body.trackingId:shipment.tracking_id);}catch{return fail('A valid REDX tracking ID is required');}
   try{
    const credential=await redxCredential(auth),verified=await readRedxParcel(credential.token,trackingId,shipment.merchant_invoice_id),now=new Date().toISOString();
    const {error,data}=await auth.db.from('courier_shipments').update({booking_state:'booked',tracking_id:verified.trackingId,provider_status:verified.providerStatus,tracking_state:verified.trackingState,actual_charge:verified.charge,last_checked_at:now,updated_at:now}).eq('business_id',auth.businessId).eq('order_id',orderId).eq('id',shipment.id).eq('mode','api').eq('updated_at',shipment.updated_at).select('id').maybeSingle();
    if(error||!data)return fail('Shipment changed; refresh first',409);
    return reply({shipment:await shipmentContext(auth,orderId)});
   }catch{return fail('REDX status could not be verified against this merchant invoice. No status was changed.',422);}
  }
  return fail('Unsupported courier action');
 }catch(e){if(e instanceof WebsiteOrderBodyError)return fail(e.message,e.status);return fail('Courier service unavailable. Refresh the order before submitting again.',503);}
}
