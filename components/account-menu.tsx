'use client';

import {useEffect,useId,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Building2,ChevronRight,LogOut,UserRound} from 'lucide-react';
import {getSupabase} from '@/lib/supabase';
import {readWorkspaceLogo} from '@/lib/business-profile';

type Position={left:number;top:number;width:number;maxHeight:number};
type Props={email:string;businessId:string;businessName:string;logoRevision:number;onOpenProfile:()=>void;onOpenAccount:()=>void;onLogout:()=>void};
export function AccountMenu({email,businessId,businessName,logoRevision,onOpenProfile,onOpenAccount,onLogout}:Props){
 const [position,setPosition]=useState<Position|null>(null);
 const [logo,setLogo]=useState<{businessId:string;version:number;url:string}|null>(null);
 const logoUrl=logo?.businessId===businessId&&logo.version===logoRevision?logo.url:null;
 useEffect(()=>{
  let active=true,url:string|null=null;
  setLogo(null);
  const sb=getSupabase();
  if(sb)void readWorkspaceLogo(sb,businessId).then(blob=>{
   if(!active||!blob)return;
   url=URL.createObjectURL(blob);setLogo({businessId,version:logoRevision,url});
  }).catch(()=>{});
  return()=>{active=false;if(url)URL.revokeObjectURL(url);};
 },[businessId,logoRevision]);
 function avatar(size:number){
  return logoUrl?<img src={logoUrl} alt="" className="h-full w-full rounded-full object-cover" onError={()=>setLogo(null)}/>:<Building2 size={size} aria-hidden="true"/>;
 }
 const trigger=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null),profile=useRef<HTMLButtonElement>(null);
 const id=useId();
 function close(restoreFocus=false){
  setPosition(null);
  if(restoreFocus)trigger.current?.focus({preventScroll:true});
 }
 function measure():Position|null{
  const rect=trigger.current?.getBoundingClientRect();
  if(!rect||rect.bottom<=0||rect.top>=window.innerHeight||rect.right<=0||rect.left>=window.innerWidth)return null;
  const width=Math.min(280,window.innerWidth-16);
  const top=Math.max(8,Math.min(rect.bottom+8,window.innerHeight-264));
  return {left:Math.max(8,Math.min(rect.right-width,window.innerWidth-width-8)),top,width,maxHeight:window.innerHeight-top-8};
 }
 function toggle(){if(position){close();return;}setPosition(measure());}
 const open=position!==null;
 useEffect(()=>{
  if(!open)return;
  profile.current?.focus({preventScroll:true});
  function outside(e:Event){
   if(e.target instanceof Node&&!panel.current?.contains(e.target)&&!trigger.current?.contains(e.target))setPosition(null);
  }
  function key(e:KeyboardEvent){
   if(e.key==='Escape'){e.preventDefault();setPosition(null);trigger.current?.focus({preventScroll:true});}
  }
  function reposition(){
   const next=measure();
   setPosition(old=>old&&next&&old.left===next.left&&old.top===next.top&&old.width===next.width&&old.maxHeight===next.maxHeight?old:next);
  }
  function scroll(e:Event){if(!(e.target instanceof Node)||!panel.current?.contains(e.target))reposition();}
  function resize(){reposition();}
  document.addEventListener('pointerdown',outside,true);
  document.addEventListener('focusin',outside);
  document.addEventListener('keydown',key);
  window.addEventListener('scroll',scroll,true);
  window.addEventListener('resize',resize);
  return()=>{document.removeEventListener('pointerdown',outside,true);document.removeEventListener('focusin',outside);document.removeEventListener('keydown',key);window.removeEventListener('scroll',scroll,true);window.removeEventListener('resize',resize);};
 },[open]);
 return <>
  <button ref={trigger} type="button" title="Profile" aria-label="Profile menu" aria-expanded={!!position} aria-controls={id} onClick={toggle} className="grid min-h-11 min-w-11 shrink-0 place-items-center rounded-xl border border-line p-1.5 text-brand hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"><span className="grid h-8 w-8 place-items-center overflow-hidden rounded-full bg-brand/10">{avatar(17)}</span></button>
  {position&&createPortal(<div ref={panel} id={id} role="group" aria-label="Account menu" style={{position:'fixed',...position}} className="z-[80] overflow-y-auto rounded-xl border border-line bg-panel text-ink shadow-2xl">
   <div className="flex min-w-0 items-center gap-3 border-b border-line p-3">
    <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-full bg-brand/10 text-brand">{avatar(22)}</span>
    <div className="min-w-0"><p className="break-words text-sm font-bold">{businessName||'Business'}</p><p className="mt-1 text-xs text-subtle">Signed in as</p><p className="break-all text-xs text-subtle">{email||'Email unavailable'}</p></div>
   </div>
   <div className="p-1.5">
    <button ref={profile} type="button" onClick={()=>{close(true);onOpenProfile();}} className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-semibold hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"><Building2 size={17} aria-hidden="true"/><span>Profile</span><ChevronRight size={16} className="ml-auto text-subtle" aria-hidden="true"/></button>
    <button type="button" onClick={()=>{close(true);onOpenAccount();}} className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-semibold hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"><UserRound size={17} aria-hidden="true"/><span>Account</span><ChevronRight size={16} className="ml-auto text-subtle" aria-hidden="true"/></button>
    <div className="my-1 border-t border-line"/>
    <button type="button" onClick={()=>{close(true);onLogout();}} className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-semibold text-rose-500 hover:bg-rose-500/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-500"><LogOut size={17} aria-hidden="true"/><span>Logout</span></button>
   </div>
  </div>,document.body)}
 </>;
}
