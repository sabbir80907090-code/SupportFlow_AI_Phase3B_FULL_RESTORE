'use client';

import {useEffect,useId,useRef,useState} from 'react';
import {AlertTriangle,Bell,CheckCircle2,ChevronRight,MessageCircle,Package,RefreshCcw,ShoppingBag,Truck,X} from 'lucide-react';
import {getSupabase} from '@/lib/supabase';
import {LOW_STOCK_THRESHOLD,NOTIFICATION_POLL_MS,notificationCategoryCount,notificationItemCount,notificationCountLabel,notificationSnapshot,type BusinessNotificationSnapshot} from '@/lib/business-notifications';

export type BusinessNotificationsProps={businessId:string;role:string;onOpenOrders:(status?:'pending'|'all')=>void;onOpenInbox:()=>void;onOpenProducts:()=>void;onPendingChanged?:()=>void;onOpenCourierIssues?:()=>void};
type PollResult={scope:string;snapshot:BusinessNotificationSnapshot|null;checkedAt:number|null;error:boolean};
const iconButton='inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-line bg-panel px-3 text-sm font-semibold text-ink hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50';

/** One dashboard-wide, foreground-only notification snapshot. No device permission or message sends. */
export function BusinessNotifications({businessId,role,onOpenOrders,onOpenInbox,onOpenProducts,onPendingChanged,onOpenCourierIssues}:BusinessNotificationsProps){
 const scope=businessId+':'+role,allowed=!!businessId&&['owner','admin','agent'].includes(role);
 const [result,setResult]=useState<PollResult|null>(null),[busy,setBusy]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null),bell=useRef<HTMLButtonElement>(null),refresh=useRef<()=>void>(()=>{});
 const headingId=useId(),dialogId=useId();
 const pendingChanged=useRef(onPendingChanged);pendingChanged.current=onPendingChanged;
 useEffect(()=>{
  dialog.current?.close();setBusy(false);setResult(null);
  if(!allowed)return;
  let live=true,inFlight=false,lastStarted=0,recheck=false,previousPending:string|null=null;
  let controller:AbortController|null=null;
  async function check(force=false){
   if(!live||inFlight||document.visibilityState!=='visible'||(!force&&Date.now()-lastStarted<1000))return;
   lastStarted=Date.now();inFlight=true;setBusy(true);
   controller=new AbortController();
   const timeout=setTimeout(()=>controller?.abort(),8000);
   try{
    const db=getSupabase();if(!db)throw Error('Unavailable');
    const {data,error}=await db.rpc('business_notification_snapshot',{p_business_id:businessId}).abortSignal(controller.signal);
    const snapshot=notificationSnapshot(data);
    if(error||!snapshot)throw Error('Unavailable');
    if(live){
     const changed=previousPending!==null&&previousPending!==snapshot.pending_revision;previousPending=snapshot.pending_revision;
     setResult({scope,snapshot,checkedAt:Date.now(),error:false});
     if(changed){try{pendingChanged.current?.();}catch{/* A separate page refresh must not invalidate the alert snapshot. */}}
    }
   }catch{if(live&&document.visibilityState==='visible'&&!recheck)setResult(old=>({scope,snapshot:old?.scope===scope?old.snapshot:null,checkedAt:old?.scope===scope?old.checkedAt:null,error:true}));}
   finally{clearTimeout(timeout);controller=null;inFlight=false;if(live){setBusy(false);if(recheck){recheck=false;void check(true);}}}
  }
  refresh.current=()=>void check(true);
  const onVisible=()=>{if(document.visibilityState==='visible'){if(inFlight)recheck=true;else void check(true);}else controller?.abort();};
  const onFocus=()=>void check();
  const timer=setInterval(()=>void check(),NOTIFICATION_POLL_MS);
  document.addEventListener('visibilitychange',onVisible);window.addEventListener('focus',onFocus);
  void check(true);
  return()=>{live=false;controller?.abort();refresh.current=()=>{};clearInterval(timer);document.removeEventListener('visibilitychange',onVisible);window.removeEventListener('focus',onFocus);};
 },[allowed,businessId,scope]);
 const current=result?.scope===scope?result:null,snapshot=current?.snapshot??null;
 const visibleSnapshot=snapshot&&role==='agent'?{...snapshot,failed_deliveries:0}:snapshot;
 const categories=visibleSnapshot?notificationCategoryCount(visibleSnapshot):0;
 const items=visibleSnapshot?notificationItemCount(visibleSnapshot):0;
 const currentItems=current&&!current.error?items:0;
 if(!allowed)return null;
 function open(){dialog.current?.showModal();refresh.current();}
 function close(){dialog.current?.close();}
 function navigate(action:()=>void){close();action();}
 const cards=snapshot?[
  {key:'orders',title:'Orders awaiting approval',description:'Pending orders from every source.',count:snapshot.pending_orders,icon:ShoppingBag,action:()=>onOpenOrders('pending'),link:role==='agent'?'View orders':'Review orders'},
  {key:'inbox',title:'Customers need a reply',description:role==='agent'?'Your assigned and unassigned chats.':'Conversations waiting for a reply.',count:snapshot.unanswered_chats,icon:MessageCircle,action:onOpenInbox,link:'Open inbox'},
  {key:'message-delivery',title:'Message delivery checks',description:'Delivery is unconfirmed. Check before sending again.',count:snapshot.message_delivery_checks,icon:AlertTriangle,action:onOpenInbox,link:'Check inbox'},
  ...(role==='owner'||role==='admin'?[{key:'delivery',title:'Courier delivery issues',description:'Uncertain bookings, stalled delivery, failures or returns.',count:snapshot.failed_deliveries,icon:Truck,action:onOpenCourierIssues??(()=>onOpenOrders('all')),link:'Review orders'}]:[]),
  {key:'stock',title:'Low or out of stock',description:`Active products with known stock of 0–${LOW_STOCK_THRESHOLD} units. Unknown stock is excluded.`,count:snapshot.low_stock,icon:Package,action:onOpenProducts,link:'View products'},
 ].sort((a,b)=>Number(b.count>0)-Number(a.count>0)):[];
 return <>
  <button ref={bell} type="button" title="Notifications" aria-label={current?.error?'Notifications, refresh unavailable':currentItems?`Notifications, ${notificationCountLabel(currentItems)} ${currentItems===1?'item needs':'items need'} attention`:'Notifications'} aria-haspopup="dialog" aria-controls={dialogId} onClick={open} className={iconButton+' relative shrink-0'}>
   <Bell size={18} aria-hidden="true"/>{currentItems>0&&<span aria-hidden="true" className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-amber-600 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-panel">{notificationCountLabel(currentItems)}</span>}{current?.error&&<span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-rose-500" aria-hidden="true"/>}
  </button>
  <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">{current?.error?'Notifications could not refresh.':current?currentItems?`${notificationCountLabel(currentItems)} notification items need attention.`:'No open notifications.':''}</span>
  <dialog ref={dialog} id={dialogId} aria-labelledby={headingId} className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md overflow-y-auto rounded-2xl border border-line bg-panel p-0 text-ink shadow-2xl backdrop:bg-black/60" onClick={event=>{if(event.target===event.currentTarget)close();}} onClose={()=>bell.current?.focus()}>
   <section className="p-4 sm:p-5">
    <header className="flex items-start justify-between gap-2">
     <div className="min-w-0"><h2 id={headingId} className="text-xl font-extrabold">Notifications</h2><p className="mt-1 text-sm text-subtle">What needs your attention right now.</p></div>
     <button type="button" aria-label="Close notifications" className={iconButton} onClick={close}><X size={18} aria-hidden="true"/></button>
    </header>
    <div className="my-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-canvas p-3">
     <div className="min-w-0 text-sm">
      {!current&&<p role="status" className="text-subtle">Checking your workspace…</p>}
      {current?.error?<p role="status" className="font-semibold text-rose-500">Could not refresh notifications.</p>:snapshot&&<p role="status" className="flex items-center gap-2 font-semibold">{categories===0?<><CheckCircle2 size={17} className="shrink-0 text-emerald-500" aria-hidden="true"/>You’re all caught up</>:<>{notificationCountLabel(items)} {items===1?'item needs':'items need'} attention</>}</p>}
      <p className="mt-1 text-xs text-subtle">{current?.error?(snapshot?'Showing last known counts.':'Try refreshing again.'):current?.checkedAt?`Updated ${new Date(current.checkedAt).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}`:'Updates every 15 seconds while the app is visible.'}</p>
     </div>
     <button type="button" className={iconButton} disabled={busy} onClick={()=>refresh.current()}><RefreshCcw size={16} className={busy?'animate-spin':''} aria-hidden="true"/><span>Refresh</span></button>
    </div>
    {snapshot&&<ul className="space-y-2" aria-label="Notification categories">{cards.map(card=><li key={card.key}>
     <button type="button" onClick={()=>navigate(card.action)} className="flex min-h-20 w-full items-center gap-3 rounded-xl border border-line bg-panel p-3 text-left hover:border-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand">
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${card.count>0?'bg-amber-500/10 text-amber-500':'bg-canvas text-subtle'}`}><card.icon size={20} aria-hidden="true"/></span>
      <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-ink">{card.title}</span><span className="mt-0.5 block text-xs leading-5 text-subtle">{card.description}</span><span className="mt-1 block text-xs font-semibold text-brand">{card.link}</span></span>
      <span className={`shrink-0 rounded-lg px-2 py-1 text-sm font-bold tabular-nums ${card.count>0?'bg-amber-500/10 text-amber-500':'bg-canvas text-subtle'}`}>{notificationCountLabel(card.count)}</span><ChevronRight size={16} className="shrink-0 text-subtle" aria-hidden="true"/>
     </button>
    </li>)}</ul>}
    <p className="mt-4 border-t border-line pt-3 text-xs leading-5 text-subtle">These are in-app alerts, refreshed every 15 seconds while BartaCare is visible. Counts are by task type; one chat may need a reply and a delivery check. Phone notifications for new customer messages remain a separate opt-in in Settings.</p>
   </section>
  </dialog>
 </>;
}
