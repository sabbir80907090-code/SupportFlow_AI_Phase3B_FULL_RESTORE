'use client';

import {useEffect,useRef,useState} from 'react';
import {ArrowLeft,CheckCircle2,ChevronRight,LockKeyhole,ShieldCheck,UserRound,Eye,EyeOff} from 'lucide-react';
import {getSupabase} from '@/lib/supabase';
import {validateAccountPassword} from '@/lib/account-password';
import {saveOwnAccountName,validateAccountName} from '@/lib/account-profile';

const field='mt-1.5 w-full min-w-0 rounded-xl border border-line bg-canvas px-3 py-3 text-base outline-none focus:border-brand';
const primary='inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 text-sm font-semibold text-white dark:text-slate-950';
const backClass='inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-panel px-3 py-2 text-sm font-semibold hover:border-brand';
type View='home'|'name'|'name-edit'|'password'|'recovery';

export function AccountSettings({userId,email,name,onBack}:{userId:string;email:string;name:string;onBack:()=>void}){
 const [view,setView]=useState<View>('home'),[draft,setDraft]=useState(''),[current,setCurrent]=useState(''),[next,setNext]=useState(''),[confirmation,setConfirmation]=useState('');
 const [visible,setVisible]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[done,setDone]=useState(false),[notice,setNotice]=useState('');
 const lock=useRef(false),heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{heading.current?.focus({preventScroll:true});window.scrollTo(0,0);},[view]);
 function clear(){setCurrent('');setNext('');setConfirmation('');setVisible(false);}
 function open(target:View){if(lock.current)return;clear();setError('');setNotice('');setDone(false);if(target==='name-edit')setDraft(name);else setDraft('');setView(target);}
 function back(){if(lock.current)return;if(view==='home')onBack();else open(view==='recovery'?'password':view==='name-edit'?'name':'home');}
 async function saveName(e:React.FormEvent){
  e.preventDefault();if(lock.current)return;
  const value=validateAccountName(draft);
  if(!value){setError('Enter a name of 1–120 characters.');return;}
  lock.current=true;setBusy(true);setError('');
  try{const db=getSupabase();if(!db||!await saveOwnAccountName(db.auth,userId,value))throw Error();
   setDraft('');setView('name');setNotice('Your name has been updated.');
  }catch{setError('Could not save your name. Please try again.');}
  finally{lock.current=false;setBusy(false);}
 }
 async function save(e:React.FormEvent){
  e.preventDefault();if(lock.current||done)return;
  setError('');
  const invalid=validateAccountPassword(current,next);
  if(invalid||next!==confirmation){setError(invalid??'The new passwords do not match.');return;}
  lock.current=true;setBusy(true);
  try{
   const db=getSupabase();if(!db)throw Error('Account service is unavailable.');
   const {data:{session}}=await db.auth.getSession();
   if(!session||session.user.id!==userId)throw Error('Sign in again to change your password.');
   const r=await fetch('/api/account/password',{method:'POST',headers:{'content-type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify({currentPassword:current,newPassword:next})});
   const result=await r.json().catch(()=>null);
   if(!r.ok||result?.updated!==true){setCurrent('');setError(typeof result?.error==='string'?result.error:'Could not verify the password change. Sign in again before retrying.');return;}
   clear();setDone(true);
  }catch{clear();setError('Could not verify the password change. Sign in again before retrying.');}
  finally{lock.current=false;setBusy(false);}
 }
 async function sendResetLink(){
  if(lock.current||done||!email)return;
  lock.current=true;setBusy(true);setError('');
  try{const db=getSupabase();if(!db)throw Error();const {data:{user},error}=await db.auth.getUser();
   if(error||user?.id!==userId||user.email!==email)throw Error();
   const result=await db.auth.resetPasswordForEmail(email,{redirectTo:window.location.origin+'/reset-password'});
   if(result.error)throw Error();setDone(true);setNotice('Reset link requested. Check your email inbox and spam folder.');
  }catch{setError('Could not request a reset link. Please try again later.');}
  finally{lock.current=false;setBusy(false);}
 }
 async function signInAgain(){
  if(lock.current)return;
  lock.current=true;setBusy(true);setError('');
  try{const db=getSupabase();if(!db)throw Error();const {error}=await db.auth.signOut({scope:'local'});if(error)throw error;}
  catch{setError('Please use Logout and then sign in with your new password.');}
  finally{lock.current=false;setBusy(false);}
 }
 const title=view==='home'?'Account':view==='name'?'Name':view==='name-edit'?'Change name':view==='password'?'Change password':'Reset your password';
 return <div className="space-y-4">
  <button type="button" disabled={busy} onClick={back} className={backClass}><ArrowLeft size={17}/> {view==='home'?'Back to Settings':view==='recovery'?'Back to Change password':view==='name-edit'?'Back to Name':'Back to Account'}</button>
  <div><h3 ref={heading} tabIndex={-1} className="text-2xl font-bold tracking-tight outline-none sm:text-3xl">{title}</h3><p className="mt-1 text-sm text-subtle">{view==='home'?'Manage your own personal account.':view==='name'?'Your current personal account name.':view==='name-edit'?'Choose the name shown on your BartaCare account.':view==='password'?'Use at least 8 characters for your new password.':'Request a secure reset link for your sign-in email.'}</p></div>
  {view==='home'&&<>
   <section aria-label="Personal account" className="flex min-w-0 items-center gap-3 rounded-2xl border border-line bg-panel p-4">
    <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-brand/10 text-brand"><UserRound size={24}/></span><div className="min-w-0"><p className="break-words font-bold">{name||'Your account'}</p><p className="break-all text-sm text-subtle">{email||'Email unavailable'}</p></div>
   </section>
   <button type="button" className="settings-nav-card" onClick={()=>open('name')}><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand"><UserRound size={20}/></span><span className="min-w-0 flex-1"><span className="block font-bold">Name</span><span className="block break-words text-xs text-subtle">{name||'Add your name'}</span></span><ChevronRight size={19} className="shrink-0 text-subtle"/></button>
   <button type="button" disabled={!email} className="settings-nav-card" onClick={()=>open('password')}><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand"><LockKeyhole size={20}/></span><span className="min-w-0 flex-1"><span className="block font-bold">Change password</span><span className="block text-xs text-subtle">Keep your account secure</span></span><ChevronRight size={19} className="shrink-0 text-subtle"/></button>
   <p className="flex items-start gap-2 text-xs leading-5 text-subtle"><ShieldCheck size={16} className="shrink-0 text-brand"/>Account settings apply to your own login across all workspaces, not to other team members.</p>
  </>}
  {view==='name'&&<section aria-label="Current name" className="space-y-4 rounded-2xl border border-line bg-panel p-4 sm:p-5">
   <div className="flex min-w-0 items-center gap-3 rounded-xl bg-canvas p-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand/10 text-brand"><UserRound size={20}/></span><div className="min-w-0"><p className="text-xs text-subtle">Current name</p><p className="break-words font-semibold">{name||'Not set'}</p></div></div>
   <button type="button" onClick={()=>open('name-edit')} className={primary+' w-full'}>Change name</button>
  </section>}
  {view==='name-edit'&&<form className="space-y-4 rounded-2xl border border-line bg-panel p-4 sm:p-5" onSubmit={saveName}>
   <label className="block text-sm font-semibold">Full name<input autoComplete="name" required maxLength={120} className={field} value={draft} onChange={e=>setDraft(e.target.value)} disabled={busy}/></label>
   <button type="submit" disabled={busy} className={primary+' w-full'}>{busy?'Saving…':'Save name'}</button>
  </form>}
  {view==='password'&&<section className="space-y-4 rounded-2xl border border-line bg-panel p-4 sm:p-5">
   <div className="flex min-w-0 items-center gap-3 rounded-xl bg-canvas p-3"><UserRound size={20} className="shrink-0 text-brand"/><div className="min-w-0"><p className="break-words font-semibold">{name||'Your account'}</p><p className="break-all text-xs text-subtle">{email||'Email unavailable'}</p></div></div>
   {done?<><p role="status" className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm"><CheckCircle2 size={18} className="shrink-0 text-emerald-600"/> Password updated. Sign in again with your new password.</p><button type="button" disabled={busy} className={primary+' w-full'} onClick={()=>void signInAgain()}>Sign in again</button></>:<form onSubmit={save} className="space-y-4">
    <label className="block text-sm font-semibold">Current password<input type={visible?'text':'password'} autoComplete="current-password" required maxLength={1024} className={field} value={current} onChange={e=>setCurrent(e.target.value)} disabled={busy}/></label>
    <label className="block text-sm font-semibold">New password<input type={visible?'text':'password'} autoComplete="new-password" required minLength={8} maxLength={72} className={field} value={next} onChange={e=>setNext(e.target.value)} disabled={busy}/></label>
    <label className="block text-sm font-semibold">Re-type new password<input type={visible?'text':'password'} autoComplete="new-password" required minLength={8} maxLength={72} className={field} value={confirmation} onChange={e=>setConfirmation(e.target.value)} disabled={busy}/></label>
    <div className="flex flex-wrap items-center justify-between gap-2"><button type="button" aria-pressed={visible} disabled={busy} onClick={()=>setVisible(v=>!v)} className="inline-flex min-h-11 items-center gap-2 text-sm text-brand">{visible?<EyeOff size={17}/>:<Eye size={17}/>} {visible?'Hide passwords':'Show passwords'}</button><button type="button" disabled={busy} onClick={()=>open('recovery')} className="min-h-11 text-sm font-semibold text-brand">Forgot your password?</button></div>
    <p className="text-xs text-subtle">After changing your password, sign in again.</p>
    <button type="submit" disabled={busy} className={primary+' w-full'}>{busy?'Updating…':'Change password'}</button>
   </form>}
  </section>}
  {view==='recovery'&&<section className="space-y-4 rounded-2xl border border-line bg-panel p-4 sm:p-5"><p className="break-all font-semibold">{email}</p><button type="button" disabled={busy||done||!email} className={primary+' w-full'} onClick={()=>void sendResetLink()}>{busy?'Sending…':done?'Reset link requested':'Send reset link'}</button></section>}
  {notice&&<p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm">{notice}</p>}
  {error&&<p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-ink">{error}</p>}
 </div>;
}
