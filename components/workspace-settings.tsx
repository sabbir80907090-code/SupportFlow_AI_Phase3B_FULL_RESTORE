'use client';

import {useEffect,useRef,useState} from 'react';
import {ArrowLeft,Bell,Building2,ChevronRight,ShieldCheck,UserRound} from 'lucide-react';
import {AccountSettings} from '@/components/account-settings';
import {BusinessProfile} from '@/components/business-profile';
import {InboxPhoneAlerts} from '@/components/inbox-phone-alerts';
import {TeamInvitations} from '@/components/team-invitations';
import {CourierConnections} from '@/components/courier-connections';

type SettingsSection='profile'|'account'|'team'|'courier';
type Props={businessId:string;businessName:string;userId:string;email:string;role:'owner'|'admin'|'agent';initialSection?:SettingsSection|null;onBusinessNameSaved:(name:string)=>void;onBusinessLogoChanged:()=>void};

export function WorkspaceSettings({businessId,businessName,userId,email,role,initialSection=null,onBusinessNameSaved,onBusinessLogoChanged}:Props){
 const canManage=role==='owner'||role==='admin';
 const roleLabel=role==='owner'?'Owner':role==='admin'?'Admin':'Support agent';
 const [section,setSection]=useState<SettingsSection|null>(initialSection);
 const backTrigger=useRef<HTMLButtonElement>(null),returnFocus=useRef<SettingsSection|null>(null);
 function openSection(next:SettingsSection){setSection(next);}
 useEffect(()=>{
  if(section){window.scrollTo(0,0);backTrigger.current?.focus({preventScroll:true});}
  else if(returnFocus.current){document.getElementById('settings-'+returnFocus.current)?.focus();returnFocus.current=null;}
 },[section]);
 if(section)return <div className="mx-auto w-full max-w-3xl space-y-4">
  {section!=='account'&&<button ref={backTrigger} type="button" onClick={()=>{returnFocus.current=section;setSection(null);}} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-panel px-3 py-2 text-sm font-semibold hover:border-brand"><ArrowLeft size={17}/> Back to Settings</button>}
  {section==='profile'&&<BusinessProfile key={businessId+':'+userId} businessId={businessId} businessName={businessName} canEdit={canManage} onNameSaved={onBusinessNameSaved} onLogoChanged={onBusinessLogoChanged}/>}
  {section==='account'&&<AccountSettings key={userId} userId={userId} email={email} onBack={()=>{returnFocus.current=section;setSection(null);}}/>}
  {section==='team'&&<TeamInvitations businessId={businessId} role={role}/>}
  {section==='courier'&&<CourierConnections businessId={businessId} canManage={canManage}/>}
 </div>;
 return <div className="mx-auto w-full max-w-3xl space-y-5">
  <div>
   <h3 className="text-2xl font-bold tracking-tight sm:text-3xl">Settings</h3>
   <p className="mt-1 text-sm text-subtle">Manage your account, device alerts and workspace.</p>
  </div>
  <section aria-label="Selected workspace" className="overflow-hidden rounded-2xl border border-line bg-panel">
   <div className="flex min-w-0 items-center gap-3 p-4 sm:p-5">
    <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand/10 text-brand"><Building2 size={24} aria-hidden="true"/></span>
    <div className="min-w-0 flex-1"><p className="break-words text-lg font-bold">{businessName}</p><p className="text-xs text-subtle">Selected workspace</p></div>
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line bg-canvas px-2.5 py-1 text-xs font-semibold text-subtle"><ShieldCheck size={14} aria-hidden="true"/>{roleLabel}</span>
   </div>
  </section>
  <button id="settings-profile" type="button" onClick={()=>openSection('profile')} className="settings-nav-card">
   <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand"><Building2 size={20}/></span>
   <span className="min-w-0 flex-1"><span className="block font-bold">Business Profile</span><span className="block text-xs leading-5 text-subtle">Logo, cover photo, business details and social links</span></span>
   <ChevronRight size={19} className="shrink-0 text-subtle" aria-hidden="true"/>
  </button>
  <button id="settings-account" type="button" onClick={()=>openSection('account')} className="settings-nav-card">
   <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand"><UserRound size={20}/></span>
   <span className="min-w-0 flex-1"><span className="block font-bold">Account</span><span className="block text-xs leading-5 text-subtle">Sign-in email and password</span></span>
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
   <TeamInvitations key={role} businessId={businessId} role={role} onOpen={()=>openSection('team')}/>
   <CourierConnections key={role} businessId={businessId} canManage={canManage} onOpen={()=>openSection('courier')}/>
  </section>
  <p className="flex items-start gap-2 px-1 text-xs leading-5 text-subtle"><ShieldCheck size={16} className="mt-0.5 shrink-0 text-brand" aria-hidden="true"/>Workspace settings apply only to this workspace.{role==='owner'?' Manage customer messaging connections from Channels.':''}</p>
 </div>;
}
