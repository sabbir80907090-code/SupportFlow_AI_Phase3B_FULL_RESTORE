'use client';

import {useRef,useState} from 'react';
import {CheckCircle2,LockKeyhole,Mail,ShieldCheck,UserRound,Eye,EyeOff} from 'lucide-react';
import {getSupabase} from '@/lib/supabase';
import {validateAccountPassword} from '@/lib/account-password';

const field='mt-1.5 w-full min-w-0 rounded-xl border border-line bg-canvas px-3 py-3 text-base outline-none focus:border-brand';
const primary='inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white dark:text-slate-950';

export function AccountSettings({userId,email}:{userId:string;email:string}){
 const [editing,setEditing]=useState(false),[current,setCurrent]=useState(''),[next,setNext]=useState(''),[confirmation,setConfirmation]=useState('');
 const [visible,setVisible]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[done,setDone]=useState(false);
 const lock=useRef(false);
 function clear(){setCurrent('');setNext('');setConfirmation('');setVisible(false);}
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
   clear();setEditing(false);setDone(true);
  }catch{clear();setError('Could not verify the password change. Sign in again before retrying.');}
  finally{lock.current=false;setBusy(false);}
 }
 async function signInAgain(){
  if(lock.current)return;
  lock.current=true;setBusy(true);setError('');
  try{const db=getSupabase();if(!db)throw Error();const {error}=await db.auth.signOut({scope:'local'});if(error)throw error;}
  catch{setError('Please use Sign out and then sign in with your new password.');}
  finally{lock.current=false;setBusy(false);}
 }
 return <div className="space-y-4">
  <div><h3 className="text-2xl font-bold tracking-tight sm:text-3xl">Account</h3><p className="mt-1 text-sm text-subtle">Manage your own BartaCare sign-in and password.</p></div>
  <section className="settings-detail-panel">
   <div className="settings-detail-heading"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand"><UserRound size={20}/></span><div><h4 className="font-bold">Sign-in email</h4><p className="text-xs text-subtle">Your personal account</p></div></div>
   <div className="settings-detail-body"><div className="flex min-w-0 items-center gap-3 rounded-xl border border-line bg-canvas p-3"><Mail size={18} className="shrink-0 text-subtle"/><p className="min-w-0 break-all font-medium">{email||'Email unavailable'}</p></div></div>
  </section>
  <section className="settings-detail-panel">
   <div className="settings-detail-heading"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand"><LockKeyhole size={20}/></span><div><h4 className="font-bold">Password</h4><p className="text-xs text-subtle">Keep your account secure</p></div></div>
   <div className="settings-detail-body space-y-3">
    {done?<><p role="status" className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm"><CheckCircle2 size={18} className="shrink-0 text-emerald-600"/>Password updated. Sign in again with your new password.</p><button type="button" disabled={busy} className={primary} onClick={()=>void signInAgain()}>Sign in again</button></>:editing?<form onSubmit={save} className="space-y-3">
     <p className="text-sm text-subtle">Enter your current password and choose a new one with at least 8 characters. After changing it, sign in again.</p>
     <label className="block text-sm font-semibold">Current password<input type={visible?'text':'password'} autoComplete="current-password" required maxLength={1024} className={field} value={current} onChange={e=>setCurrent(e.target.value)} disabled={busy}/></label>
     <label className="block text-sm font-semibold">New password<input type={visible?'text':'password'} autoComplete="new-password" required minLength={8} maxLength={72} className={field} value={next} onChange={e=>setNext(e.target.value)} disabled={busy}/></label>
     <label className="block text-sm font-semibold">Confirm new password<input type={visible?'text':'password'} autoComplete="new-password" required minLength={8} maxLength={72} className={field} value={confirmation} onChange={e=>setConfirmation(e.target.value)} disabled={busy}/></label>
     <button type="button" aria-pressed={visible} disabled={busy} onClick={()=>setVisible(v=>!v)} className="inline-flex min-h-11 items-center gap-2 text-sm text-brand">{visible?<EyeOff size={17}/>:<Eye size={17}/>} {visible?'Hide passwords':'Show passwords'}</button>
     <div className="flex flex-wrap gap-2"><button type="submit" disabled={busy} className={primary}>{busy?'Updating…':'Update password'}</button><button type="button" disabled={busy} onClick={()=>{clear();setError('');setEditing(false)}} className="min-h-11 rounded-xl border border-line px-4 py-2 text-sm font-semibold">Cancel</button></div>
     <p className="text-xs text-subtle">Forgot your password? Use Forgot password on the sign-in screen.</p>
    </form>:<><p className="text-sm text-subtle">Your current password is required to choose a new one.</p><button type="button" disabled={!email} className={primary} onClick={()=>{setError('');setEditing(true)}}>Change password</button></>}
    {error&&<p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-ink">{error}</p>}
   </div>
  </section>
  <p className="flex items-start gap-2 text-xs leading-5 text-subtle"><ShieldCheck size={16} className="shrink-0 text-brand"/>Account settings apply to your own login across all workspaces, not to other team members.</p>
 </div>;
}
