'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {getSupabase} from '@/lib/supabase';
import {Check,Copy,Globe,RefreshCw,ShoppingBag} from 'lucide-react';

type Connection={id:string;websiteUrl:string;status:string;enabled:boolean;updatedAt:string|null};
const payload=JSON.stringify({
 externalOrderId:'ORDER-123',
 customer:{name:'Example Customer',phone:null,email:null,address:null},
 items:[{name:'Example Product',quantity:2,unitPrice:250,sku:'EXAMPLE-1'}],
 currency:'BDT',totalAmount:500,paymentStatus:'unpaid'
},null,2);
const button='inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-3 py-2 text-sm font-semibold text-ink disabled:opacity-50';

export function WebsiteOrderIntegration({businessId,role}:{businessId:string;role:string}){
 const canManage=role==='owner'||role==='admin';
 const [connections,setConnections]=useState<Connection[]>([]),[selected,setSelected]=useState(''),[loadedBusiness,setLoadedBusiness]=useState('');
 const [origin,setOrigin]=useState(''),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[copied,setCopied]=useState('');
 const [revealed,setRevealed]=useState<{businessId:string;connectionId:string;secret:string}|null>(null);
 const generation=useRef(0),actionLock=useRef(false);
 const request=useCallback(async(method:string,body?:object)=>{
  const db=getSupabase();if(!db)throw Error('Sign in required');
  const {data}=await db.auth.getSession();if(!data.session)throw Error('Sign in required');
  const response=await fetch('/api/website/orders/setup',{method,headers:{authorization:'Bearer '+data.session.access_token,'x-business-id':businessId,...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store'});
  const result=await response.json();
  if(!response.ok)throw Error(typeof result.error==='string'?result.error:'Could not load order integration');
  return result;
 },[businessId]);
 const load=useCallback(async(run:number)=>{
  setLoading(true);setError('');
  try{
   const result=await request('GET');
   if(generation.current!==run)return;
   const sites=result.connections as Connection[];
   setConnections(sites);setLoadedBusiness(businessId);setSelected(old=>sites.some(c=>c.id===old)?old:sites[0]?.id??'');
  }catch(e){if(generation.current===run){setConnections([]);setSelected('');setError(e instanceof Error?e.message:'Could not load website connections');}}
  finally{if(generation.current===run)setLoading(false);}
 },[request,businessId]);
 useEffect(()=>{
  const run=++generation.current;actionLock.current=false;
  setConnections([]);setSelected('');setLoadedBusiness('');setRevealed(null);setBusy(false);setNotice('');setCopied('');
  setOrigin(window.location.origin);
  if(canManage)void load(run);else setLoading(false);
  return()=>{generation.current++};
 },[canManage,load]);
 const site=loadedBusiness===businessId?connections.find(c=>c.id===selected):undefined;
 const secret=revealed?.businessId===businessId&&revealed.connectionId===site?.id?revealed.secret:'';
 const url=origin&&site?`${origin}/api/website/orders/webhook/${site.id}`:'';
 async function change(action:'rotate'|'disable'){
  if(!site||!canManage||loading||busy||actionLock.current)return;
  if(action==='rotate'&&site.enabled&&!window.confirm('Rotate the order webhook secret? The previous secret stops working immediately. Update your website server with the new secret.'))return;
  if(action==='disable'&&!window.confirm('Stop receiving new website orders? Existing orders will remain in BartaCare.'))return;
  actionLock.current=true;
  const run=generation.current,connectionId=site.id;
  setBusy(true);setError('');setNotice('');setRevealed(null);setCopied('');
  try{
   const result=await request('POST',{connectionId,action});
   if(generation.current!==run)return;
   setConnections(old=>old.map(c=>c.id===connectionId?{...c,enabled:!!result.enabled,updatedAt:result.updatedAt}:c));
   if(action==='rotate'&&typeof result.secret==='string'){
    setRevealed({businessId,connectionId,secret:result.secret});
    setNotice('Secret generated. Save it securely before leaving this page.');
   }else setNotice('Website order intake disabled. Existing orders are unchanged.');
  }catch(e){if(generation.current===run)setError(e instanceof Error?e.message:'Could not update website order intake');}
  finally{if(generation.current===run){setBusy(false);actionLock.current=false;}}
 }
 async function copy(text:string,label:string){
  if(!text)return;
  try{await navigator.clipboard.writeText(text);setCopied(label);}
  catch{setCopied('');setNotice('Copy unavailable. Select the displayed text and copy it manually.');}
 }
 if(!canManage)return null;
 return <section aria-label="Website order integration" className="rounded-2xl border border-line bg-panel p-4 shadow-soft sm:p-5">
  <div className="flex flex-wrap items-start justify-between gap-3">
   <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand"><ShoppingBag size={22} aria-hidden="true"/></span>
   <div className="min-w-0 flex-1"><h3 className="text-lg font-bold text-ink">Website orders</h3><p className="mt-1 text-sm text-subtle">Receive checkout orders from your connected website. Review them in Orders.</p></div>
   <button type="button" onClick={()=>{setCopied('');setRevealed(null);void load(generation.current)}} disabled={loading||busy} className={button}><RefreshCw size={16} className={loading?'animate-spin':''} aria-hidden="true"/> Refresh</button>
  </div>
  {error&&<p role="alert" className="mt-4 rounded-xl border border-rose-500/30 p-3 text-sm text-rose-500">{error}</p>}
  {notice&&<p role="status" className="mt-4 text-sm text-subtle">{notice}</p>}
  {loading&&<p role="status" className="mt-4 text-sm text-subtle">Loading connected websites…</p>}
  {!loading&&!error&&!connections.length&&<div className="mt-4 rounded-xl border border-dashed border-line bg-canvas p-4 text-sm"><Globe size={20} aria-hidden="true" className="mb-2 text-brand"/><p className="font-semibold text-ink">Connect a website first</p><p className="mt-1 text-subtle">Use the website connection setup above, then refresh this list. No second URL is needed.</p></div>}
  {site&&!loading&&<div className="mt-4 space-y-4">
   <label className="block text-sm font-semibold text-ink">Connected website
    <select disabled={busy} value={selected} onChange={e=>{setSelected(e.target.value);setRevealed(null);setCopied('');setNotice('');setError('')}} className="mt-1 w-full rounded-xl border border-line bg-canvas p-3 text-sm">
     {connections.map(c=><option key={c.id} value={c.id}>{c.websiteUrl}</option>)}
    </select>
   </label>
   <div className="rounded-xl border border-line bg-canvas p-3 sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-semibold text-ink">Order intake</p><p className="mt-1 text-sm text-subtle">{site.enabled?'Webhook secret active. Waiting for checkout events from your server.':'Create a secret to activate the webhook.'}</p></div><span className={`rounded-full px-3 py-1 text-xs font-semibold ${site.enabled?'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400':'bg-slate-500/10 text-subtle'}`}>{site.enabled?'Enabled':'Not enabled'}</span></div>
    <div className="mt-3 flex flex-wrap gap-2">
     <button type="button" disabled={busy} onClick={()=>void change('rotate')} className="min-h-11 flex-1 rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 sm:flex-none">{busy?'Saving…':site.enabled?'Rotate secret':'Generate webhook secret'}</button>
     {site.enabled&&<button type="button" disabled={busy} className={button} onClick={()=>void change('disable')}>Disable intake</button>}
    </div>
   </div>
   <div>
    <p className="text-sm font-semibold text-ink">1. Webhook URL</p>
    <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-line bg-canvas p-2"><code className="min-w-0 flex-1 select-all break-all p-1 text-xs text-ink">{url}</code><button type="button" aria-label="Copy webhook URL" onClick={()=>void copy(url,'URL')} className={button}>{copied==='URL'?<Check size={16}/>:<Copy size={16}/>} {copied==='URL'?'Copied':'Copy'}</button></div>
   </div>
   <div>
    <p className="text-sm font-semibold text-ink">2. Authorization header</p>
    <p className="mt-1 text-xs leading-5 text-subtle">Send <code>Authorization: Bearer YOUR_SECRET</code> from your website server, never from the public checkout page or in the URL.</p>
    {secret?<div className="mt-2 space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/5 p-3"><p className="text-sm font-semibold text-ink">Copy your secret now</p><p className="text-xs text-subtle">It will not be shown again after you close, refresh or change websites.</p><code className="block select-all break-all rounded-lg border border-line bg-canvas p-2 text-xs">{secret}</code><div className="flex flex-wrap gap-2"><button type="button" onClick={()=>void copy(secret,'Secret')} className={button}>{copied==='Secret'?<Check size={16}/>:<Copy size={16}/>} {copied==='Secret'?'Copied':'Copy secret'}</button><button type="button" onClick={()=>{setRevealed(null);setCopied('');setNotice('Secret hidden. Rotate it if you did not save it.')}} className={button}>Hide secret</button></div></div>:<p className="mt-2 text-xs text-subtle">{site.enabled?'Your existing secret cannot be viewed again. Rotate it only if you need a replacement.':'Generate a secret above first.'}</p>}
   </div>
   <details className="group rounded-xl border border-line">
    <summary className="flex min-h-11 cursor-pointer items-center justify-between px-3 py-2 text-sm font-semibold text-ink">3. Website developer setup</summary>
    <div className="space-y-3 border-t border-line p-3 text-sm text-subtle">
     <p>After your website creates an order, send an HTTPS POST to the URL with the Authorization header and <code>Content-Type: application/json</code>. A server-side adapter must send the exact JSON format below; Shopify, WooCommerce and other native webhook payloads are not accepted unchanged.</p>
     <div className="flex justify-end"><button type="button" onClick={()=>void copy(payload,'JSON')} className={button}>{copied==='JSON'?<Check size={16}/>:<Copy size={16}/>} {copied==='JSON'?'Copied':'Copy sample JSON'}</button></div>
     <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-canvas p-3 text-xs text-ink">{payload}</pre>
     <p>Keep the external order ID stable when retrying. Include the website order total and item prices in the same currency. Phone, email, address and SKU are optional; leave unknown values blank or null. Supported payment status values: unpaid, pending, authorized, paid, partially_paid, failed, refunded, partially_refunded, unknown. Never send card details or payment credentials.</p>
     <p>201 = new pending order; 200 = same order already received; 409 = the same external ID has changed details. Retry temporary 503 errors with the same payload. Do not send real customer data in test requests.</p>
    </div>
   </details>
   <p className="rounded-xl bg-canvas p-3 text-xs leading-5 text-subtle">Orders arrive as pending even when your website reports payment as paid. Confirm and Reject only change BartaCare; they never update the website, refund a payment, or message a customer. Pausing product sync does not pause incoming orders.</p>
  </div>}
 </section>;
}
