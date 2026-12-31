'use client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {useTheme} from 'next-themes';
import type {User} from '@supabase/supabase-js';
import {getSupabase} from '@/lib/supabase';
import {KnowledgeBase} from '@/components/knowledge-base';
import {Channels} from '@/components/channels';
import {clearPhoneAlertsOnLogout} from '@/components/inbox-phone-alerts';
import {UnifiedInbox} from '@/components/unified-inbox';
import {canUseCopilot} from '@/lib/copilot-access';
import {AdminCopilot} from '@/components/admin-copilot';
import {SupportAiSettings} from '@/components/support-ai-settings';
import {AiUsageDashboard} from '@/components/ai-usage-dashboard';
import {GeminiKeyManager} from '@/components/gemini-key-manager';
import {OrderLabel} from '@/components/order-label';
import {WorkspaceSettings} from '@/components/workspace-settings';
import {BusinessProfile} from '@/components/business-profile';
import {ProductManagement} from '@/components/product-management';
import {PasswordRecovery} from '@/components/password-recovery';
import {WebsiteIntegration} from '@/components/website-integration';
import {OrderOperations} from '@/components/order-operations';
import {orderDisplayStatus,orderLabel,type FulfillmentStatus,type PaymentMethod} from '@/lib/order-operations';
import {BusinessNotifications} from '@/components/business-notifications';
import {OrderCourier} from '@/components/order-courier';
import {LayoutDashboard,Package,Users,Settings,LogOut,Sun,Moon,LoaderCircle,Plus,Check,X,RefreshCcw,ShieldCheck,MessageCircle,Bot,BarChart3,Menu,ArrowRight,Eye,EyeOff,Sparkles,Globe,Building2} from 'lucide-react';

type Business={id:string;name:string;created_at:string};
type Membership={business_id:string;role:'owner'|'admin'|'agent'};
type Customer={id:string;name:string;email:string|null;phone:string|null;source_channel:string|null};
type WebsiteOrderItem={name:string;quantity:number;unitPrice:number;sku?:string|null};
type Order={fulfillment_status?:FulfillmentStatus|null;local_payment_method?:PaymentMethod|null;local_payment_state?:string|null;website_connection_id?:string|null;external_order_id?:string|null;payment_status?:string|null;website_order_items?:WebsiteOrderItem[]|null;source_channel:string|null;delivery_name:string|null;delivery_phone:string|null;delivery_email:string|null;delivery_address:string|null;id:string;order_number:string;business_id:string;customer_id:string|null;product_details:string;total_amount:number|null;currency:string;status:'pending'|'confirmed'|'rejected'|'cancelled';created_at:string};
type Tab='Overview'|'Orders'|'Customers'|'Inbox'|'AI Copilot'|'API Key Management'|'Analytics'|'Settings'|'Knowledge'|'Channels'|'Products'|'Website Integration'|'Business Profile';
const sb=getSupabase();
const legacyOrderColumns='id,order_number,business_id,customer_id,product_details,total_amount,currency,status,created_at,source_channel,delivery_name,delivery_phone,delivery_email,delivery_address';
const websiteOrderColumns=legacyOrderColumns+',website_connection_id,external_order_id,payment_status,website_order_items';
const operationsOrderColumns=websiteOrderColumns+',fulfillment_status,local_payment_method,local_payment_state';
const isWebsiteCheckout=(order:Order)=>order.source_channel==='website'&&!!order.website_connection_id;
const paymentLabel=(status?:string|null)=>status?status.replace(/_/g,' ').replace(/^./,c=>c.toUpperCase()):'Unknown';
const input='w-full rounded-xl border border-line bg-canvas px-4 py-3 text-sm text-ink outline-none focus:border-brand';
const button='rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50';
const panel='rounded-2xl border border-line bg-panel p-4 sm:p-6 shadow-soft';
const errText=(e:unknown):string=>{
 if(e instanceof Error)return e.message;
 if(typeof e==='string')return e;
 if(e&&typeof e==='object'){
  const x=e as Record<string,unknown>;
  const parts=[x.message,x.details,x.hint].filter(v=>typeof v==='string'&&v.trim());
  if(parts.length)return parts.join(' — ');
  if(typeof x.code==='string')return 'Database error: '+x.code;
 }
 return 'An unexpected error occurred. Please try again.';
};
export default function Home(){
 const {theme,setTheme}=useTheme();
 const [ready,setReady]=useState(false),[user,setUser]=useState<User|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [workspaceState,setWorkspaceState]=useState<'loading'|'ready'|'error'>('loading');
 const [workspaceError,setWorkspaceError]=useState('');
 const [menuOpen,setMenuOpen]=useState(false);
 const [productAttention,setProductAttention]=useState(0);
 const [dataLoading,setDataLoading]=useState(true),[dataError,setDataError]=useState('');
 const dataRequest=useRef(0);
 const [hasInboxDraft,setHasInboxDraft]=useState(false);
 const confirmLeave=()=>!hasInboxDraft||window.confirm('You have an unsent reply. Leave Inbox and discard this draft?');
 const navigate=(next:Tab)=>{if(next!==tab&&!confirmLeave())return;if(next==='Products')setProductAttention(0);setTab(next);setMenuOpen(false);};
 useEffect(()=>{if(!hasInboxDraft)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn)},[hasInboxDraft]);
 const workspaceRequest=useRef(0);
 const invitationAttempt=useRef('');
 const [authMode,setAuthMode]=useState<'login'|'signup'>('login'),[email,setEmail]=useState(''),[password,setPassword]=useState('');
 const [businesses,setBusinesses]=useState<Business[]>([]),[members,setMembers]=useState<Membership[]>([]),[businessId,setBusinessId]=useState(''),[newBusiness,setNewBusiness]=useState('');
 const [customers,setCustomers]=useState<Customer[]>([]),[orders,setOrders]=useState<Order[]>([]),[tab,setTab]=useState<Tab>('Overview');
 useEffect(()=>{const query=new URLSearchParams(window.location.search);if(query.has('messenger'))setTab('Channels');else if(query.has('inbox'))setTab('Inbox');},[]);
 const [customerName,setCustomerName]=useState(''),[customerEmail,setCustomerEmail]=useState(''),[customerPhone,setCustomerPhone]=useState('');
 const [orderCustomer,setOrderCustomer]=useState(''),[product,setProduct]=useState(''),[amount,setAmount]=useState(''),[currency,setCurrency]=useState('BDT');
 const [managedOrderId,setManagedOrderId]=useState('');
 const [focusedOrders,setFocusedOrders]=useState<{businessId:string;kind:'pending'|'courier';rows:Order[]}|null>(null);
 const focusedRequest=useRef(0);
 const managementRef=useRef<HTMLDivElement>(null);
 const [filter,setFilter]=useState('all'),[orderSource,setOrderSource]=useState('all'),[search,setSearch]=useState(''),[showNewOrder,setShowNewOrder]=useState(false),[showNewCustomer,setShowNewCustomer]=useState(false);
 const membership=members.find(m=>m.business_id===businessId),activeBusiness=businesses.find(b=>b.id===businessId);
 const copilotAllowed=canUseCopilot(membership?.role);
 const canDecide=membership?.role==='owner'||membership?.role==='admin';
 const [orderDecision,setOrderDecision]=useState<{id:string;businessId:string;decision:'confirmed'|'rejected'}|null>(null);
 const decisionDialog=useRef<HTMLDialogElement>(null);
 const decisionLock=useRef(false);
 const selectedOrder=orderDecision&&orderDecision.businessId===businessId&&canDecide?orders.find(o=>o.id===orderDecision.id&&o.business_id===businessId&&o.status==='pending'):undefined;
 useEffect(()=>{
  const dialog=decisionDialog.current;
  if(!dialog)return;
  if(selectedOrder&&orderDecision){if(!dialog.open)dialog.showModal();}
  else if(dialog.open)dialog.close();
 },[selectedOrder,orderDecision]);
 useEffect(()=>{setOrderDecision(null);},[businessId,user?.id]);
 const isAgent=membership?.role==='agent';
 const isOwner=membership?.role==='owner';
 const [recoverPassword,setRecoverPassword]=useState(false);
 const [showPassword,setShowPassword]=useState(false),[customerSearch,setCustomerSearch]=useState('');
 const visibleCustomers=customers.filter(c=>`${c.name} ${c.email??''} ${c.phone??''}`.toLowerCase().includes(customerSearch.trim().toLowerCase()));
 useEffect(()=>{
  if(membership&&!isOwner&&tab==='Channels')setTab('Inbox');
  if(!copilotAllowed&&tab==='AI Copilot')setTab('Inbox');
  if(isAgent&&(tab==='API Key Management'||tab==='Analytics'||tab==='Website Integration'))setTab('Inbox');
 },[isAgent,isOwner,membership,tab,copilotAllowed]);
 const loadBusinesses=useCallback(async()=>{if(!sb)return;
  const request=++workspaceRequest.current;setWorkspaceState('loading');setWorkspaceError('');
  try{
  const [m,b]=await Promise.all([sb.from('business_members').select('business_id,role'),sb.from('businesses').select('id,name,created_at').order('created_at',{ascending:false})]);
  if(request!==workspaceRequest.current)return;
  if(m.error)throw m.error;if(b.error)throw b.error;
  const bs=(b.data??[]) as Business[];setMembers((m.data??[]) as Membership[]);setBusinesses(bs);
  const requested=new URLSearchParams(window.location.search).get('workspace');
  setBusinessId(prev=>bs.some(x=>x.id===prev)?prev:(bs.find(x=>x.id===requested)?.id??bs[0]?.id??''));setWorkspaceState('ready');
  }catch(e){if(request===workspaceRequest.current){setWorkspaceError(errText(e));setWorkspaceState('error');}throw e;}
 },[]);
 const loadData=useCallback(async(id:string)=>{if(!sb||!id)return;
  const request=++dataRequest.current;setDataLoading(true);setDataError('');
  try{
  const db=sb;
  const fetchOrders=async()=>{
   let result=await db.from('orders').select(operationsOrderColumns).eq('business_id',id).order('created_at',{ascending:false}).limit(200);
   if(result.error&&['42703','PGRST204'].includes(result.error.code)) result=await db.from('orders').select(websiteOrderColumns).eq('business_id',id).order('created_at',{ascending:false}).limit(200) as typeof result;
   // During rollout, older environments can still read orders. Do not mask permission errors.
   if(result.error&&['42703','PGRST204'].includes(result.error.code))
    return await db.from('orders').select(legacyOrderColumns).eq('business_id',id).order('created_at',{ascending:false}).limit(200);
   return result;
  };
  const [c,o]=await Promise.all([
   sb.from('customers').select('id,name,email,phone,source_channel').eq('business_id',id).order('created_at',{ascending:false}).limit(200),
   fetchOrders()]);
  if(request!==dataRequest.current)return;
  if(c.error)throw c.error;if(o.error)throw o.error;setCustomers((c.data??[]) as Customer[]);setOrders((o.data??[]) as Order[]);
  }catch(e){if(request===dataRequest.current)setDataError(errText(e));throw e;}
  finally{if(request===dataRequest.current)setDataLoading(false);}
 },[]);
 useEffect(()=>{if(!sb){setReady(true);return;}let active=true;
  sb.auth.getUser().then(({data,error})=>{if(active){setUser(error?null:data.user);setReady(true);}}).catch(()=>setReady(true));
  const {data:{subscription}}=sb.auth.onAuthStateChange((_event,session)=>{if(active)setUser(session?.user??null);if(_event==='SIGNED_OUT')void clearPhoneAlertsOnLogout().catch(()=>{});});
  return()=>{active=false;subscription.unsubscribe();};
 },[]);
 useEffect(()=>{
  if(!user||!sb||!ready)return;
  const invite=new URLSearchParams(window.location.search).get('teamInvite');
  if(!invite||invitationAttempt.current===invite)return;
  invitationAttempt.current=invite;
  void (async()=>{
   try{
    const {data:{session}}=await sb.auth.getSession();
    if(!session)throw Error('Sign in again to accept your invitation');
    const response=await fetch('/api/team/accept',{method:'POST',headers:{
     authorization:'Bearer '+session.access_token,'content-type':'application/json'
    },body:JSON.stringify({invitationId:invite})});
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'Could not accept invitation');
    const url=new URL(window.location.href);url.searchParams.delete('teamInvite');
    window.history.replaceState({},'',url.pathname+url.search+url.hash);
    await loadBusinesses();
    setBusinessId(result.businessId);
    setTab('Inbox');
    setMessage('Moderator invitation accepted.');
   }catch(e){setMessage(errText(e));}
  })();
 },[user?.id,ready,loadBusinesses]);
 useEffect(()=>{if(!user){workspaceRequest.current++;setWorkspaceState('loading');setWorkspaceError('');setBusinesses([]);setMembers([]);setBusinessId('');setCustomers([]);setOrders([]);return;}loadBusinesses().catch(e=>setMessage(errText(e)));},[user?.id,loadBusinesses]);
 useEffect(()=>{setCustomers([]);setOrders([]);setCustomerSearch('');setShowNewOrder(false);setShowNewCustomer(false);setManagedOrderId('');focusedRequest.current++;setFocusedOrders(null);setProductAttention(0);setFilter('all');setOrderSource('all');setOrderCustomer('');setCustomerName('');setCustomerEmail('');setCustomerPhone('');setProduct('');setAmount('');if(!businessId){dataRequest.current++;setDataLoading(false);return;}loadData(businessId).catch(()=>{});return()=>{dataRequest.current++;};},[businessId,loadData]);
 const perform=async(fn:()=>Promise<void>)=>{setBusy(true);setMessage('');try{await fn();}catch(e){setMessage(errText(e));}finally{setBusy(false);}};
 const signIn=async(e:React.FormEvent)=>{e.preventDefault();if(!sb)return;await perform(async()=>{
  const res=authMode==='login'?await sb.auth.signInWithPassword({email,password}):await sb.auth.signUp({email,password});
  if(res.error)throw res.error;if(authMode==='signup'&&!res.data.session)setMessage('Account created. Check your email for the confirmation link.');
 });};
 const createBusiness=async(e:React.FormEvent)=>{e.preventDefault();if(!sb)return;await perform(async()=>{
  const {data,error}=await sb.rpc('create_business',{p_name:newBusiness.trim()});if(error){await loadBusinesses();throw error;}
  setNewBusiness('');await loadBusinesses();if(typeof data==='string')setBusinessId(data);setMessage('Business created.');
 });};
 const addCustomer=async(e:React.FormEvent)=>{e.preventDefault();if(!sb)return;await perform(async()=>{
  const {error}=await sb.from('customers').insert({business_id:businessId,name:customerName.trim(),email:customerEmail.trim()||null,phone:customerPhone.trim()||null,source_channel:'manual'});
  if(error)throw error;setCustomerName('');setCustomerEmail('');setCustomerPhone('');setShowNewCustomer(false);await loadData(businessId);setMessage('Customer saved.');
 });};
 const addOrder=async(e:React.FormEvent)=>{e.preventDefault();if(!sb)return;await perform(async()=>{
  const total=amount.trim()===''?null:Number(amount);
  if(total!==null&&(!Number.isFinite(total)||total<0))throw Error('Amount must be a non-negative number.');
  const {error}=await sb.from('orders').insert({business_id:businessId,customer_id:orderCustomer||null,product_details:product.trim(),total_amount:total,currency:currency.toUpperCase(),status:'pending'});
  if(error)throw error;setOrderCustomer('');setProduct('');setAmount('');setShowNewOrder(false);await loadData(businessId);setMessage('Order saved.');
 });};
 const decide=(id:string,decision:'confirmed'|'rejected')=>{if(!canDecide||busy||decisionLock.current)return;setOrderDecision({id,businessId,decision});};
 const submitDecision=async()=>{if(!sb||!canDecide||busy||decisionLock.current||!selectedOrder||!orderDecision)return;
  const {id,decision}=orderDecision;
  decisionLock.current=true;
  setOrderDecision(null);
  try{await perform(async()=>{const {error}=await sb.rpc('decide_order',{p_order_id:id,p_decision:decision});if(error)throw error;await loadData(businessId);setMessage(`Order ${decision}.`);});}
  finally{decisionLock.current=false;}
 };
 const visibleOrderPool=tab==='Orders'&&focusedOrders?.businessId===businessId?focusedOrders.rows:orders;
 const filtered=useMemo(()=>visibleOrderPool.filter(o=>(filter==='all'||orderDisplayStatus(o.status,o.fulfillment_status)===filter)&&(orderSource==='all'||(orderSource==='website_checkout'?isWebsiteCheckout(o):!isWebsiteCheckout(o)&&o.source_channel===orderSource))&&`${o.order_number} ${o.external_order_id??''} ${o.delivery_name??''} ${o.delivery_phone??''} ${o.delivery_email??''} ${o.product_details} ${customers.find(c=>c.id===o.customer_id)?.name??''}`.toLowerCase().includes(search.toLowerCase())),[visibleOrderPool,filter,orderSource,search,customers]);
 const stats={total:orders.length,pending:orders.filter(o=>o.status==='pending').length,confirmed:orders.filter(o=>orderDisplayStatus(o.status,o.fulfillment_status)==='confirmed').length,rejected:orders.filter(o=>o.status==='rejected').length};
 const openOrders=(status='all',source='all')=>{focusedRequest.current++;setFocusedOrders(null);setManagedOrderId('');setFilter(status);setOrderSource(source);setSearch('');navigate('Orders');};
 const loadAttentionOrders=async(kind:'pending'|'courier',navigateFirst=true)=>{
  if(!sb)return;
  if(navigateFirst)openOrders(kind==='pending'?'pending':'all');
  const request=++focusedRequest.current,id=businessId;
  try{
   let query=sb.from('orders').select(operationsOrderColumns).eq('business_id',id).order('created_at',{ascending:false}).limit(200);
   if(kind==='pending')query=query.eq('status','pending');
   else{
    const ids=await sb.rpc('business_courier_attention_ids',{p_business_id:id});
    if(ids.error||!Array.isArray(ids.data))throw Error(ids.error?.message||'Courier attention list unavailable');
    if(request!==focusedRequest.current)return;
    if(!ids.data.length){setFocusedOrders({businessId:id,kind,rows:[]});return;}
    query=query.in('id',ids.data.slice(0,100));
   }
   const result=await query;if(result.error)throw Error(result.error.message);
   if(request===focusedRequest.current)setFocusedOrders({businessId:id,kind,rows:(result.data??[]) as unknown as Order[]});
  }catch{if(request===focusedRequest.current)setMessage('Could not load the full attention queue. Showing recent orders; retry from Notifications.');}
 };
 const refreshManagedOrder=async()=>{await loadData(businessId).catch(()=>{});if(focusedOrders?.businessId===businessId)await loadAttentionOrders(focusedOrders.kind,false);};
 const managedOrder=canDecide&&tab==='Orders'?([...(focusedOrders?.businessId===businessId?focusedOrders.rows:[]),...orders]).find(o=>o.id===managedOrderId&&o.business_id===businessId):undefined;
 useEffect(()=>{if(managedOrderId&&tab==='Orders')managementRef.current?.scrollIntoView({block:'nearest',behavior:'smooth'});},[managedOrderId,tab]);
 const statusStyle=(s:string)=>s==='confirmed'||s==='delivered'?'bg-emerald-500/15 text-emerald-600':s==='rejected'||s==='returned'||s==='cancelled'?'bg-rose-500/15 text-rose-600':s==='pending'?'bg-amber-500/15 text-amber-600':'bg-slate-500/15 text-subtle';
 const toggle=<button className="rounded-xl border border-line p-3" aria-label="Toggle light/dark mode" onClick={()=>setTheme(theme==='dark'?'light':'dark')}>{theme==='dark'?<Sun size={18}/>:<Moon size={18}/>}</button>;
 if(!ready)return <main className="grid min-h-screen place-items-center"><LoaderCircle className="animate-spin"/></main>;
 if(!sb)return <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-4 p-8"><h1 className="text-3xl font-bold">BartaCare — Setup needed</h1><p className="text-subtle">Configure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in the hosting environment.</p></main>;
 if(!user&&recoverPassword)return <PasswordRecovery onBack={()=>setRecoverPassword(false)}/>;
 if(!user)return <main className="flex min-h-screen items-center justify-center bg-canvas px-4"><div className={`${panel} w-full max-w-md`}><div className="mb-6 flex items-center justify-between"><div><h1 className="text-2xl font-extrabold text-brand">BartaCare</h1><p className="text-xs text-subtle">Secure workspace access</p></div>{toggle}</div><div className="mb-5 flex rounded-xl bg-canvas p-1 text-sm"><button className={`flex-1 rounded-lg p-2 ${authMode==='login'?'bg-brand text-white':''}`} onClick={()=>setAuthMode('login')}>Login</button><button className={`flex-1 rounded-lg p-2 ${authMode==='signup'?'bg-brand text-white':''}`} onClick={()=>setAuthMode('signup')}>Register</button></div><form className="space-y-4" onSubmit={signIn}><label className="block text-sm font-semibold">Email<input type="email" autoComplete="email" required className={`${input} mt-2`} value={email} onChange={e=>setEmail(e.target.value)}/></label><div><label htmlFor="auth-password" className="block text-sm font-semibold">Password</label><div className="relative mt-2"><input id="auth-password" type={showPassword?"text":"password"} autoComplete={authMode==='login'?'current-password':'new-password'} required minLength={6} className={`${input} pr-14`} value={password} onChange={e=>setPassword(e.target.value)}/><button type="button" aria-label={showPassword?'Hide password':'Show password'} aria-controls="auth-password" aria-pressed={showPassword} className="absolute inset-y-0 right-1 flex w-11 items-center justify-center rounded-lg text-subtle hover:text-brand focus-visible:text-brand" onClick={()=>setShowPassword(v=>!v)}>{showPassword?<EyeOff size={20} aria-hidden="true"/>:<Eye size={20} aria-hidden="true"/>}</button></div></div>{authMode==='signup'&&<p className="text-xs text-subtle">Use at least 6 characters. We may ask you to confirm your email before signing in.</p>}<button className={`${button} w-full`} disabled={busy}>{busy?'Please wait…':authMode==='login'?'Sign in':'Create account'}</button></form>{authMode==='login'&&<button type="button" className="mt-3 min-h-11 text-sm text-brand underline" onClick={()=>setRecoverPassword(true)}>Forgot password?</button>}{message&&<p role="status" className={"mt-4 text-sm "+(message.startsWith('Account created.')?'text-emerald-600':'text-rose-500')}>{message}</p>}</div></main>;
 if(!businessId&&workspaceState!=='ready')return <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-4 p-6"><h1 className="text-2xl font-bold">{workspaceState==='loading'?'Loading your workspace…':'Could not load your workspace'}</h1>{workspaceState==='loading'?<LoaderCircle aria-label="Loading workspace" className="animate-spin"/>:<><p role="alert" className="text-sm text-rose-500">{workspaceError.includes('JWT issued at future')?'Your session could not be verified yet. Wait a moment, then retry.':workspaceError}</p><p className="text-sm text-subtle">Your workspace has not been deleted. Retry loading it before creating anything new.</p><button className={button} disabled={busy} onClick={()=>perform(loadBusinesses)}>Retry loading workspace</button></>}<button className="text-sm text-subtle underline" onClick={()=>{if(confirmLeave())void sb.auth.signOut();}}>Sign out</button></main>;
 if(!businessId&&new URLSearchParams(window.location.search).has('teamInvite'))return <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-4 p-6"><h1 className="text-2xl font-bold">Joining your team…</h1><p className="text-sm text-subtle">Verifying your email invitation. You do not need to create another business.</p>{message&&<p role="alert" className="text-sm text-rose-500">{message}</p>}<button className={button} onClick={()=>{invitationAttempt.current='';setUser({...user});}}>Retry invitation</button><button className="text-sm underline" onClick={()=>{if(confirmLeave())void sb.auth.signOut();}}>Sign out</button></main>;
 if(!businessId)return <main className="mx-auto max-w-lg p-8"><h1 className="text-2xl font-bold">Create your workspace</h1><form onSubmit={createBusiness} className="mt-6 space-y-3"><input className={input} required minLength={2} maxLength={120} placeholder="Business name" value={newBusiness} onChange={e=>setNewBusiness(e.target.value)}/><button disabled={busy} className={button}>Create business</button></form>{message&&<p role="alert" className="mt-4 text-sm text-rose-500">{message}</p>}<div className="mt-5 flex gap-5"><button className="text-sm text-subtle underline" disabled={busy} onClick={()=>perform(async()=>{await loadBusinesses();setMessage('Workspace list refreshed.');})}>Retry loading workspace</button><button className="text-sm text-subtle underline" onClick={()=>{if(confirmLeave())void sb.auth.signOut();}}>Sign out</button></div></main>;
 const navigation:[Tab,React.ReactNode][]=[['Overview',<LayoutDashboard size={17} key="o"/>],['Business Profile',<Building2 size={17} key="profile"/>],['Orders',<Package size={17} key="p"/>],['Customers',<Users size={17} key="u"/>],['Inbox',<MessageCircle size={17} key="i"/>],...(copilotAllowed?[['AI Copilot',<Sparkles size={17} key="copilot"/>] as [Tab,React.ReactNode]]:[]),...(canDecide?[['API Key Management',<Bot size={17} key="a"/>]] as [Tab,React.ReactNode][]:[]),['Knowledge',<Bot size={17} key="k"/>],['Products',<Package size={17} key="wf"/>],...(canDecide?[['Website Integration',<Globe size={17} key="website"/>] as [Tab,React.ReactNode]]:[]),...(isOwner?[['Channels',<MessageCircle size={17} key="ch"/>] as [Tab,React.ReactNode]]:[]),...(canDecide?[['Analytics',<BarChart3 size={17} key="an"/>] as [Tab,React.ReactNode]]:[]),['Settings',<Settings size={17} key="s"/>]];
 return <div className={tab==='Inbox'?'inbox-workspace flex h-dvh flex-col overflow-hidden bg-canvas md:flex-row':tab==='AI Copilot'?'copilot-shell flex h-dvh min-h-0 flex-col overflow-hidden bg-canvas md:flex-row':'min-h-screen bg-canvas md:flex'}><aside className="app-sidebar w-full border-b border-line bg-panel p-2 md:p-5 md:sticky md:top-0 md:h-screen md:w-64 md:shrink-0 md:overflow-y-auto md:border-b-0 md:border-r"><div className="hidden md:mb-8 md:block"><h1 className="text-xl font-extrabold tracking-tight text-brand">◈ BartaCare</h1><p className="mt-1 text-[11px] uppercase tracking-widest text-subtle">Your business, at a glance</p></div><div className="mb-2 flex items-center justify-between px-2 md:hidden"><span className="font-extrabold text-brand">◈ BartaCare</span><button type="button" className="flex min-h-11 items-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold" aria-expanded={menuOpen} aria-controls="workspace-navigation" onClick={()=>setMenuOpen(!menuOpen)}>{menuOpen?<X size={18}/>:<Menu size={18}/>} {menuOpen?'Close':'Menu'}</button></div><nav id="workspace-navigation" aria-label="Workspace navigation" className={`workspace-nav ${menuOpen?'is-open':''}`}>{navigation.map(([name,icon])=><button key={name} aria-label={name==='API Key Management'?'AI setup':name} title={name==='API Key Management'?'AI setup':name} className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3 py-2 md:px-4 md:py-3 text-left text-sm font-semibold ${tab===name?'bg-brand text-white':'text-subtle hover:bg-canvas'}`} aria-current={tab===name?'page':undefined} onClick={()=>navigate(name)}>{icon}<span className="workspace-nav-label">{name==='API Key Management'?'AI setup':name}</span></button>)}</nav><div className="hidden md:block mt-8 rounded-xl border border-line bg-canvas p-3 text-xs text-subtle"><ShieldCheck size={17} className="mb-2 text-brand"/>Your workspace is private to your team.</div></aside><main className={tab==='Inbox'?'inbox-workspace-main flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:h-dvh':tab==='AI Copilot'?'copilot-main flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:h-dvh':'min-w-0 flex-1'}><header className="workspace-header flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line bg-panel px-3 py-2 md:py-4 md:px-9"><div><p className="text-xs text-subtle">Workspace / {tab==='API Key Management'?'AI setup':tab}</p><h2 className="text-xl font-extrabold">{tab==='API Key Management'?'AI setup':tab}</h2></div><div className="flex min-w-0 flex-wrap items-center gap-2"><select aria-label="Business" className="max-w-[120px] sm:max-w-[190px] rounded-xl border border-line bg-canvas px-3 py-2 text-sm" value={businessId} onChange={e=>{if(!confirmLeave())return;setBusinessId(e.target.value);const url=new URL(window.location.href);url.searchParams.set('workspace',e.target.value);window.history.replaceState({},'',url.pathname+url.search+url.hash);}}>{businesses.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select><BusinessNotifications key={businessId+':'+user.id} businessId={businessId} role={membership?.role??'agent'} onOpenOrders={(status='all')=>{if(status==='pending')void loadAttentionOrders('pending');else{openOrders(status);void loadData(businessId).catch(()=>{});}}} onOpenCourierIssues={()=>void loadAttentionOrders('courier')} onOpenInbox={()=>navigate('Inbox')} onOpenProducts={()=>{navigate('Products');setProductAttention(Date.now());}} onPendingChanged={()=>{if(tab==='Orders'||tab==='Overview'){void loadData(businessId).catch(()=>{});if(focusedOrders?.kind==='pending')void loadAttentionOrders('pending',false);}}}/>{toggle}<button className="rounded-xl border border-line p-3" title="Refresh data" aria-label="Refresh data" onClick={()=>perform(async()=>{await loadBusinesses();await loadData(businessId);setMessage('Data refreshed.');})} disabled={busy}><RefreshCcw size={17} className={busy?'animate-spin':''}/></button><button className="rounded-xl border border-line p-3" title="Sign out" aria-label="Sign out" onClick={()=>{if(confirmLeave())void sb.auth.signOut();}}><LogOut size={17}/></button></div></header><div className={tab==='Inbox'?'inbox-workspace-content flex w-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden p-2 md:px-4 md:py-3':tab==='AI Copilot'?'copilot-content mx-auto flex w-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden p-3 md:p-5 lg:p-6':'mx-auto w-full max-w-7xl p-4 sm:p-6 lg:p-9'}>{tab!=='Inbox'&&tab!=='AI Copilot'&&tab!=='Settings'&&tab!=='Products'&&tab!=='Website Integration'&&tab!=='Business Profile'&&<div className="mb-7"><p className="text-sm font-semibold text-brand">{activeBusiness?.name}</p><h3 className="mt-1 text-3xl font-extrabold">{tab==='Overview'?'Your business at a glance':tab==='API Key Management'?'AI setup':tab}</h3><p className="mt-2 text-sm text-subtle">{tab==='Overview'?'Review orders and jump into your next task.':`Workspace access: ${membership?.role??'member'}`}</p></div>}
 {message&&<div role="status" className="mb-6 flex items-center justify-between gap-3 rounded-xl border border-line bg-panel p-4 text-sm"><span>{message}</span><button onClick={()=>setMessage('')} aria-label="Dismiss"><X size={17}/></button></div>}
 {dataError&&<div role="alert" className="mb-5 rounded-2xl border border-rose-500/30 bg-panel p-4"><p className="font-semibold">Could not refresh workspace data</p><p className="mt-1 text-sm text-subtle">{dataError}</p><button className={`${button} mt-3`} disabled={busy||dataLoading} onClick={()=>perform(()=>loadData(businessId))}>Try again</button></div>}
 {tab==='Overview'&&<>
 {canDecide&&<section className={panel+' mb-6'} aria-label="Workspace setup guide"><h4 className="text-lg font-bold">Set up your support workspace</h4><p className="mt-1 text-sm text-subtle">Follow these steps, then send a test message from your connected channel before relying on automatic replies.</p><div className="mt-4 grid gap-3 sm:grid-cols-2">{[{title:'1. Connect a customer channel',target:'Channels' as Tab,ownerOnly:true},{title:'2. Add products and answers',target:'Knowledge' as Tab,ownerOnly:false},{title:'3. Configure your AI assistant',target:'API Key Management' as Tab,ownerOnly:false},{title:'4. Check a test conversation',target:'Inbox' as Tab,ownerOnly:false}].filter(step=>!step.ownerOnly||isOwner).map(step=><button key={step.title} className="min-h-11 rounded-xl border border-line p-3 text-left text-sm font-semibold hover:border-brand" onClick={()=>navigate(step.target)}>{step.title}</button>)}</div></section>}

 <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4" aria-busy={dataLoading}>
 {([{label:'Orders',value:stats.total,description:'View recent orders',status:'all',icon:Package}, {label:'Needs approval',value:stats.pending,description:canDecide?'Review pending orders':'View pending orders',status:'pending',icon:LoaderCircle}, {label:'Confirmed',value:stats.confirmed,description:'View confirmed orders',status:'confirmed',icon:Check}, {label:'Customers',value:customers.length,description:'Open customer list',status:'customers',icon:Users}]).map(card=><button key={card.label} disabled={dataLoading||!!dataError} onClick={()=>card.status==='customers'?navigate('Customers'):openOrders(card.status)} className={`${panel} group min-w-0 text-left transition hover:border-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand`}><div className="flex items-center justify-between gap-2"><span className="text-sm font-semibold text-subtle">{card.label}</span><card.icon size={19} className="shrink-0 text-brand"/></div><p className="my-3 text-3xl font-extrabold sm:text-4xl">{dataLoading?'…':dataError?'—':card.value}</p><span className="flex items-center gap-1 text-xs text-subtle">{card.description}<ArrowRight size={13} className="shrink-0"/></span></button>)}
 </div><p className="mb-6 text-xs text-subtle">Summary of the latest 200 orders and 200 customers in this workspace.</p>
 <section aria-label="Quick actions" className={`${panel} mb-6`}><div className="flex flex-wrap items-center justify-between gap-3"><div><h4 className="text-lg font-bold">What would you like to do?</h4><p className="mt-1 text-sm text-subtle">Keep your daily work moving.</p></div><span className="rounded-full bg-brand/10 px-3 py-1 text-xs font-semibold text-brand">{activeBusiness?.name}</span></div><div className="mt-4 grid gap-3 sm:grid-cols-3">{[{title:'Open inbox',detail:'Read and reply to conversations',target:'Inbox' as Tab,icon:MessageCircle},{title:'Manage products',detail:'Update your catalogue and stock',target:'Products' as Tab,icon:Package},{title:'Connect channels',detail:'Manage your customer channels',target:'Channels' as Tab,icon:Settings}].filter(action=>action.target!=='Channels'||isOwner).map(action=><button key={action.title} onClick={()=>navigate(action.target)} className="flex min-h-20 items-center gap-3 rounded-xl border border-line p-4 text-left hover:border-brand"><action.icon size={21} className="shrink-0 text-brand"/><span className="min-w-0"><span className="block text-sm font-bold">{action.title}</span><span className="mt-1 block text-xs text-subtle">{action.detail}</span></span><ArrowRight size={16} className="ml-auto shrink-0 text-subtle"/></button>)}</div></section>
 </>}
 {(tab==='Orders'||tab==='Overview')&&<div className={panel}><div className="mb-5 flex flex-wrap items-center justify-between gap-3"><h4 className="text-lg font-bold">{tab==='Orders'?'Orders':'Recent orders'}</h4><button className={button} onClick={()=>{navigate('Orders');setShowNewOrder(!showNewOrder);}}><Plus size={15} className="mr-1 inline"/> New order</button></div>{showNewOrder&&<form className="mb-6 grid gap-3 rounded-xl bg-canvas p-4 md:grid-cols-2" onSubmit={addOrder}><select className={input} value={orderCustomer} onChange={e=>setOrderCustomer(e.target.value)}><option value="">No linked customer</option>{customers.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select><input className={input} required placeholder="Product details" value={product} onChange={e=>setProduct(e.target.value)}/><input className={input} type="number" min="0" step="0.01" placeholder="Total amount (optional)" value={amount} onChange={e=>setAmount(e.target.value)}/><input className={input} required maxLength={3} minLength={3} placeholder="Currency" value={currency} onChange={e=>setCurrency(e.target.value.toUpperCase())}/><button className={button} disabled={busy}>Save pending order</button></form>}
 {managedOrder&&<div ref={managementRef}><OrderOperations key={businessId+':'+managedOrder.id} businessId={businessId} role={membership?.role??'agent'} order={managedOrder} onChanged={refreshManagedOrder} onClose={()=>setManagedOrderId('')}><OrderCourier key={managedOrder.id} businessId={businessId} role={membership?.role??'agent'} order={{...managedOrder,fulfillment_status:managedOrder.fulfillment_status??undefined}} onChanged={()=>void refreshManagedOrder()}/></OrderOperations></div>}
 {tab==='Orders'&&focusedOrders&&<div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-brand/10 p-3 text-sm"><strong>{focusedOrders.kind==='courier'?'Courier attention':'Pending approval'} · {focusedOrders.rows.length} orders</strong><button type="button" onClick={()=>openOrders('all')} className="min-h-11 rounded-lg border border-line px-3 font-semibold">Show all recent orders</button></div>}
 <div className="mb-5 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(9rem,13rem)_minmax(9rem,13rem)]"><input className={input} value={search} onChange={e=>setSearch(e.target.value)} aria-label="Search orders" placeholder="Search order ID, customer or product"/><select className={input} aria-label="Filter orders by status" value={filter} onChange={e=>{focusedRequest.current++;setFocusedOrders(null);setFilter(e.target.value);}}>{['all','pending','confirmed','packing','shipped','delivered','returned','rejected','cancelled'].map(x=><option key={x} value={x}>{x==='all'?'All statuses':orderLabel(x)}</option>)}</select><select aria-label="Filter orders by source" className={input} value={orderSource} onChange={e=>setOrderSource(e.target.value)}><option value="all">All sources</option><option value="website_checkout">Website checkout</option><option value="website">Website chat</option><option value="telegram">Telegram</option><option value="messenger">Messenger</option><option value="whatsapp">WhatsApp</option></select></div><div className="order-list"><table className="responsive-orders w-full text-left text-sm"><thead><tr className="border-b border-line text-xs uppercase text-subtle">{['Order','Customer','Product','Amount','Status','Action'].map(x=><th key={x} className="px-3 py-4">{x}</th>)}</tr></thead><tbody>{(!dataLoading&&!dataError?filtered:[]).map(o=><tr key={o.id} className="border-b border-line"><td data-label="Order" className="px-3 py-4 font-bold text-brand">#{o.order_number}</td><td data-label="Customer" className="px-3 py-4"><div className="font-semibold">{o.delivery_name??customers.find(c=>c.id===o.customer_id)?.name??'—'}</div>{o.delivery_phone&&<a className="mt-1 block text-brand underline" href={'tel:'+o.delivery_phone}>{o.delivery_phone}</a>}{o.delivery_email&&<a className="mt-1 block break-all text-brand underline" href={'mailto:'+o.delivery_email}>{o.delivery_email}</a>}{o.delivery_address&&<details className="mt-2 max-w-xs"><summary className="cursor-pointer text-xs text-subtle">Delivery address</summary><p className="mt-1 whitespace-pre-wrap text-xs">{o.delivery_address}</p></details>}{isWebsiteCheckout(o)?<div className="mt-2 space-y-1 text-xs text-subtle"><span className="inline-flex rounded-full bg-brand/10 px-2 py-1 font-semibold text-brand">Source: Website checkout</span>{o.external_order_id&&<p className="break-all">Website order ID: {o.external_order_id}</p>}</div>:o.source_channel&&<p className="mt-1 text-xs capitalize text-subtle">{o.source_channel}</p>}</td><td data-label="Product" className="px-3 py-4"><div className="space-y-2">{Array.isArray(o.website_order_items)&&o.website_order_items.length>0?o.website_order_items.map((line,index)=><div key={index} className="min-w-0 break-words"><p className="font-semibold leading-5">{line.name} × {line.quantity}</p><p className="text-xs text-subtle">{o.currency} {Number(line.unitPrice).toFixed(2)} each{line.sku?' · SKU '+line.sku:''}</p></div>):(o.product_details||'—').split(/\s*\|\s*/).filter(Boolean).map((detail,index)=><p key={index} className={index===0?'font-semibold leading-6':'text-xs leading-5 text-subtle'}>{detail}</p>)}</div></td><td data-label="Amount" className="px-3 py-4 font-semibold tabular-nums">{o.total_amount===null?'—':`${o.currency} ${o.total_amount}`}{isWebsiteCheckout(o)&&<p className="mt-1 text-xs font-normal text-subtle">Payment status: {paymentLabel(o.payment_status)} (website-reported)</p>}{canDecide&&o.local_payment_state&&<p className="mt-1 text-xs font-normal text-subtle">Local payment: {orderLabel(o.local_payment_state)}</p>}</td><td data-label="Status" className="px-3 py-4"><span className={`inline-flex rounded-full px-3 py-1 text-xs font-bold capitalize ${statusStyle(orderDisplayStatus(o.status,o.fulfillment_status))}`}>{orderLabel(orderDisplayStatus(o.status,o.fulfillment_status))}</span></td><td data-label="Action" className="px-3 py-4">{o.status==='pending'&&canDecide?<div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={()=>decide(o.id,'confirmed')} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 disabled:opacity-50" aria-label={`Approve order ${o.order_number}`}><Check size={16} aria-hidden="true"/>Approve</button><button type="button" disabled={busy} onClick={()=>decide(o.id,'rejected')} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line px-3 py-2 text-xs font-semibold text-ink hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-500 disabled:opacity-50" aria-label={`Reject order ${o.order_number}`}><X size={16} aria-hidden="true"/>Reject</button></div>:null}{canDecide&&<button type="button" className="mt-2 mr-2 inline-flex min-h-11 items-center rounded-xl border border-line px-3 py-2 text-xs font-semibold hover:border-brand" aria-label={`Manage order ${o.order_number}`} onClick={()=>{navigate('Orders');setManagedOrderId(o.id);}}>Manage</button>}<OrderLabel key={`${businessId}:${o.id}`} order={o} businessName={activeBusiness?.name??''}/></td></tr>)}{(dataLoading||dataError||filtered.length===0)&&<tr><td className="p-8 text-center text-subtle" colSpan={6}>{dataLoading?'Loading orders…':dataError?'Orders could not be loaded. Please retry above.':orders.length===0&&!focusedOrders?'No orders yet. Add your first order to get started.':'No orders match your search or status filter.'}</td></tr>}</tbody></table></div><p className="mt-4 border-t border-line pt-4 text-xs leading-5 text-subtle">Showing {filtered.length} of {visibleOrderPool.length} {focusedOrders?'attention queue':'recent'} orders (up to 200). Chat orders appear after customer confirmation. Pending orders need your approval. Use Manage to update fulfillment, payment and courier details.</p></div>}
 {tab==='Customers'&&<div className={panel}><div className="mb-5 flex items-center justify-between"><h4 className="text-lg font-bold">Customers</h4><button className={button} onClick={()=>setShowNewCustomer(!showNewCustomer)}><Plus size={15} className="mr-1 inline"/> New customer</button></div>{showNewCustomer&&<form onSubmit={addCustomer} className="mb-6 grid gap-3 rounded-xl bg-canvas p-4 md:grid-cols-2"><input required className={input} placeholder="Customer name" value={customerName} onChange={e=>setCustomerName(e.target.value)}/><input className={input} type="email" placeholder="Email (optional)" value={customerEmail} onChange={e=>setCustomerEmail(e.target.value)}/><input className={input} placeholder="Phone (optional)" value={customerPhone} onChange={e=>setCustomerPhone(e.target.value)}/><button className={button} disabled={busy}>Save customer</button></form>}<label className="mb-4 block text-sm font-semibold">Search customers<input className={input+' mt-2'} value={customerSearch} onChange={e=>setCustomerSearch(e.target.value)} placeholder="Name, email or phone"/></label><p className="mb-4 text-xs text-subtle">Searches the latest {customers.length} customers (up to 200).</p><div className="customer-list overflow-x-auto"><table className="responsive-customers w-full text-left text-sm"><thead><tr className="border-b border-line text-subtle"><th className="p-3">Name</th><th className="p-3">Email</th><th className="p-3">Phone</th><th className="p-3">Source</th></tr></thead><tbody>{visibleCustomers.map(c=><tr className="border-b border-line" key={c.id}><td data-label="Name" className="p-3 font-semibold">{c.name}</td><td data-label="Email" className="p-3">{c.email??'—'}</td><td data-label="Phone" className="p-3">{c.phone??'—'}</td><td data-label="Source" className="p-3">{c.source_channel??'—'}</td></tr>)}{(dataLoading||dataError||visibleCustomers.length===0)&&<tr><td colSpan={4} className="p-8 text-center text-subtle">{dataLoading?'Loading customers…':dataError?'Customers could not be loaded. Retry above.':customers.length?'No customers match your search.':'No customers yet. Add your first customer to get started.'}</td></tr>}</tbody></table></div></div>}
 {tab==='Settings'&&<WorkspaceSettings key={businessId+user.id} businessId={businessId} businessName={activeBusiness?.name??'Workspace'} userId={user.id} email={user.email??''} role={membership?.role??'agent'}/>}
 {tab==='API Key Management'&&<div className="space-y-5">
  <SupportAiSettings key={businessId} businessId={businessId} canEdit={canDecide}/>
  {isOwner?<GeminiKeyManager key={businessId} businessId={businessId} canEdit={isOwner}/>:<section className="rounded-2xl border border-line bg-panel p-4 sm:p-5"><h3 className="font-bold text-ink">AI accounts</h3><p className="mt-1 text-sm text-subtle">Ask the workspace owner to connect or manage AI accounts.</p></section>}
  {canDecide&&<AiUsageDashboard key={`${businessId}-summary`} businessId={businessId} view="summary"/>}
  {canDecide&&<section aria-label="Optional AI settings" className="overflow-hidden rounded-2xl border border-line bg-panel shadow-soft">
   <div className="px-4 py-4 sm:px-5"><h3 className="font-bold text-ink">Optional settings</h3><p className="mt-1 text-sm text-subtle">Set your own tracking targets or adjust model pricing.</p></div>
   <details className="group border-t border-line">
    <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 sm:px-5 [&::-webkit-details-marker]:hidden"><span className="min-w-0"><span className="block text-sm font-semibold text-ink">Monthly budget</span><span className="block text-xs text-subtle">Spending and token targets (not hard limits)</span></span><span aria-hidden="true" className="shrink-0 text-lg text-subtle group-open:hidden">+</span><span aria-hidden="true" className="hidden shrink-0 text-lg text-subtle group-open:block">−</span></summary>
    <div className="px-4 pb-4 sm:px-5"><AiUsageDashboard key={`${businessId}-budget`} businessId={businessId} view="budget"/></div>
   </details>
   <details className="group border-t border-line">
    <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 sm:px-5 [&::-webkit-details-marker]:hidden"><span className="min-w-0"><span className="block text-sm font-semibold text-ink">Advanced model pricing</span><span className="block text-xs text-subtle">Optional overrides; standard model rates are automatic</span></span><span aria-hidden="true" className="shrink-0 text-lg text-subtle group-open:hidden">+</span><span aria-hidden="true" className="hidden shrink-0 text-lg text-subtle group-open:block">−</span></summary>
    <div className="px-4 pb-4 sm:px-5"><AiUsageDashboard key={`${businessId}-pricing`} businessId={businessId} view="pricing"/></div>
   </details>
  </section>}
 </div>}
 {tab==='Inbox'&&<UnifiedInbox key={businessId} businessId={businessId} role={membership?.role??'agent'} onDraftChange={setHasInboxDraft}/>}
 
 {tab==='Business Profile'&&<BusinessProfile key={businessId+':'+user.id} businessId={businessId} businessName={activeBusiness?.name??''} canEdit={canDecide}/>}
 {tab==='AI Copilot'&&copilotAllowed&&<AdminCopilot key={businessId+user.id} businessId={businessId} actorId={user.id} onOpenInbox={()=>navigate('Inbox')} onOpenOrders={()=>navigate('Orders')}/>}
 {tab==='Knowledge'&&<KnowledgeBase key={businessId} businessId={businessId} role={membership?.role??'agent'}/>}
 {tab==='Channels'&&isOwner&&<Channels key={businessId} businessId={businessId}/>}
 
 {tab==='Products'&&<ProductManagement key={businessId} businessId={businessId} role={membership?.role??'agent'} stockAttentionKey={productAttention}/>}
 {tab==='Website Integration'&&canDecide&&<WebsiteIntegration key={businessId} businessId={businessId} role={membership?.role??'agent'} onOpenProducts={()=>navigate('Products')} onOpenKnowledge={()=>navigate('Knowledge')} onOpenOrders={()=>openOrders('pending','website_checkout')}/>}
 {tab==='Analytics'&&canDecide&&<AiUsageDashboard key={businessId} businessId={businessId}/>}
 <p className={tab==='Inbox'||tab==='AI Copilot'?'hidden':'mt-8 text-center text-xs text-subtle'}>BartaCare · Your customer support workspace</p></div></main>
 <dialog ref={decisionDialog} aria-labelledby="order-decision-title" aria-describedby="order-decision-description" onCancel={e=>{e.preventDefault();setOrderDecision(null);}} className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-line bg-panel p-0 text-ink shadow-2xl backdrop:bg-black/60">
 {selectedOrder&&orderDecision&&<div className="space-y-5 p-5 sm:p-6">
 <div className="flex items-center gap-3"><span className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl text-white ${orderDecision.decision==='confirmed'?'bg-emerald-700':'bg-rose-700'}`}>{orderDecision.decision==='confirmed'?<Check size={24} aria-hidden="true"/>:<X size={24} aria-hidden="true"/>}</span><div><h2 id="order-decision-title" className="text-xl font-bold">{orderDecision.decision==='confirmed'?'Confirm order':'Reject order'}</h2><p className="text-sm text-subtle">Review before continuing</p></div></div>
 <div className="space-y-3 rounded-xl border border-line bg-canvas p-4 text-sm"><div className="flex items-center justify-between gap-3"><span className="text-subtle">Order ID</span><strong>#{selectedOrder.order_number}</strong></div><div className="flex items-center justify-between gap-3"><span className="text-subtle">Status</span><span className="font-semibold">Pending</span></div>{isWebsiteCheckout(selectedOrder)&&<div className="space-y-2 border-t border-line pt-3"><p className="font-semibold text-brand">Website checkout</p>{selectedOrder.external_order_id&&<p className="break-all text-subtle">Website order ID: {selectedOrder.external_order_id}</p>}<div className="flex items-center justify-between gap-2"><span className="text-subtle">Payment status</span><strong>{paymentLabel(selectedOrder.payment_status)}</strong></div>{(selectedOrder.delivery_name||selectedOrder.delivery_phone||selectedOrder.delivery_email||selectedOrder.delivery_address)&&<div className="space-y-1 text-sm"><p className="font-semibold text-ink">Delivery details</p>{selectedOrder.delivery_name&&<p className="break-words">{selectedOrder.delivery_name}</p>}{selectedOrder.delivery_phone&&<p>{selectedOrder.delivery_phone}</p>}{selectedOrder.delivery_email&&<p className="break-all">{selectedOrder.delivery_email}</p>}{selectedOrder.delivery_address&&<p className="whitespace-pre-wrap break-words">{selectedOrder.delivery_address}</p>}</div>}</div>}<div><p className="mb-1 text-subtle">Product</p><p className="break-words font-medium">{Array.isArray(selectedOrder.website_order_items)&&selectedOrder.website_order_items.length?selectedOrder.website_order_items.map((line,index)=><span key={index} className="block">{line.name} × {line.quantity} · {selectedOrder.currency} {Number(line.unitPrice).toFixed(2)} each</span>):selectedOrder.product_details.split('|')[0]?.trim()||'—'}</p></div><div className="flex items-center justify-between gap-3 border-t border-line pt-3"><span className="font-semibold">Total amount</span><strong className="text-lg tabular-nums">{selectedOrder.total_amount===null?'—':`${selectedOrder.currency} ${selectedOrder.total_amount.toLocaleString('en-US',{maximumFractionDigits:2})}`}</strong></div></div>
 <p id="order-decision-description" className="text-sm leading-6 text-subtle">{orderDecision.decision==='confirmed'?'Are you sure you want to confirm this order?':'Are you sure you want to reject this order?'}{isWebsiteCheckout(selectedOrder)&&<span className="mt-2 block text-xs text-subtle">This decision changes only BartaCare. It does not update your website or refund a payment.</span>}</p>
 <div className="grid grid-cols-1 gap-2 sm:grid-cols-2"><button type="button" autoFocus onClick={()=>setOrderDecision(null)} className="min-h-11 rounded-xl border border-line px-4 py-3 text-sm font-semibold hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">Cancel</button><button type="button" disabled={busy} onClick={()=>void submitDecision()} className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50 ${orderDecision.decision==='confirmed'?'bg-emerald-700 hover:bg-emerald-800':'bg-rose-700 hover:bg-rose-800'}`}>{orderDecision.decision==='confirmed'?<Check size={17} aria-hidden="true"/>:<X size={17} aria-hidden="true"/>}{orderDecision.decision==='confirmed'?'Confirm order':'Reject order'}</button></div>
 </div>}
 </dialog></div>;
}

