'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {getSupabase} from '@/lib/supabase';
import {Check,Copy,Globe,RefreshCw} from 'lucide-react';

const platformLabels={woocommerce:'WooCommerce',shopify:'Shopify',magento:'Magento / Adobe Commerce',opencart:'OpenCart',custom:'Other / Custom website'} as const;
type Platform=keyof typeof platformLabels;
type Connection={id:string;websiteUrl:string;status:string;enabled:boolean;updatedAt:string|null;platform:Platform};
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
 const [revealed,setRevealed]=useState<{businessId:string;connectionId:string;platform:Platform;secret:string}|null>(null);
 const [choice,setChoice]=useState<Platform|null>(null),[shopifyKey,setShopifyKey]=useState('');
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
  setConnections([]);setSelected('');setLoadedBusiness('');setRevealed(null);setChoice(null);setShopifyKey('');setBusy(false);setNotice('');setCopied('');
  setOrigin(window.location.origin);
  if(canManage)void load(run);else setLoading(false);
  return()=>{generation.current++};
 },[canManage,load]);
 const site=loadedBusiness===businessId?connections.find(c=>c.id===selected):undefined;
 const platform=choice??site?.platform??'custom';
 const native=platform==='woocommerce'||platform==='shopify';
 const isBridge=platform==='magento'||platform==='opencart';
 const currentEnabled=!!site?.enabled&&site.platform===platform;
 const secret=revealed?.platform===platform&&revealed?.businessId===businessId&&revealed.connectionId===site?.id?revealed.secret:'';
 const url=origin&&site?`${origin}/api/website/orders/webhook/${site.id}${native?'/native':''}`:'';
 async function change(action:'rotate'|'disable'){
  if(!site||!canManage||loading||busy||actionLock.current)return;
  if(action==='rotate'&&site.enabled&&!window.confirm('Replace the current order connection? Its previous credentials stop working immediately. Update your website with the new settings.'))return;
  if(action==='rotate'&&platform==='shopify'&&!shopifyKey.trim()){setError('Enter your Shopify webhook signing key first.');return;}
  if(action==='disable'&&!window.confirm('Stop receiving new website orders? Existing orders will remain in BartaCare.'))return;
  actionLock.current=true;
  const run=generation.current,connectionId=site.id;
  setBusy(true);setError('');setNotice('');setRevealed(null);setCopied('');
  try{
   const result=await request('POST',{connectionId,action,platform,...(action==='rotate'&&platform==='shopify'?{signingSecret:shopifyKey.trim()}:{})});
   if(generation.current!==run)return;
   setConnections(old=>old.map(c=>c.id===connectionId?{...c,enabled:!!result.enabled,updatedAt:result.updatedAt,platform}:c));
   setChoice(null);setShopifyKey('');
   if(action==='rotate'&&typeof result.secret==='string'){
    setRevealed({businessId,connectionId,platform,secret:result.secret});
    setNotice('Secret generated. Save it securely before leaving this page.');
   }else if(action==='rotate')setNotice('Signing key saved. Complete the webhook setup in your Shopify store. No delivery has been verified yet.');
   else setNotice('Website order intake disabled. Existing orders are unchanged.');
  }catch(e){if(generation.current===run)setError(e instanceof Error?e.message:'Could not update website order intake');}
  finally{if(generation.current===run){setBusy(false);actionLock.current=false;}}
 }
 async function copy(text:string,label:string){
  if(!text)return;
  try{await navigator.clipboard.writeText(text);setCopied(label);}
  catch{setCopied('');setNotice('Copy unavailable. Select the displayed text and copy it manually.');}
 }
 if(!canManage)return null;
 return <section aria-label="Order webhook settings" className="border-t border-line p-3 sm:p-4">
  <div className="flex flex-wrap items-start justify-between gap-3">
   <div className="min-w-0 flex-1"><h3 className="text-sm font-bold text-ink">Order connection</h3><p className="mt-1 text-xs text-subtle">Choose your store platform to see the correct setup steps.</p></div>
   <button type="button" onClick={()=>{setCopied('');setRevealed(null);setChoice(null);setShopifyKey('');void load(generation.current)}} disabled={loading||busy} className={button}><RefreshCw size={16} className={loading?'animate-spin':''} aria-hidden="true"/> Refresh</button>
  </div>
  {error&&<p role="alert" className="mt-4 rounded-xl border border-rose-500/30 p-3 text-sm text-rose-500">{error}</p>}
  {notice&&<p role="status" className="mt-4 text-sm text-subtle">{notice}</p>}
  {loading&&<p role="status" className="mt-4 text-sm text-subtle">Loading connected websites…</p>}
  {!loading&&!error&&!connections.length&&<div className="mt-4 rounded-xl border border-dashed border-line bg-canvas p-4 text-sm"><Globe size={20} aria-hidden="true" className="mb-2 text-brand"/><p className="font-semibold text-ink">Connect a website first</p><p className="mt-1 text-subtle">Connect your website above. No second URL is needed.</p></div>}
  {site&&!loading&&<div className="mt-4 space-y-4">
   <label className="block text-sm font-semibold text-ink">Connected website
    <select disabled={busy} value={selected} onChange={e=>{setSelected(e.target.value);setRevealed(null);setChoice(null);setShopifyKey('');setCopied('');setNotice('');setError('')}} className="mt-1 w-full rounded-xl border border-line bg-canvas p-3 text-sm">
     {connections.map(c=><option key={c.id} value={c.id}>{c.websiteUrl}</option>)}
    </select>
   </label>
   <label className="block text-sm font-semibold text-ink">Website platform
    <select disabled={busy} value={platform} onChange={e=>{setChoice(e.target.value as Platform);setRevealed(null);setShopifyKey('');setNotice('');setError('');setCopied('')}} className="mt-1 w-full rounded-xl border border-line bg-canvas p-3 text-sm">
     {(Object.entries(platformLabels) as [Platform,string][]).map(([value,label])=><option key={value} value={value}>{label}</option>)}
    </select>
    <span className="mt-1 block text-xs font-normal text-subtle">{native?'Direct signed order webhook from your store.':isBridge?'A small store-side connector checks new orders on a schedule.':'Universal HTTPS webhook for any site with a server-side checkout integration.'}</span>
   </label>
   <div className="rounded-xl border border-line bg-canvas p-3 sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-semibold text-ink">Order intake</p><p className="mt-1 text-sm text-subtle">{currentEnabled?'Credentials saved. Complete the store setup to receive orders.':site.enabled?`Currently active: ${platformLabels[site.platform]}. Save to replace that connection.`:'Enable order intake to connect your store.'}</p></div><span className={`rounded-full px-3 py-1 text-xs font-semibold ${currentEnabled?'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400':'bg-slate-500/10 text-subtle'}`}>{currentEnabled?'Enabled':'Not enabled for this platform'}</span></div>
    {platform==='shopify'&&<label className="mt-3 block text-sm font-semibold text-ink">Shopify webhook signing key
      <input type="password" autoComplete="off" value={shopifyKey} onChange={e=>setShopifyKey(e.target.value)} maxLength={256} disabled={busy} placeholder="Paste the signing key from Shopify" className="mt-1 w-full rounded-xl border border-line bg-panel p-3 text-sm"/>
      <span className="mt-1 block text-xs font-normal text-subtle">Find this in Shopify Admin → Settings → Notifications → Webhooks. Use the signing key for classic HMAC webhooks, not an Admin API token. Stored encrypted and never shown again.</span>
    </label>}
    <div className="mt-3 flex flex-wrap gap-2">
     <button type="button" disabled={busy||platform==='shopify'&&!shopifyKey.trim()} onClick={()=>void change('rotate')} className="min-h-11 flex-1 rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 sm:flex-none">{busy?'Saving…':platform==='shopify'?'Save signing key':currentEnabled?'Rotate secret':'Generate webhook secret'}</button>
     {site.enabled&&<button type="button" disabled={busy} className={button} onClick={()=>void change('disable')}>Disable intake</button>}
    </div>
   </div>
   <div>
    <p className="text-sm font-semibold text-ink">1. Webhook URL</p>
    <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-line bg-canvas p-2"><code className="min-w-0 flex-1 select-all break-all p-1 text-xs text-ink">{url}</code><button type="button" aria-label="Copy webhook URL" onClick={()=>void copy(url,'URL')} className={button}>{copied==='URL'?<Check size={16}/>:<Copy size={16}/>} {copied==='URL'?'Copied':'Copy'}</button></div>
   </div>
   {platform!=='shopify'&&<div>
    <p className="text-sm font-semibold text-ink">2. {native?'Webhook signing secret':'Authorization header'}</p>
    <p className="mt-1 text-xs leading-5 text-subtle">{native?'Paste this secret into the WooCommerce webhook Secret field.':<>Send <code>Authorization: Bearer YOUR_SECRET</code> from your website server, never from the public checkout page or in the URL.</>}</p>
    {secret?<div className="mt-2 space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/5 p-3"><p className="text-sm font-semibold text-ink">Copy your secret now</p><p className="text-xs text-subtle">It will not be shown again after you close, refresh or change websites.</p><code className="block select-all break-all rounded-lg border border-line bg-canvas p-2 text-xs">{secret}</code><div className="flex flex-wrap gap-2"><button type="button" onClick={()=>void copy(secret,'Secret')} className={button}>{copied==='Secret'?<Check size={16}/>:<Copy size={16}/>} {copied==='Secret'?'Copied':'Copy secret'}</button><button type="button" onClick={()=>{setRevealed(null);setCopied('');setNotice('Secret hidden. Rotate it if you did not save it.')}} className={button}>Hide secret</button></div></div>:<p className="mt-2 text-xs text-subtle">{currentEnabled?'Your existing secret cannot be viewed again. Rotate it only if you need a replacement.':'Generate a secret above first.'}</p>}
   </div>}
   <div className="rounded-xl border border-line p-3 sm:p-4 text-sm text-subtle space-y-3">
    <h4 className="font-semibold text-ink">{platform==='shopify'?'2.':'3.'} {platformLabels[platform]} setup</h4>
    {platform==='woocommerce'&&<>
     <ol className="list-decimal space-y-1 pl-5"><li>Open WooCommerce → Settings → Advanced → Webhooks → Add webhook.</li><li>Set Status to Active and Topic to Order created.</li><li>Paste the delivery URL and generated secret above. Select REST API v3 if offered, then Save.</li></ol>
     <p>WooCommerce sends a connectivity ping first; it does not create an order. New order events arrive after checkout. Check WooCommerce delivery logs if an event fails.</p>
     <a href="https://woocommerce.com/document/webhooks/" target="_blank" rel="noopener noreferrer" className="font-semibold text-brand underline">Official WooCommerce setup guide ↗</a>
    </>}
    {platform==='shopify'&&<>
     <ol className="list-decimal space-y-1 pl-5"><li>In Shopify Admin, open Settings → Notifications → Webhooks.</li><li>Save the store's classic webhook signing key in BartaCare above.</li><li>Create a webhook for Order creation, choose JSON and a supported API version, paste the delivery URL, then Save.</li></ol>
     <p>Supports classic signed order-creation payloads. If your Shopify setup uses a different signature or payload format, use a developer adapter with the Custom option. Test deliveries can create sample orders in BartaCare; use a test store.</p>
     <a href="https://help.shopify.com/en/manual/fulfillment/setup/notifications/webhooks" target="_blank" rel="noopener noreferrer" className="font-semibold text-brand underline">Official Shopify setup guide ↗</a>
    </>}
    {isBridge&&<>
     <p>Download the connector and follow the setup guide on your store server. The connector reads new orders on a schedule and forwards them here. It does not modify the store or block checkout.</p>
     <div className="flex flex-wrap gap-2"><a href="/integrations/bartacare-store-bridge.mjs" download className={button}>Download connector</a><a href={platform==='magento'?'/integrations/magento-bridge.md':'/integrations/opencart-bridge.md'} download className={button}>Download setup guide</a></div>
     <p>Use the webhook URL and generated secret in the connector's private configuration. Server/developer access is required.</p>
    </>}
    {platform==='custom'&&<>
     <p>After your website creates an order, send an HTTPS POST from your server with the Authorization header and <code>Content-Type: application/json</code>. Use the exact normalized format below. An adapter is required for other native formats.</p>
     <div className="flex justify-end"><button type="button" onClick={()=>void copy(payload,'JSON')} className={button}>{copied==='JSON'?<Check size={16}/>:<Copy size={16}/>} {copied==='JSON'?'Copied':'Copy sample JSON'}</button></div>
     <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-canvas p-3 text-xs text-ink">{payload}</pre>
     <p>Keep the external order ID stable when retrying. Include the website total and product prices in the same currency. Leave unknown phone, email, address and SKU blank or null. Supported payment status: unpaid, pending, authorized, paid, partially_paid, failed, refunded, partially_refunded, unknown. Never send card details or payment credentials.</p>
     <p>201 = new pending order; 200 = same order already received; 409 = the same external ID has changed details. Retry temporary 503 errors with the same payload. Do not send real customer data in test requests.</p>
    </>}
   </div>
   <p className="rounded-xl bg-canvas p-3 text-xs leading-5 text-subtle">Orders arrive as pending even when your website reports payment as paid. Confirm and Reject only change BartaCare; they never update the website, refund a payment, or message a customer. Pausing product sync does not pause incoming orders.</p>
  </div>}
 </section>;
}
