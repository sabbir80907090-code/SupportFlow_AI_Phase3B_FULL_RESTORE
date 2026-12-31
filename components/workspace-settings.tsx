'use client';

import {useEffect,useRef,useState} from 'react';
import {ArrowLeft,Bell,Building2,ChevronRight,ShieldCheck,UserRound} from 'lucide-react';
import {BusinessProfile} from '@/components/business-profile';
import {InboxPhoneAlerts} from '@/components/inbox-phone-alerts';
import {TeamInvitations} from '@/components/team-invitations';
import {CourierConnections} from '@/components/courier-connections';

type Props={businessId:string;businessName:string;userId:string;email:string;role:'owner'|'admin'|'agent'};

export function WorkspaceSettings({businessId,businessName,userId,email,role}:Props){
 const canManage=role==='owner'||role==='admin';
 const roleLabel=role==='owner'?'Owner':role==='admin'?'Admin':'Support agent';
 const [profileOpen,setProfileOpen]=useState(false);
 const profileTrigger=useRef<HTMLButtonElement>(null),backTrigger=useRef<HTMLButtonElement>(null),returnFocus=useRef(false);
 useEffect(()=>{
  if(profileOpen){window.scrollTo(0,0);backTrigger.current?.focus({preventScroll:true});}
  else if(returnFocus.current){profileTrigger.current?.focus();returnFocus.current=false;}
 },[profileOpen]);
 if(profileOpen)return <div className="mx-auto w-full max-w-3xl space-y-4">
  <button ref={backTrigger} type="button" onClick={()=>{returnFocus.current=true;setProfileOpen(false);}} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-panel px-3 py-2 text-sm font-semibold hover:border-brand"><ArrowLeft size={17}/> Back to Settings</button>
  <BusinessProfile key={businessId+':'+userId} businessId={businessId} businessName={businessName} canEdit={canManage}/>
 </div>;
 return <div className="mx-auto w-full max-w-3xl space-y-5">
  <div>
   <h3 className="text-2xl font-bold tracking-tight sm:text-3xl">Settings</h3>
   <p className="mt-1 text-sm text-subtle">Manage your account, device alerts and workspace.</p>
  </div>
  <section aria-label="Workspace and account" className="overflow-hidden rounded-2xl border border-line bg-panel">
   <div className="flex min-w-0 items-center gap-3 p-4 sm:p-5">
    <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand/10 text-brand"><Building2 size={24} aria-hidden="true"/></span>
    <div className="min-w-0 flex-1"><p className="break-words text-lg font-bold">{businessName}</p><p className="text-xs text-subtle">Selected workspace</p></div>
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line bg-canvas px-2.5 py-1 text-xs font-semibold text-subtle"><ShieldCheck size={14} aria-hidden="true"/>{roleLabel}</span>
   </div>
   <div className="flex min-w-0 items-center gap-3 border-t border-line/70 px-4 py-3 sm:px-5">
    <UserRound size={19} className="shrink-0 text-subtle" aria-hidden="true"/>
    <div className="min-w-0"><p className="text-xs text-subtle">Signed in as</p><p className="break-all text-sm font-medium">{email||'Email unavailable'}</p></div>
   </div>
  </section>
  <button ref={profileTrigger} type="button" onClick={()=>setProfileOpen(true)} className="flex w-full min-w-0 items-center gap-3 rounded-2xl border border-line bg-panel p-4 text-left hover:border-brand sm:p-5">
   <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand"><Building2 size={20}/></span>
   <span className="min-w-0 flex-1"><span className="block font-bold">Business Profile</span><span className="block text-xs leading-5 text-subtle">Logo, cover photo, business details and social links</span></span>
   <ChevronRight size={19} className="shrink-0 text-subtle" aria-hidden="true"/>
  </button>
  <section aria-labelledby="notification-settings-title" className="rounded-2xl border border-line bg-panel p-4 sm:p-5">
   <div className="mb-3 flex items-center gap-3">
    <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand"><Bell size={20}/></span>
    <div><h4 id="notification-settings-title" className="font-bold">Notifications</h4><p className="text-xs text-subtle">Alerts on this device</p></div>
   </div>
   <InboxPhoneAlerts businessId={businessId} userId={userId}/>
  </section>
  <section aria-labelledby="workspace-access-title" className="space-y-2">
   <h4 id="workspace-access-title" className="px-1 text-xs font-semibold uppercase tracking-wider text-subtle">Workspace access &amp; integrations</h4>
   <TeamInvitations key={role} businessId={businessId} role={role}/>
   <CourierConnections key={role} businessId={businessId} canManage={canManage}/>
  </section>
  <p className="flex items-start gap-2 px-1 text-xs leading-5 text-subtle"><ShieldCheck size={16} className="mt-0.5 shrink-0 text-brand" aria-hidden="true"/>Settings apply only to this workspace.{role==='owner'?' Manage customer messaging connections from Channels.':''}</p>
 </div>;
}
