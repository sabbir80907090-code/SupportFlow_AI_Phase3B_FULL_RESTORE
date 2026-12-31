'use client';
import {useEffect,useState} from 'react';
import {ChevronRight,Truck,LockKeyhole,Info} from 'lucide-react';
import {getSupabase} from '@/lib/supabase';
import {couriers,type CourierProvider} from '@/lib/courier-config';
import {FormDialog} from '@/components/form-dialog';

type Connection={provider:CourierProvider;pickup_name:string;pickup_phone:string;pickup_address:string;updated_at:string};
const input='mt-1 w-full min-w-0 rounded-xl border border-line bg-canvas px-3 py-3 text-sm';
export function CourierConnections({businessId,canManage,onOpen}:{businessId:string;canManage:boolean;onOpen?:()=>void}){
 const [connections,setConnections]=useState<Connection[]>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[revision,setRevision]=useState(0),[loadError,setLoadError]=useState('');
 const [editing,setEditing]=useState<CourierProvider|null>(null),[credentials,setCredentials]=useState<Record<string,string>>({}),[name,setName]=useState(''),[phone,setPhone]=useState(''),[address,setAddress]=useState('');
 async function request(method='GET',body?:object,provider?:string){
  const session=await getSupabase()?.auth.getSession();const token=session?.data.session?.access_token;if(!token)throw Error('Please sign in again');
  const res=await fetch(`/api/couriers/connections?businessId=${encodeURIComponent(businessId)}${provider?'&provider='+provider:''}`,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,cache:'no-store'});
  const data=await res.json();if(!res.ok)throw Error(data.error||'Could not update courier settings');return data;
 }
 useEffect(()=>{let active=true;if(!canManage){setLoading(false);return;}setLoading(true);setLoadError('');request().then(data=>{if(active)setConnections(data.connections);}).catch(e=>{if(active)setLoadError(e instanceof Error?e.message:'Could not load courier settings');}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[businessId,canManage,revision]);
 function edit(provider:CourierProvider){const saved=connections.find(c=>c.provider===provider);setEditing(provider);setCredentials({});setName(saved?.pickup_name??'');setPhone(saved?.pickup_phone??'');setAddress(saved?.pickup_address??'');setError('');setNotice('');}
 function close(){setEditing(null);setCredentials({});setName('');setPhone('');setAddress('');setError('');}
 async function save(e:React.FormEvent){e.preventDefault();if(busy||!editing||!canManage)return;setBusy(true);setError('');setNotice('');try{const data=await request('POST',{provider:editing,credentials,pickupName:name,pickupPhone:phone,pickupAddress:address});setConnections(current=>[...current.filter(c=>c.provider!==editing),data.connection]);close();setNotice('Setup saved securely. REDX booking is available from confirmed orders after a successful quote; other providers are manual.');}catch(e){setError(e instanceof Error?e.message:'Could not save');}finally{setBusy(false);}}
 async function remove(provider:CourierProvider){if(busy||!canManage||!confirm(`Remove the saved ${couriers[provider].name} credentials for this workspace?`))return;setBusy(true);setError('');setNotice('');try{await request('DELETE',undefined,provider);setConnections(current=>current.filter(c=>c.provider!==provider));close();setNotice('Saved courier setup removed.');}catch(e){setError(e instanceof Error?e.message:'Could not remove');}finally{setBusy(false);}}
 if(!canManage)return <div className="settings-locked-row"><span className="settings-category-icon"><Truck size={20} aria-hidden="true"/></span><div className="min-w-0 flex-1"><p className="font-semibold">Courier connections</p><p className="text-xs text-subtle">Owner or admin access required</p></div><LockKeyhole size={17} className="shrink-0 text-subtle" aria-hidden="true"/></div>;
 const summary=loading?'Loading couriers…':loadError?'Could not load · open to retry':`${connections.length} of ${Object.keys(couriers).length} setups saved`;
 if(onOpen)return <button id="settings-courier" type="button" onClick={onOpen} className="settings-nav-card"><span className="settings-category-icon"><Truck size={20} aria-hidden="true"/></span><span className="min-w-0 flex-1"><span className="block font-bold">Courier connections</span><span className="block text-xs text-subtle">{summary}</span></span><ChevronRight size={19} className="shrink-0 text-subtle" aria-hidden="true"/></button>;
 return <section className="settings-detail-panel" aria-labelledby="settings-courier-title">
  <header className="settings-detail-heading"><span className="settings-category-icon"><Truck size={20} aria-hidden="true"/></span><div className="min-w-0"><h3 id="settings-courier-title" className="text-xl font-bold sm:text-2xl">Courier connections</h3><p className="text-xs text-subtle">{summary}</p></div></header>
  <div className="settings-detail-body">
   <p className="flex gap-2 rounded-xl bg-amber-500/10 p-3 text-xs leading-5"><Info size={16} className="mt-0.5 shrink-0 text-amber-500" aria-hidden="true"/><span>Save courier account and pickup details. REDX supports quoted booking and tracking from confirmed orders; Pathao and Steadfast are manual until their official merchant API contracts are verified.</span></p>
   {loadError&&<div role="alert" className="mt-4 text-sm text-rose-500">{loadError} <button disabled={busy} onClick={()=>setRevision(n=>n+1)} className="ml-1 min-h-11 font-semibold underline">Retry</button></div>}
   {error&&!editing&&<p role="alert" className="mt-3 text-sm text-rose-500">{error}</p>}
   {notice&&<p role="status" className="mt-3 text-sm text-emerald-600">{notice}</p>}
   {loading?<p role="status" className="mt-4 text-sm text-subtle">Loading courier settings…</p>:!loadError&&<div className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line">{(Object.keys(couriers) as CourierProvider[]).map(provider=>{
    const courier=couriers[provider],saved=connections.find(c=>c.provider===provider);
    return <article key={provider} className="flex flex-wrap items-center gap-3 p-3 sm:p-4">
     <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line bg-canvas text-sm font-bold text-brand">{courier.name.slice(0,1)}</span>
     <div className="min-w-[100px] flex-1"><h5 className="font-semibold">{courier.name}</h5><p className="mt-0.5 text-xs text-subtle">{saved?'Saved · not verified':'Not set up'}</p>{saved&&<p className="mt-1 break-words text-xs text-subtle">Pickup: {saved.pickup_name}</p>}</div>
     <div className="flex shrink-0 flex-wrap items-center gap-2"><button type="button" disabled={busy} onClick={()=>edit(provider)} aria-label={`${saved?'Edit':'Set up'} ${courier.name}`} className="min-h-11 rounded-xl border border-brand/40 bg-brand/10 px-3 text-sm font-semibold text-brand hover:bg-brand/20 disabled:opacity-50">{saved?'Edit setup':'Set up'}</button>{saved&&<button type="button" disabled={busy} onClick={()=>remove(provider)} aria-label={`Remove ${courier.name} setup`} className="min-h-11 rounded-xl border border-line px-3 text-xs text-subtle hover:text-rose-500 disabled:opacity-50">Remove</button>}</div>
    </article>;
   })}</div>}
   <FormDialog open={!!editing} title={editing?`${couriers[editing].name} setup`:'Courier setup'} description="Save credentials and pickup details for this workspace." onClose={()=>{if(!busy)close()}} busy={busy}>
    {editing&&<form onSubmit={save} className="space-y-4">
     <p className="text-sm text-subtle">Enter credentials from your own <a className="text-brand underline" href={couriers[editing].portal} target="_blank" rel="noreferrer">merchant panel</a>. Saved secrets are never displayed. Replacing setup requires every field.</p>
     {error&&<p role="alert" className="rounded-xl border border-rose-500/30 p-3 text-sm text-rose-500">{error}</p>}
     <fieldset disabled={busy} className="space-y-4">
      <legend className="mb-2 text-sm font-bold">Account credentials</legend>
      {couriers[editing].fields.map(([key,label])=><label key={key} className="block text-sm">{label}<input className={input} type="password" autoComplete="new-password" required maxLength={4096} value={credentials[key]??''} onChange={e=>setCredentials({...credentials,[key]:e.target.value})}/></label>)}
      <div className="border-t border-line pt-4 text-sm font-bold">Pickup details</div>
      <label className="block text-sm">Pickup contact<input className={input} required maxLength={120} value={name} onChange={e=>setName(e.target.value)}/></label>
      <label className="block text-sm">Pickup phone<input className={input} type="tel" required maxLength={25} value={phone} onChange={e=>setPhone(e.target.value)}/></label>
      <label className="block text-sm">Full pickup address<textarea className={input+' min-h-24'} required minLength={5} maxLength={1000} value={address} onChange={e=>setAddress(e.target.value)}/></label>
      <div className="flex gap-2"><button type="button" onClick={close} className="min-h-11 flex-1 rounded-xl border border-line px-3 text-sm">Cancel</button><button className="min-h-11 flex-[2] rounded-xl bg-brand px-3 text-sm font-semibold text-white disabled:opacity-50">{busy?'Saving…':'Save secure setup'}</button></div>
     </fieldset>
    </form>}
   </FormDialog>
  </div>
 </section>;
}
