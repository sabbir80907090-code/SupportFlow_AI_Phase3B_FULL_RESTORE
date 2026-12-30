'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {Truck,RefreshCw,ShieldCheck} from 'lucide-react';
import {getSupabase} from '@/lib/supabase';
import type {RedxDraft,RedxChoices,RedxSelection,RedxQuote} from '@/lib/courier-redx';
import {couriers,type CourierProvider} from '@/lib/courier-config';
type Order={id:string;order_number:string;status:string;delivery_name?:string|null;delivery_phone?:string|null;delivery_address?:string|null;total_amount:number|null;currency:string;product_details:string;fulfillment_status?:string};
type Shipment={id:string;provider:CourierProvider;mode:'api'|'manual';booking_state:string;tracking_state:string;merchant_invoice_id:string;tracking_id:string|null;provider_status:string|null;cod_amount:number|null;actual_charge:number|null;estimated_delivery_charge:number|null;estimated_cod_charge:number|null;updated_at:string;last_checked_at:string|null};
type Data={shipment:Shipment|null;connections:CourierProvider[];paymentMethod:string;sourcePayment:string|null;fulfillment:string};
type Review={draft:RedxDraft;selection:RedxSelection;quote:RedxQuote;quoteToken:string};
const input='mt-1 w-full min-w-0 rounded-xl border border-line bg-canvas p-3 text-sm';
const secondary='inline-flex min-h-11 items-center justify-center gap-1 rounded-xl border border-line px-3 py-2 text-sm font-semibold disabled:opacity-50';
const primary='inline-flex min-h-11 items-center justify-center gap-1 rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const statusLabels:Record<string,string>={booked:'Booked',pickup_pending:'Pickup pending',in_transit:'In transit',held:'On hold',returning:'Returning',returned:'Returned',delivered:'Delivered',failed:'Failed',cancelled:'Cancelled',unknown:'Unknown'};
const money=(amount:unknown)=>'৳'+Number(amount??0).toLocaleString('en-BD',{maximumFractionDigits:2});
const emptyDraft=(order:Order)=>({recipientName:order.delivery_name??'',recipientPhone:order.delivery_phone??'',recipientAddress:order.delivery_address??'',deliveryAreaId:'',pickupStoreId:'',weightGrams:'',codAmount:'',declaredValue:'',closedBox:'',instruction:''});

export function OrderCourier({businessId,role,order,onChanged}:{businessId:string;role:string;order:Order;onChanged?:()=>void}){
 const canManage=role==='owner'||role==='admin';
 const [data,setData]=useState<Data|null>(null),[loadedKey,setLoadedKey]=useState(''),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [choices,setChoices]=useState<RedxChoices|null>(null),[areaSearch,setAreaSearch]=useState(''),[draft,setDraft]=useState(emptyDraft(order)),[review,setReview]=useState<Review|null>(null);
 const [mode,setMode]=useState<'none'|'redx'|'manual'>('none'),[manualProvider,setManualProvider]=useState<CourierProvider>('pathao'),[trackingId,setTrackingId]=useState(''),[manualStatus,setManualStatus]=useState('booked'),[manualConfirmed,setManualConfirmed]=useState(false);
 const requestKey=businessId+':'+order.id;
 const runId=useRef(0),locked=useRef(false);
 const request=useCallback(async(method='GET',body?:object,suffix='')=>{
  const db=getSupabase();if(!db)throw Error('Sign in required');const {data:session}=await db.auth.getSession();if(!session.session)throw Error('Sign in required');
  const res=await fetch('/api/couriers/shipments?businessId='+encodeURIComponent(businessId)+'&orderId='+encodeURIComponent(order.id)+suffix,{method,headers:{authorization:'Bearer '+session.session.access_token,...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store'});
  const json=await res.json();
  if(!res.ok)throw Error(json.error||'Courier service unavailable');
  return json;
 },[businessId,order.id]);
 const load=useCallback(async(run:number)=>{
  setLoading(true);
  try{const result=await request();if(runId.current===run){setData(result);setLoadedKey(requestKey);setManualStatus(result.shipment?.tracking_state??'booked');}}
  catch(e){if(runId.current===run){setData(null);setError(e instanceof Error?e.message:'Could not load shipment');}}
  finally{if(runId.current===run)setLoading(false);}
 },[request,requestKey]);
 useEffect(()=>{const run=++runId.current;locked.current=false;setData(null);setLoadedKey('');setChoices(null);setDraft(emptyDraft(order));setReview(null);setMode('none');setTrackingId('');setManualConfirmed(false);setError('');setNotice('');setBusy(false);if(canManage)void load(run);else setLoading(false);return()=>{runId.current++};},[load,canManage,requestKey]);
 const current=loadedKey===requestKey?data:null,shipment=current?.shipment;
 const fieldsLocked=busy||loading;
 async function action(work:()=>Promise<void>){
  if(locked.current||!canManage)return;locked.current=true;const run=runId.current;
  setBusy(true);setError('');setNotice('');
  try{await work()}catch(e){if(runId.current===run)setError(e instanceof Error?e.message:'Courier action failed');}finally{if(runId.current===run){locked.current=false;setBusy(false);}}
 }
 function draftField(name:keyof typeof draft,value:string){setDraft(old=>({...old,[name]:value}));setReview(null);}
 async function redxOptions(){const run=runId.current;await action(async()=>{const result=await request('GET',undefined,'&action=options');if(run===runId.current){setChoices(result);setReview(null);setMode('redx');}});}
 async function getQuote(e:React.FormEvent){
  e.preventDefault();const run=runId.current;
  if([draft.deliveryAreaId,draft.pickupStoreId,draft.weightGrams,draft.codAmount,draft.declaredValue,draft.closedBox].some(v=>v.trim()==='')){setError('Choose a delivery area, pickup store, weight, explicit COD amount (including zero), declared value and parcel inspection preference.');return;}
  await action(async()=>{setReview(null);
   const result=await request('POST',{action:'quote',draft:{...draft,deliveryAreaId:Number(draft.deliveryAreaId),pickupStoreId:Number(draft.pickupStoreId),weightGrams:Number(draft.weightGrams),codAmount:Number(draft.codAmount),declaredValue:Number(draft.declaredValue),closedBox:draft.closedBox==='true'}});
   if(run===runId.current)setReview(result);
  });
 }
 async function mutate(body:object,success:string){
  const run=runId.current;
  await action(async()=>{
   try{
    const result=await request('POST',body);
    if(run!==runId.current)return;
    setData(old=>old?{...old,shipment:result.shipment}:old);setNotice(success);setReview(null);setManualConfirmed(false);onChanged?.();
   }catch(e){
    if(run===runId.current){setReview(null);await load(run);onChanged?.();}
    throw e;
   }
  });
 }
 if(!canManage)return null;
 const canBook=order.status==='confirmed'&&order.currency==='BDT'&&order.total_amount!==null&&['not_started','packing'].includes(order.fulfillment_status??current?.fulfillment??'')&&['not_started','packing'].includes(current?.fulfillment??'');
 const requiresReconcile=shipment?.booking_state==='needs_review'||shipment?.booking_state==='submitting'&&Date.now()-Date.parse(shipment.updated_at)>=120000;
 const selectedArea=choices?.areas.find(a=>String(a.id)===draft.deliveryAreaId);
 const filteredAreas=[...(selectedArea?[selectedArea]:[]),...(choices?.areas.filter(a=>a.id!==selectedArea?.id&&(!areaSearch.trim()||`${a.name} ${a.division}`.toLowerCase().includes(areaSearch.trim().toLowerCase()))).slice(0,500)??[])];
 return <section className="min-w-0 rounded-xl border border-line bg-panel p-3 sm:p-4" aria-label="Courier shipment">
  <div className="flex items-start justify-between gap-2"><div className="flex min-w-0 gap-2"><Truck size={19} aria-hidden="true" className="mt-0.5 shrink-0 text-brand"/><div><h4 className="font-bold text-ink">Courier shipment</h4><p className="mt-1 text-xs text-subtle">Order #{order.order_number} · separate from payment and fulfillment</p></div></div><button type="button" className={secondary} disabled={fieldsLocked} onClick={()=>{setError('');void load(runId.current)}}><RefreshCw className={loading?'animate-spin':''} size={15}/><span className="hidden sm:inline">Refresh</span></button></div>
  {error&&<p role="alert" className="mt-3 break-words rounded-lg border border-rose-500/30 p-3 text-sm text-rose-500">{error}</p>}
  {notice&&<p role="status" className="mt-3 text-sm text-emerald-600">{notice}</p>}
  {loading&&<p role="status" className="mt-3 text-sm text-subtle">Loading courier details…</p>}
  {shipment&&<div className="mt-4 space-y-3">
   <div className="rounded-xl bg-canvas p-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong>{couriers[shipment.provider]?.name??shipment.provider}</strong><span className="text-xs font-semibold text-subtle">{shipment.mode==='api'?'REDX API':'Manual · not provider verified'}</span></div>
    <dl className="mt-3 grid gap-2 text-xs min-[420px]:grid-cols-2">
     <div><dt className="text-subtle">Booking</dt><dd className="font-semibold">{shipment.booking_state.replaceAll('_',' ')}</dd></div><div><dt className="text-subtle">Tracking</dt><dd className="break-all font-semibold">{shipment.tracking_id??'Not available'}</dd></div><div><dt className="text-subtle">Merchant invoice</dt><dd className="break-all font-semibold">{shipment.merchant_invoice_id}</dd></div><div><dt className="text-subtle">Courier status</dt><dd className="font-semibold">{statusLabels[shipment.tracking_state]??'Unknown'}{shipment.provider_status&&<span className="block font-normal text-subtle">REDX: {shipment.provider_status}</span>}</dd></div>
     {shipment.cod_amount!==null&&<div><dt className="text-subtle">COD requested</dt><dd className="font-semibold">{money(shipment.cod_amount)}</dd></div>}
     {shipment.actual_charge!==null&&<div><dt className="text-subtle">Provider charge</dt><dd className="font-semibold">{money(shipment.actual_charge)}</dd></div>}
    </dl>{shipment.last_checked_at&&<p className="mt-3 text-xs text-subtle">Checked {new Date(shipment.last_checked_at).toLocaleString()}</p>}
   </div>
   {shipment.mode==='api'&&<p className="rounded-xl bg-amber-500/10 p-2 text-xs leading-5 text-subtle">Payments recorded later in BartaCare do not change the courier’s cash collection instructions. Reconcile any changes in the merchant portal; do not collect twice.</p>}
   {shipment.mode==='api'&&shipment.booking_state==='booked'&&<button type="button" className={secondary} disabled={fieldsLocked} onClick={()=>void mutate({action:'refresh'},'REDX status refreshed. Local payment and fulfillment are unchanged.')}>Refresh REDX tracking</button>}
   {shipment.mode==='api'&&shipment.booking_state==='submitting'&&!requiresReconcile&&<p className="text-sm text-amber-600">Booking in progress or response missing. Refresh after 2 minutes. Never submit another booking.</p>}
   {requiresReconcile&&<div className="rounded-xl border border-amber-500/30 p-3"><p className="text-sm font-semibold text-ink">Booking needs reconciliation</p><p className="mt-1 text-xs leading-5 text-subtle">Look up the merchant invoice above in your REDX merchant panel. If a parcel exists, enter its tracking ID below. BartaCare will verify that the invoice matches. Do not retry an uncertain booking.</p><label className="mt-3 block text-sm">REDX tracking ID<input className={input} value={trackingId} onChange={e=>setTrackingId(e.target.value)} maxLength={100}/></label><button type="button" disabled={fieldsLocked||!trackingId.trim()} className={primary+' mt-2'} onClick={()=>void mutate({action:'reconcile',trackingId:trackingId.trim()},'REDX shipment reconciled.')}>Verify existing shipment</button></div>}
   {shipment.mode==='manual'&&<div className="flex flex-wrap items-end gap-2"><label className="min-w-0 flex-1 text-sm">Manual status<select className={input} value={manualStatus} onChange={e=>setManualStatus(e.target.value)}>{Object.entries(statusLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><button type="button" className={secondary} disabled={fieldsLocked||manualStatus===shipment.tracking_state} onClick={()=>void mutate({action:'manual-status',trackingState:manualStatus},'Manual tracking status saved.')}>Save status</button></div>}
  </div>}
  {current&&!loading&&!shipment&&<div className="mt-4 space-y-3">
   {order.status!=='confirmed'?<p className="text-sm text-subtle">Confirm the order before recording or booking a shipment.</p>:<>
    <div className="flex flex-wrap gap-2">
     <button type="button" className={mode==='redx'?primary:secondary} disabled={fieldsLocked||!canBook||!current.connections.includes('redx')} onClick={()=>void redxOptions()}>Book with REDX</button>
     <button type="button" className={mode==='manual'?primary:secondary} disabled={fieldsLocked} onClick={()=>{setMode('manual');setReview(null);setError('');setNotice('')}}>Record existing tracking</button>
    </div>
    {!current.connections.includes('redx')&&<p className="text-xs text-subtle">Connect REDX in Settings for API booking. Pathao and Steadfast are manual only; book in their merchant portals.</p>}
    {!canBook&&<p className="text-xs text-subtle">REDX booking needs a confirmed BDT order with a total and fulfillment not started or packing.</p>}
    {mode==='redx'&&choices&&<form onSubmit={getQuote} className="space-y-3 rounded-xl border border-line p-3">
     <p className="text-sm font-bold">Delivery details</p><p className="text-xs text-subtle">Check the recipient against the order. Booking sends these fields to REDX only on final confirmation.</p>
     <label className="block text-sm">Recipient name<input className={input} required maxLength={160} disabled={fieldsLocked} value={draft.recipientName} onChange={e=>draftField('recipientName',e.target.value)}/></label>
     <label className="block text-sm">Bangladesh mobile<input type="tel" className={input} required maxLength={40} disabled={fieldsLocked} value={draft.recipientPhone} onChange={e=>draftField('recipientPhone',e.target.value)}/></label>
     <label className="block text-sm">Full delivery address<textarea className={input} required minLength={5} maxLength={1000} disabled={fieldsLocked} value={draft.recipientAddress} onChange={e=>draftField('recipientAddress',e.target.value)}/></label>
     <label className="block text-sm">Search delivery areas<input className={input} value={areaSearch} onChange={e=>setAreaSearch(e.target.value)} placeholder="Locality or division"/></label>
     <label className="block text-sm">REDX delivery area<select className={input} required disabled={fieldsLocked} value={draft.deliveryAreaId} onChange={e=>draftField('deliveryAreaId',e.target.value)}><option value="">Choose area</option>{filteredAreas.map(a=><option key={a.id} value={a.id}>{a.name}{a.division?' · '+a.division:''}</option>)}</select><span className="text-xs text-subtle">Search to find more areas.</span></label>
     <label className="block text-sm">Pickup store<select className={input} required disabled={fieldsLocked} value={draft.pickupStoreId} onChange={e=>draftField('pickupStoreId',e.target.value)}><option value="">Choose your REDX store</option>{choices.stores.map(s=><option key={s.id} value={s.id}>{s.name}{s.areaName?' · '+s.areaName:''}{s.address?' · '+s.address:''}</option>)}</select></label>
     <div className="grid gap-3 sm:grid-cols-2">
      <label className="block text-sm">Parcel weight (grams)<input type="number" min="1" max="30000" step="1" className={input} required disabled={fieldsLocked} value={draft.weightGrams} onChange={e=>draftField('weightGrams',e.target.value)}/></label>
      <label className="block text-sm">Declared value (BDT)<input type="number" min="0" max="1000000" step=".01" className={input} required disabled={fieldsLocked} value={draft.declaredValue} onChange={e=>draftField('declaredValue',e.target.value)}/></label>
      <label className="block text-sm">Cash to collect (BDT)<input type="number" min="0" max={Number(order.total_amount??0)} step=".01" className={input} required disabled={fieldsLocked} value={draft.codAmount} onChange={e=>draftField('codAmount',e.target.value)}/><span className="text-xs text-subtle">Payment method: {current.paymentMethod}{current.sourcePayment?' · Website reported '+current.sourcePayment:''}; enter 0 if no cash is due. Booking checks the unpaid balance.</span></label>
      <label className="block text-sm">Open before payment?<select className={input} required disabled={fieldsLocked} value={draft.closedBox} onChange={e=>draftField('closedBox',e.target.value)}><option value="">Choose preference</option><option value="true">No · closed box</option><option value="false">Yes · open box</option></select></label>
     </div>
     <label className="block text-sm">Delivery instruction (optional)<input className={input} maxLength={300} disabled={fieldsLocked} value={draft.instruction} onChange={e=>draftField('instruction',e.target.value)}/></label>
     <button className={secondary+' w-full'} type="submit" disabled={fieldsLocked}>Get REDX price estimate</button>
     {review&&<div className="rounded-xl border border-brand/30 bg-brand/5 p-3 space-y-2"><p className="flex gap-2 font-bold text-ink"><ShieldCheck size={18}/> Review booking</p><p className="text-xs text-subtle">{review.draft.recipientName} · {review.draft.recipientPhone}</p><p className="break-words text-xs">{review.draft.recipientAddress}</p><p className="text-xs text-subtle">Pickup: {review.selection.pickupStore}; delivery: {review.selection.deliveryArea}; {review.draft.weightGrams.toLocaleString()} g; declared {money(review.draft.declaredValue)}; {review.draft.closedBox?'closed':'open'} box.</p><p className="text-sm font-semibold">Collect {money(review.draft.codAmount)} on delivery</p><p className="text-sm">Estimated delivery + COD fee: {money(review.quote.deliveryCharge+review.quote.codCharge)}</p><p className="text-xs text-subtle">Quote valid for 5 minutes. Actual carrier charges may differ. Confirming creates a real REDX shipment and may incur courier fees; no customer message or local payment update is sent by BartaCare.</p>
      <button type="button" className={primary+' w-full'} disabled={fieldsLocked} onClick={()=>{if(window.confirm(`Create this REDX parcel with COD ${money(review.draft.codAmount)} and estimated courier fee ${money(review.quote.deliveryCharge+review.quote.codCharge)}?`))void mutate({action:'book',confirm:true,...review},'REDX shipment booked. Check tracking below.')}}>Confirm and book REDX parcel</button>
     </div>}
    </form>}
    {mode==='manual'&&<div className="space-y-3 rounded-xl border border-line p-3"><p className="text-sm font-bold">Manually record a shipment</p><p className="text-xs text-subtle">Use this after booking in the courier merchant portal. BartaCare will not call the provider or verify your tracking status.</p><label className="block text-sm">Courier<select className={input} disabled={fieldsLocked} value={manualProvider} onChange={e=>setManualProvider(e.target.value as CourierProvider)}>{Object.entries(couriers).map(([id,c])=><option key={id} value={id}>{c.name}</option>)}</select></label><p className="text-xs"><a href={couriers[manualProvider].portal} target="_blank" rel="noreferrer" className="text-brand underline">Open merchant portal</a></p><label className="block text-sm">Existing tracking ID<input className={input} disabled={fieldsLocked} value={trackingId} onChange={e=>setTrackingId(e.target.value)} maxLength={100}/></label><label className="block text-sm">Status from merchant portal<select className={input} disabled={fieldsLocked} value={manualStatus} onChange={e=>setManualStatus(e.target.value)}>{Object.entries(statusLabels).map(([code,label])=><option key={code} value={code}>{label}</option>)}</select></label><label className="flex items-start gap-2 text-xs"><input className="mt-1" type="checkbox" checked={manualConfirmed} onChange={e=>setManualConfirmed(e.target.checked)}/>I already booked this parcel outside BartaCare and reviewed the tracking details.</label><button type="button" className={primary} disabled={fieldsLocked||!manualConfirmed||!trackingId.trim()} onClick={()=>void mutate({action:'manual-register',confirm:true,provider:manualProvider,trackingId:trackingId.trim(),trackingState:manualStatus},'Manual tracking recorded.')}>Save existing shipment</button></div>}
   </>}
  </div>}
 </section>;
}
