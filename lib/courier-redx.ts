import {createHmac,timingSafeEqual} from 'node:crypto';

// Verified REDX OpenAPI contract: https://redx.com.bd/developer-api/
// The adapter is intentionally REDX-only; other companies require verified docs.
const REDX_BASE='https://openapi.redx.com.bd/v1.0.0-beta';
export const courierTrackingStates=['booked','pickup_pending','in_transit','held','returning','returned','delivered','failed','cancelled','unknown'] as const;
export type CourierTrackingState=typeof courierTrackingStates[number];
export type RedxDraft={recipientName:string;recipientPhone:string;recipientAddress:string;deliveryAreaId:number;pickupStoreId:number;weightGrams:number;codAmount:number;declaredValue:number;closedBox:boolean;instruction:string};
export type RedxSelection={deliveryArea:string;pickupStore:string;pickupAreaId:number};
export type RedxQuote={deliveryCharge:number;codCharge:number};
export type RedxChoices={areas:{id:number;name:string;division:string}[];stores:{id:number;name:string;areaId:number;areaName:string;address:string}[]};
const safeId=/^[A-Za-z0-9_-]{1,100}$/;
const object=(value:unknown):Record<string,unknown>=>{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid courier payload');
 return value as Record<string,unknown>;
};
function text(value:unknown,max:number,min=1):string{
 if(typeof value!=='string'||value.length>max||value.trim().length<min||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value))throw Error('Invalid recipient or parcel details');
 return value.trim();
}
const id=(value:unknown):number=>{if(typeof value!=='number'||!Number.isSafeInteger(value)||value<1||value>2147483647)throw Error('Choose a valid REDX area and pickup store');return value;};
function amount(value:unknown):number{
 if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>1000000||Number(value.toFixed(2))!==value)throw Error('Enter an explicit BDT amount, max 1,000,000');
 return value;
}
export function normalizeRedxDraft(value:unknown):RedxDraft{
 const data=object(value);
 if(Object.keys(data).some(key=>!['recipientName','recipientPhone','recipientAddress','deliveryAreaId','pickupStoreId','weightGrams','codAmount','declaredValue','closedBox','instruction'].includes(key)))throw Error('Unsupported courier field');
 const recipientName=text(data.recipientName,160);
 const rawPhone=text(data.recipientPhone,40).replace(/[ ()-]/g,'').replace(/^\+880|^880/,'0');
 if(!/^01[3-9]\d{8}$/.test(rawPhone))throw Error('Enter a valid Bangladesh mobile number');
 const recipientAddress=text(data.recipientAddress,1000,5);
 const deliveryAreaId=id(data.deliveryAreaId),pickupStoreId=id(data.pickupStoreId);
 if(typeof data.weightGrams!=='number'||!Number.isInteger(data.weightGrams)||data.weightGrams<1||data.weightGrams>30000)throw Error('Enter parcel weight in grams (1–30,000)');
 const codAmount=amount(data.codAmount),declaredValue=amount(data.declaredValue);
 if(typeof data.closedBox!=='boolean')throw Error('Choose whether the recipient may inspect the parcel');
 return {recipientName,recipientPhone:rawPhone,recipientAddress,deliveryAreaId,pickupStoreId,weightGrams:data.weightGrams,codAmount,declaredValue,closedBox:data.closedBox,instruction:data.instruction===undefined?'':text(data.instruction,300,0)};
}
export function validateTrackingId(value:unknown):string{
 if(typeof value!=='string'||!safeId.test(value))throw Error('Enter a valid tracking ID');
 return value;
}
export function validateManualStatus(value:unknown):CourierTrackingState{
 if(typeof value!=='string'||!(courierTrackingStates as readonly string[]).includes(value))throw Error('Select a valid tracking status');
 return value as CourierTrackingState;
}
function positiveInt(value:unknown){return typeof value==='number'&&Number.isInteger(value)&&value>0&&value<=2147483647;}
function boundedLabel(value:unknown,max=300){return typeof value==='string'&&value.trim().length>0&&value.length<=max?value.trim():null;}
async function readJson(res:Response){
 if(!res.ok)throw Error('REDX request failed');
 const reader=res.body?.getReader();if(!reader)throw Error('REDX returned no response');
 let size=0,body='';const decoder=new TextDecoder('utf-8',{fatal:true});
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2_000_000){await reader.cancel().catch(()=>{});throw Error('REDX response exceeded size limit');}body+=decoder.decode(value,{stream:true});}body+=decoder.decode();return object(JSON.parse(body));}finally{reader.releaseLock();}
}
type Fetcher=typeof fetch;
async function request(token:string,path:string,method:'GET'|'POST'='GET',body?:object,fetcher:Fetcher=fetch){
 if(typeof token!=='string'||!token.trim()||token.length>4096||/[\r\n]/.test(token))throw Error('Invalid REDX access token');
 return readJson(await fetcher(REDX_BASE+path,{
  method,headers:{'API-ACCESS-TOKEN':'Bearer '+token.trim(),...(body?{'Content-Type':'application/json'}:{})},
  body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(12000),cache:'no-store',redirect:'error'
 }));
}
export async function getRedxChoices(token:string,fetcher:Fetcher=fetch):Promise<RedxChoices>{
 const [areaResponse,storeResponse]=await Promise.all([request(token,'/areas','GET',undefined,fetcher),request(token,'/pickup/stores','GET',undefined,fetcher)]);
 if(!Array.isArray(areaResponse.areas)||!Array.isArray(storeResponse.pickup_stores)||areaResponse.areas.length>15000||storeResponse.pickup_stores.length>1000)throw Error('REDX area or store response was invalid');
 const areas=areaResponse.areas.flatMap((row:unknown)=>{const a=object(row),name=boundedLabel(a.name);return positiveInt(a.id)&&name?[{id:a.id as number,name,division:boundedLabel(a.division_name)??''}]:[]});
 const stores=storeResponse.pickup_stores.flatMap((row:unknown)=>{const s=object(row),name=boundedLabel(s.name);return positiveInt(s.id)&&positiveInt(s.area_id)&&name?[{id:s.id as number,name,areaId:s.area_id as number,areaName:boundedLabel(s.area_name)??'',address:boundedLabel(s.address,1000)??''}]:[]});
 if(!areas.length||!stores.length)throw Error('No REDX delivery areas or pickup stores available');
 return {areas,stores};
}
export function resolveRedxSelection(draft:RedxDraft,choices:RedxChoices):RedxSelection{
 const area=choices.areas.find(a=>a.id===draft.deliveryAreaId),store=choices.stores.find(s=>s.id===draft.pickupStoreId);
 if(!area||!store)throw Error('Choose a currently available REDX delivery area and pickup store');
 return {deliveryArea:area.name,pickupStore:store.name,pickupAreaId:store.areaId};
}
export async function getRedxQuote(token:string,draft:RedxDraft,selection:RedxSelection,fetcher:Fetcher=fetch):Promise<RedxQuote>{
 const query=new URLSearchParams({delivery_area_id:String(draft.deliveryAreaId),pickup_area_id:String(selection.pickupAreaId),cash_collection_amount:String(draft.codAmount),weight:String(draft.weightGrams)});
 const data=await request(token,'/charge/charge_calculator?'+query,'GET',undefined,fetcher);
 return {deliveryCharge:amount(data.deliveryCharge),codCharge:amount(data.codCharge)};
}
export async function createRedxParcel(token:string,invoice:string,draft:RedxDraft,selection:RedxSelection,fetcher:Fetcher=fetch){
 if(!safeId.test(invoice))throw Error('Invalid merchant invoice');
 const data=await request(token,'/parcel','POST',{
  customer_name:draft.recipientName,customer_phone:draft.recipientPhone,delivery_area:selection.deliveryArea,delivery_area_id:draft.deliveryAreaId,customer_address:draft.recipientAddress,
  merchant_invoice_id:invoice,cash_collection_amount:String(draft.codAmount),parcel_weight:String(draft.weightGrams),value:String(draft.declaredValue),is_closed_box:draft.closedBox,pickup_store_id:draft.pickupStoreId,
  ...(draft.instruction?{instruction:draft.instruction}:{})
 },fetcher);
 return {trackingId:validateTrackingId(data.tracking_id)};
}
export function redxTrackingState(status:string):CourierTrackingState{
 switch(status){
  case 'pickup-pending':return 'pickup_pending';
  case 'ready-for-delivery':case 'delivery-in-progress':return 'in_transit';
  case 'delivered':return 'delivered';
  case 'agent-hold':case 'agent-area-change':return 'held';
  case 'agent-returning':return 'returning';
  case 'returned':return 'returned';
  case 'cancelled':return 'cancelled';
  case 'failed':return 'failed';
  default:return 'unknown'; // Including provider 'paid'; not delivery/payment evidence.
 }
}
export async function readRedxParcel(token:string,trackingId:string,invoice:string,fetcher:Fetcher=fetch){
 validateTrackingId(trackingId);
 const response=await request(token,'/parcel/info/'+encodeURIComponent(trackingId),'GET',undefined,fetcher),parcel=object(response.parcel);
 if(parcel.tracking_id!==trackingId||parcel.merchant_invoice_id!==invoice)throw Error('REDX parcel did not match this shipment invoice');
 const providerStatus=boundedLabel(parcel.status,100);
 if(!providerStatus||!/^[a-z0-9_-]+$/i.test(providerStatus))throw Error('REDX returned an invalid status');
 const charge=typeof parcel.charge==='number'&&Number.isFinite(parcel.charge)&&parcel.charge>=0&&parcel.charge<=1000000?parcel.charge:null;
 return {trackingId,providerStatus,trackingState:redxTrackingState(providerStatus),charge};
}
export function signedCourierQuote(context:object,draft:RedxDraft,selection:RedxSelection,quote:RedxQuote,secret:string,now=Date.now()){
 if(!secret)throw Error('Courier signing unavailable');const expiry=now+5*60_000;
 const key=createHmac('sha256',secret).update('bartacare:courier:quote:v1').digest();
 return expiry+'.'+createHmac('sha256',key).update(JSON.stringify([expiry,context,draft,selection,quote])).digest('hex');
}
export function validCourierQuote(token:unknown,context:object,draft:RedxDraft,selection:RedxSelection,quote:RedxQuote,secret:string,now=Date.now()){
 if(typeof token!=='string'||!/^\d{13}\.[a-f0-9]{64}$/.test(token)||!secret)return false;
 const expiry=Number(token.split('.')[0]);if(expiry<=now||expiry>now+5*60_000)return false;
 const expected=signedCourierQuote(context,draft,selection,quote,secret,expiry-5*60_000);
 return timingSafeEqual(Buffer.from(token),Buffer.from(expected));
}
