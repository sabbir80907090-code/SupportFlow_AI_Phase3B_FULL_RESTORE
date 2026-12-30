'use client';

import {useCallback,useEffect,useRef,useState,type ReactNode} from 'react';
import {CheckCircle2,ChevronRight,ClipboardList,RefreshCw,Wallet,X} from 'lucide-react';
import {getSupabase} from '@/lib/supabase';
import {fulfillmentActions,fulfillmentLabels,orderLabel,parsePaymentAmount,paymentLabels,type ApprovalStatus,type FulfillmentStatus,type PaymentEvent,type PaymentMethod} from '@/lib/order-operations';

type Order={id:string;order_number:string;status:ApprovalStatus;fulfillment_status?:FulfillmentStatus|null;local_payment_method?:PaymentMethod|null;local_payment_state?:string|null;payment_status?:string|null;website_connection_id?:string|null;total_amount:number|null;currency:string};
type Summary={state:string;method:PaymentMethod;total:number|null;currency:string;received:number;codCollected:number;codRemitted:number;codFee:number;refunded:number;outstanding:number|null;courierDue:number;receivedByBusiness:number;netCustomerPaid:number;events:Array<{id:string;event_type:PaymentEvent;amount:number;created_at:string}>;stages:Array<{id:string;from_status:FulfillmentStatus;to_status:FulfillmentStatus;created_at:string}>};
type Props={businessId:string;role:string;order:Order;onChanged:()=>void|Promise<void>;onClose:()=>void;children?:ReactNode};
const control='min-h-11 w-full rounded-xl border border-line bg-canvas px-3 py-2.5 text-sm text-ink outline-none focus:border-brand';
const secondary='inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-3 py-2 text-sm font-semibold text-ink hover:bg-canvas disabled:opacity-50';
const primary='inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const actions:Record<FulfillmentStatus,string>={not_started:'Not started',packing:'Start packing',shipped:'Mark shipped',delivered:'Mark delivered',returned:'Record return',cancelled:'Cancel fulfillment'};
export function OrderOperations({businessId,role,order,onChanged,onClose,children}:Props){
 const allowed=role==='owner'||role==='admin',db=getSupabase();
 const [summary,setSummary]=useState<Summary|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [action,setAction]=useState<FulfillmentStatus|null>(null),[event,setEvent]=useState<PaymentEvent>('received'),[amount,setAmount]=useState('');
 const [attempt,setAttempt]=useState<{id:string;type:PaymentEvent;amount:number}|null>(null);
 const lock=useRef(false),generation=useRef(0);
 const scope={p_business_id:businessId,p_order_id:order.id};
 const load=useCallback(async(run:number)=>{
  if(!db||!allowed)return;
  setLoading(true);
  try{
   const result=await db.rpc('get_order_payment_summary',{p_business_id:businessId,p_order_id:order.id});
   if(result.error||!result.data)throw Error(result.error?.message||'Could not load order payment summary');
   if(generation.current===run)setSummary(result.data as Summary);
  }catch(e){if(generation.current===run){setSummary(null);setError(e instanceof Error?e.message:'Could not load payment details');}}
  finally{if(generation.current===run)setLoading(false);}
 },[db,allowed,businessId,order.id]);
 useEffect(()=>{const run=++generation.current;void load(run);return()=>{generation.current++;};},[load]);
 const stage=order.fulfillment_status??'not_started',next=fulfillmentActions(order.status,stage);
 const closed=order.status==='rejected'||order.status==='cancelled'||stage==='cancelled'||stage==='returned';
 const format=(v:number|null|undefined)=>v===null||v===undefined?'—':order.currency+' '+Number(v).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
 async function mutate(name:string,args:Record<string,unknown>,label:string){
  if(!db||!allowed||lock.current)return false;
  const run=generation.current;lock.current=true;setBusy(true);setError('');setNotice('');
  try{
   const result=await db.rpc(name,{...scope,...args});
   if(result.error)throw Error(result.error.message);
   if(run!==generation.current)return false;
   setNotice(label);await Promise.resolve(onChanged());await load(run);return true;
  }catch(e){if(run===generation.current)setError(e instanceof Error?e.message:'Could not save changes. Refresh before retrying.');return false;}
  finally{lock.current=false;if(run===generation.current)setBusy(false);}
 }
 async function record(){
  const value=attempt?.amount??parsePaymentAmount(amount);
  if(value===null||!db||!allowed||lock.current||!summary)return;
  const current=attempt??{id:crypto.randomUUID(),type:effectiveEvent,amount:value};setAttempt(current);
  const run=generation.current;lock.current=true;setBusy(true);setError('');setNotice('');
  try{
   const result=await db.rpc('record_order_payment',{...scope,p_request_id:current.id,p_event_type:current.type,p_amount:current.amount});
   if(run!==generation.current)return;
   if(result.error){
    setError(result.error.message);
    // Only a definitive validation/authorization failure permits editing the request.
    if(['23514','42501','23505','22003','22P02'].includes(result.error.code))setAttempt(null);
    else setError('Could not confirm the save. Retry the same record; it will not be counted twice.');
    return;
   }
   setAttempt(null);setAmount('');setNotice(result.data?.duplicate?'Payment record was already saved.':'Payment record saved.');await Promise.resolve(onChanged());await load(run);
  }catch{if(run===generation.current)setError('Could not confirm the save. Retry the same record; it will not be counted twice.');}
  finally{lock.current=false;if(run===generation.current)setBusy(false);}
 }
 if(!allowed)return null;
 const method=summary?.method??order.local_payment_method??'unknown';
 const eventChoices:PaymentEvent[]=(closed?[]:['received',...(method==='cod'?['cod_collected' as const]:[])] as PaymentEvent[]).concat(method==='cod'?['cod_remitted','cod_fee']:[],['refund']);
 const effectiveEvent=eventChoices.includes(event)?event:eventChoices[0]??'refund';
 const canRecord=!!summary&&summary.total!==null&&method!=='unknown'&&(attempt!==null||parsePaymentAmount(amount)!==null);
 return <section aria-label={'Manage order '+order.order_number} className="mb-5 min-w-0 space-y-4 rounded-2xl border border-brand/40 bg-panel p-3 sm:p-5">
  <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-xs font-semibold text-brand">ORDER #{order.order_number}</p><h3 className="text-lg font-bold text-ink">Manage order</h3><p className="text-xs text-subtle">Approval, delivery and payment are separate records.</p></div><button type="button" className={secondary} onClick={onClose} disabled={busy||!!attempt} aria-label="Close order management"><X size={16}/> Close</button></div>
  {notice&&<p role="status" className="rounded-xl bg-emerald-500/10 p-3 text-sm text-emerald-600 dark:text-emerald-400">{notice}</p>}
  {error&&<p role="alert" className="rounded-xl bg-rose-500/10 p-3 text-sm text-rose-500">{error}</p>}
  <div className="space-y-3 rounded-xl border border-line bg-canvas p-3 sm:p-4">
   <h4 className="flex items-center gap-2 font-bold"><ClipboardList size={18} className="text-brand"/> Fulfillment</h4>
   <div className="flex flex-wrap gap-2 text-xs"><span className="rounded-lg border border-line px-2 py-1">Approval: {orderLabel(order.status)}</span><span className="rounded-lg bg-brand/10 px-2 py-1 font-semibold text-brand">{fulfillmentLabels[stage]}</span></div>
   <div className="flex flex-wrap items-center gap-1 text-xs text-subtle">{(['not_started','packing','shipped','delivered'] as FulfillmentStatus[]).map((s,i)=><span key={s} className="flex items-center gap-1">{i>0&&<ChevronRight size={12}/>}<span className={s===stage?'font-bold text-brand':''}>{s==='not_started'?'Confirmed':fulfillmentLabels[s]}</span></span>)}</div>
   {order.status==='pending'?<p className="text-sm text-subtle">Approve the order before you start packing.</p>:next.length===0?<p className="text-sm text-subtle">No further fulfillment actions are available.</p>:<div className="flex flex-wrap gap-2">{next.map(s=><button key={s} type="button" disabled={busy} className={s==='returned'||s==='cancelled'?secondary:primary} onClick={()=>setAction(s)}>{actions[s]}</button>)}</div>}
   {action&&<div className="space-y-2 rounded-xl border border-line bg-panel p-3"><p className="text-sm font-semibold">Record {fulfillmentLabels[action].toLowerCase()}?</p><p className="text-xs text-subtle">Only BartaCare changes. No stock, website, courier, or payment action is triggered.</p><div className="flex flex-wrap gap-2"><button type="button" className={secondary} disabled={busy} onClick={()=>setAction(null)}>Back</button><button type="button" className={primary} disabled={busy} onClick={async()=>{if(await mutate('set_order_fulfillment',{p_status:action,p_expected_status:stage},'Fulfillment updated.'))setAction(null)}}><CheckCircle2 size={16}/> Save stage</button></div></div>}
   {!!summary?.stages.length&&<details className="text-sm"><summary className="cursor-pointer text-subtle">Stage history</summary><ul className="mt-2 space-y-1 text-xs">{summary.stages.map(x=><li key={x.id}>{fulfillmentLabels[x.from_status]} → {fulfillmentLabels[x.to_status]} · {new Date(x.created_at).toLocaleString()}</li>)}</ul></details>}
  </div>
  <div className="space-y-3 rounded-xl border border-line bg-canvas p-3 sm:p-4">
   <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="flex items-center gap-2 font-bold"><Wallet size={18} className="text-brand"/> Payment & COD</h4><button type="button" disabled={busy||loading} className={secondary} onClick={()=>{setError('');void load(generation.current)}}><RefreshCw size={15}/> Refresh</button></div>
   {order.website_connection_id&&<p className="rounded-lg border border-line p-2 text-xs text-subtle">Website-reported payment: <strong className="text-ink">{orderLabel(order.payment_status)}</strong>. Reconcile it against actual receipts before recording payment here.</p>}
   {loading&&!summary?<p className="text-sm text-subtle">Loading payment records…</p>:summary?<><div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
    {[[ 'Order total',format(summary.total) ],['Local payment status',orderLabel(summary.state)],['Customer paid (net)',format(summary.netCustomerPaid)],['Remaining order amount',closed?'Closed order':format(summary.outstanding)],['Courier owes business',format(summary.courierDue)],['Received by business (net)',format(summary.receivedByBusiness)],['Courier fees recorded',format(summary.codFee)],['Refunds recorded',format(summary.refunded)]].map(([label,value])=><div key={label} className="min-w-0 rounded-xl border border-line bg-panel p-3"><p className="text-xs leading-4 text-subtle">{label}</p><strong className="mt-1 block break-words tabular-nums">{value}</strong></div>)}
   </div><label className="block text-sm font-semibold">Payment method<select className={control+' mt-1'} value={method} disabled={busy||closed||summary.events.length>0||!!attempt} onChange={e=>{const selected=e.target.value as PaymentMethod;setEvent('received');void mutate('set_order_payment_method',{p_method:selected},'Payment method saved.')}}><option value="unknown">Not selected</option><option value="prepaid">Prepaid / direct payment</option><option value="cod">Cash on delivery (COD)</option></select></label>
   <p className="text-xs text-subtle">This ledger records actual money movement; it does not transfer money, charge a customer or issue a refund. A delivered parcel is not proof of COD settlement.</p>
   {summary.total===null?<p className="text-sm text-subtle">This order has no saved amount. Payment entry is unavailable until an order total is recorded.</p>:method==='unknown'?<p className="text-sm text-subtle">Choose a payment method first.</p>:<form className="grid gap-2 sm:grid-cols-[1fr_10rem_auto]" onSubmit={e=>{e.preventDefault();void record();}}><label className="text-xs font-semibold">Record<select className={control+' mt-1'} value={attempt?.type??effectiveEvent} disabled={busy||!!attempt} onChange={e=>setEvent(e.target.value as PaymentEvent)}>{eventChoices.map(x=><option key={x} value={x}>{paymentLabels[x]}</option>)}</select></label><label className="text-xs font-semibold">Amount ({order.currency})<input className={control+' mt-1'} type="text" inputMode="decimal" placeholder="0.00" value={attempt?String(attempt.amount):amount} disabled={busy||!!attempt} onChange={e=>setAmount(e.target.value)}/></label><button type="submit" className={primary+' self-end'} disabled={busy||!canRecord}>{attempt?'Retry same record':'Save record'}</button></form>}
   {summary.events.length>0&&<details className="rounded-lg border border-line p-3"><summary className="cursor-pointer text-sm font-semibold">Recent payment history ({summary.events.length})</summary><ul className="mt-2 divide-y divide-line text-xs">{summary.events.map(x=><li key={x.id} className="flex flex-wrap justify-between gap-2 py-2"><span>{paymentLabels[x.event_type]}<br/><span className="text-subtle">{new Date(x.created_at).toLocaleString()}</span></span><strong>{format(x.amount)}</strong></li>)}</ul></details>}</>:<p className="text-sm text-subtle">Payment details are unavailable. Refresh to retry.</p>}
  </div>
  {children}
 </section>;
}
