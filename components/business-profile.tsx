'use client';
import {useEffect,useRef,useState} from 'react';
import {Building2,Camera,Check,ExternalLink,Globe,ImagePlus,MapPin,Mail,Phone,Clock,ShieldCheck,Pencil,LoaderCircle,Facebook,Instagram,Linkedin,Youtube,MessageCircle} from 'lucide-react';
import {getSupabase} from '@/lib/supabase';
import {businessProfileColumns,emptyBusinessProfile,normalizeProfileLink,profileImageBucket,profilePlatforms,validateBusinessProfile,type BusinessProfile as Profile,type ProfileImage} from '@/lib/business-profile';

const icons={website:Globe,facebook:Facebook,instagram:Instagram,linkedin:Linkedin,youtube:Youtube,whatsapp:MessageCircle};
const control='w-full rounded-xl border border-line bg-canvas px-3 py-3 text-sm outline-none focus:border-brand disabled:opacity-60';
const secondary='inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-3 py-2 text-sm font-semibold hover:bg-canvas';
const fields=[['display_name','Business name','Your business name',120],['category','Business category','e.g. Online clothing store',80],['phone','Business phone','e.g. +880 1...',60],['email','Business email','contact@example.com',254],['address','Business address','e.g. Dhaka, Bangladesh',300],['hours','Opening hours','e.g. Sat–Thu, 10am–8pm',160]] as const;
const labelFor=(kind:ProfileImage)=>kind==='logo'?'Profile photo':'Cover photo';
async function preparePhoto(file:File,kind:ProfileImage):Promise<Blob>{
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10*1024*1024||!file.size)throw Error('Choose a JPG, PNG or WebP image up to 10 MB.');
 const image=await createImageBitmap(file);
 try{
  if(!image.width||!image.height||image.width*image.height>40_000_000)throw Error('Choose a smaller image.');
  const factor=Math.min(1,(kind==='logo'?512:1600)/image.width,(kind==='logo'?512:900)/image.height);
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.width*factor));canvas.height=Math.max(1,Math.round(image.height*factor));
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Could not prepare the image.');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
  for(const q of [.86,.72,.55,.4]){
   const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',q));
   if(blob&&blob.type==='image/jpeg'&&blob.size<=1048576)return blob;
  }
  throw Error('Could not compress this image below 1 MB.');
 }finally{image.close();}
}
export function BusinessProfile({businessId,businessName,canEdit,onNameSaved,onLogoChanged}:{businessId:string;businessName:string;canEdit:boolean;onNameSaved:(name:string)=>void;onLogoChanged:()=>void}){
 const [saved,setSaved]=useState<Profile>(()=>emptyBusinessProfile(businessName)),[draft,setDraft]=useState<Profile>(()=>emptyBusinessProfile(businessName));
 const [loading,setLoading]=useState(true),[loaded,setLoaded]=useState(false),[editing,setEditing]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [photos,setPhotos]=useState<Partial<Record<ProfileImage,string>>>({}),[photoLoading,setPhotoLoading]=useState(true),[photoError,setPhotoError]=useState(''),[photoBusy,setPhotoBusy]=useState<ProfileImage|null>(null);
 const alive=useRef(false),urls=useRef<Partial<Record<ProfileImage,string>>>({}),lock=useRef(false),fileRefs={logo:useRef<HTMLInputElement>(null),cover:useRef<HTMLInputElement>(null)};
 const sb=getSupabase();
 const path=(kind:ProfileImage)=>businessId+'/'+kind+'.jpg';
 function assignPhoto(kind:ProfileImage,blob:Blob|null){
  if(!alive.current)return;
  if(urls.current[kind])URL.revokeObjectURL(urls.current[kind]!);
  const url=blob?URL.createObjectURL(blob):undefined;urls.current[kind]=url;setPhotos(prev=>({...prev,[kind]:url}));
 }
 async function load(){
  if(!sb)return;
  setLoading(true);setLoaded(false);setError('');
  try{
   const {data,error}=await sb.from('business_profiles').select(businessProfileColumns).eq('business_id',businessId).maybeSingle();
   if(error)throw error;
   if(alive.current){const next=data?{...emptyBusinessProfile(businessName),...(data as unknown as Profile)} as Profile:emptyBusinessProfile(businessName);setSaved(next);setDraft(next);setLoaded(true);}
  }catch{if(alive.current)setError('Could not load this profile. Retry before editing.');}
  finally{if(alive.current)setLoading(false)}
 }
 async function loadPhotos(){
  if(!sb)return;
  setPhotoLoading(true);setPhotoError('');
  try{
   const bucket=sb.storage.from(profileImageBucket);
   const {data,error}=await bucket.list(businessId,{limit:2});if(error)throw error;
   for(const kind of ['logo','cover'] as const){
    if(!data?.some(f=>f.name===kind+'.jpg')){assignPhoto(kind,null);continue;}
    const result=await bucket.download(path(kind));
    if(result.error||!result.data||result.data.size>1048576||result.data.type!=='image/jpeg')throw Error('Image unavailable.');
    assignPhoto(kind,result.data);
   }
  }catch{if(alive.current)setPhotoError('Profile photos could not be loaded. Retry to see them.');}
  finally{if(alive.current)setPhotoLoading(false)}
 }
 useEffect(()=>{
  alive.current=true;void load();void loadPhotos();
  return()=>{alive.current=false;for(const url of Object.values(urls.current))if(url)URL.revokeObjectURL(url);urls.current={};};
 // Component is keyed by workspace and signed-in user.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 async function save(e:React.FormEvent){
  e.preventDefault();if(!canEdit||!loaded||!sb||lock.current)return;
  let next:Profile;try{next=validateBusinessProfile(draft);}catch(e){setError(e instanceof Error?e.message:'Check profile fields.');return;}
  lock.current=true;setBusy(true);setError('');setNotice('');
  try{
   const result=await sb.from('business_profiles').upsert({business_id:businessId,...next},{onConflict:'business_id'}).select(businessProfileColumns).single();
   const data=result.data as unknown as Profile|null,error=result.error;
   if(error||!data||typeof data.display_name!=='string'||!data.display_name.trim())throw Error('Save failed');
   onNameSaved(data.display_name);
   if(alive.current){setSaved(data);setDraft(data);setNotice('Business profile saved. AI can use the saved customer-facing details.');setEditing(false);}
  }catch{if(alive.current)setError('Profile could not be saved. Your draft is still here.');}
  finally{lock.current=false;if(alive.current)setBusy(false)}
 }
 async function updatePhoto(kind:ProfileImage,file:File|null){
  if(!canEdit||!sb||photoBusy||lock.current)return;
  lock.current=true;setPhotoBusy(kind);setPhotoError('');setNotice('');
  try{
   const bucket=sb.storage.from(profileImageBucket);
   if(file){
    const blob=await preparePhoto(file,kind);
    if(!alive.current)return;
    const {error}=await bucket.upload(path(kind),blob,{contentType:'image/jpeg',upsert:true,cacheControl:'0'});if(error)throw Error('Photo could not be uploaded.');
    assignPhoto(kind,blob);
   }else{
    const {error}=await bucket.remove([path(kind)]);if(error)throw Error('Photo could not be removed.');
    assignPhoto(kind,null);
   }
   if(kind==='logo')onLogoChanged();
   if(alive.current)setNotice(labelFor(kind)+(file?' updated.':' removed.'));
  }catch(e){if(alive.current)setPhotoError(e instanceof Error?e.message:'Photo update failed.');}
  finally{lock.current=false;if(alive.current)setPhotoBusy(null)}
 }
 const links=profilePlatforms.flatMap(p=>{try{const url=normalizeProfileLink(p.key,saved[p.key]||'');return url?[{...p,url}]:[];}catch{return []}});
 const details=[{label:'Phone',value:saved.phone,Icon:Phone},{label:'Email',value:saved.email,Icon:Mail},{label:'Address',value:saved.address,Icon:MapPin},{label:'Hours',value:saved.hours,Icon:Clock}];
 return <div className="mx-auto max-w-3xl space-y-5">
  <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-2xl font-bold sm:text-3xl">Business Profile</h3><p className="mt-1 text-sm text-subtle">Manage your business identity and customer-facing links in one place.</p></div>{canEdit&&loaded&&!editing&&<button type="button" className={secondary} onClick={()=>{setDraft(saved);setError('');setNotice('');setEditing(true)}}><Pencil size={16}/> Edit profile</button>}</div>
  <section className="overflow-hidden rounded-2xl border border-line bg-panel" aria-label="Business identity">
   <div className="relative h-32 overflow-hidden bg-gradient-to-br from-brand/30 to-brand/5 sm:h-48">{photos.cover?<img src={photos.cover} alt="Business cover" className="h-full w-full object-cover"/>:<div className="grid h-full place-items-center text-brand/60"><ImagePlus size={36}/></div>}{canEdit&&<button type="button" disabled={photoLoading||!!photoBusy||busy} className="absolute right-3 top-3 inline-flex min-h-11 items-center gap-2 rounded-xl bg-panel/95 px-3 text-sm font-semibold shadow-soft disabled:opacity-50" onClick={()=>fileRefs.cover.current?.click()}><Camera size={16}/> {photoBusy==='cover'?'Saving…':'Cover'}</button>}</div>
   <div className="relative px-4 pb-5 sm:px-6">
    <div className="-mt-10 flex items-end gap-3 sm:-mt-12"><div className="relative grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-2xl border-4 border-panel bg-canvas text-brand sm:h-24 sm:w-24">{photos.logo?<img src={photos.logo} alt="Business profile photo" className="h-full w-full object-cover"/>:<Building2 size={36}/>}</div>{canEdit&&<button type="button" className={secondary} disabled={photoLoading||!!photoBusy||busy} onClick={()=>fileRefs.logo.current?.click()}><Camera size={16}/> {photoBusy==='logo'?'Saving…':'Photo'}</button>}</div>
    <h4 className="mt-3 break-words text-xl font-bold">{saved.display_name||businessName}</h4>{saved.category&&<p className="text-sm text-subtle">{saved.category}</p>}{saved.bio&&<p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6">{saved.bio}</p>}
    {canEdit&&<><div className="mt-3 flex flex-wrap gap-3 text-xs text-subtle">{(['logo','cover'] as const).filter(k=>photos[k]).map(k=><button key={k} type="button" disabled={!!photoBusy||busy} className="min-h-11 underline" onClick={()=>void updatePhoto(k,null)}>Remove {labelFor(k).toLowerCase()}</button>)}<span className="self-center">Photos save immediately. JPG, PNG or WebP.</span></div>{(['logo','cover'] as const).map(k=><input key={k} ref={fileRefs[k]} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void updatePhoto(k,file);}}/>)}</>}
    {photoError&&<p role="alert" className="mt-2 text-sm text-rose-500">{photoError} <button type="button" onClick={()=>void loadPhotos()} disabled={photoLoading||!!photoBusy} className="underline">Retry</button></p>}
   </div>
  </section>
  <div className="flex gap-2 rounded-xl border border-line bg-panel p-3 text-sm text-subtle"><ShieldCheck size={19} className="shrink-0 text-brand"/><p>Private to your workspace. Your saved business details and social links are customer-facing facts that AI may share when asked. Never add passwords or private customer information.</p></div>
  {notice&&<p role="status" className="flex items-center gap-2 rounded-lg bg-emerald-500/10 p-3 text-sm text-emerald-600 dark:text-emerald-400"><Check size={18}/>{notice}</p>}
  {error&&<p role="alert" className="rounded-lg bg-rose-500/10 p-3 text-sm text-rose-500">{error}</p>}
  {loading?<p role="status" className="flex items-center gap-2 text-sm text-subtle"><LoaderCircle className="animate-spin" size={18}/> Loading profile…</p>:!loaded?<button type="button" onClick={()=>void load()} className={secondary}>Retry loading profile</button>:editing&&canEdit?
  <form onSubmit={save} className="space-y-5" aria-label="Edit business profile">
   <section className="space-y-4 rounded-2xl border border-line bg-panel p-4 sm:p-5"><h4 className="font-bold">Business details</h4><div className="grid gap-3 sm:grid-cols-2">{fields.map(([key,label,placeholder,max])=><label key={key} className="space-y-1 text-sm"><span>{label}{key==='display_name'?' *':''}</span><input className={control} type={key==='email'?'email':key==='phone'?'tel':'text'} placeholder={placeholder} required={key==='display_name'} maxLength={max} value={draft[key]} disabled={busy} onChange={e=>setDraft(p=>({...p,[key]:e.target.value}))}/></label>)}</div><label className="block space-y-1 text-sm"><span>About your business</span><textarea className={control+' min-h-28 resize-y'} maxLength={1000} rows={4} placeholder="Tell customers what your business does" value={draft.bio} disabled={busy} onChange={e=>setDraft(p=>({...p,bio:e.target.value}))}/></label></section>
   <section className="space-y-3 rounded-2xl border border-line bg-panel p-4 sm:p-5"><div><h4 className="font-bold">Website & social links</h4><p className="text-xs text-subtle">Paste the public page links customers may ask for. Leave unused fields blank.</p></div>{profilePlatforms.map(({key,label})=>{const Icon=icons[key];return <label key={key} className="block space-y-1 text-sm"><span className="flex items-center gap-2"><Icon size={16} className="text-brand"/>{label}</span><input className={control} inputMode="url" placeholder="https://…" maxLength={500} value={draft[key]} disabled={busy} onChange={e=>setDraft(p=>({...p,[key]:e.target.value}))}/></label>})}</section>
   <div className="flex flex-wrap justify-end gap-2"><button type="button" className={secondary} disabled={busy} onClick={()=>{setEditing(false);setDraft(saved);setError('')}}>Cancel</button><button type="submit" disabled={busy||!!photoBusy} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-5 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy?<LoaderCircle size={17} className="animate-spin"/>:<Check size={17}/>} Save profile</button></div>
  </form>:<><section className="rounded-2xl border border-line bg-panel p-4 sm:p-5"><h4 className="mb-3 font-bold">Contact & business details</h4>{details.some(d=>d.value)?<dl className="grid gap-4 sm:grid-cols-2">{details.filter(d=>d.value).map(({label,value,Icon})=><div key={label} className="flex min-w-0 items-start gap-2"><Icon size={17} className="mt-1 shrink-0 text-brand"/><div className="min-w-0"><dt className="text-xs text-subtle">{label}</dt><dd className="break-words text-sm">{value}</dd></div></div>)}</dl>:<p className="text-sm text-subtle">No contact details added yet.</p>}</section>
  <section className="rounded-2xl border border-line bg-panel p-4 sm:p-5"><h4 className="mb-3 font-bold">Website & social links</h4>{links.length?<div className="grid gap-2 sm:grid-cols-2">{links.map(({key,label,url})=>{const Icon=icons[key];return <a key={key} href={url} target="_blank" rel="noopener noreferrer" className="flex min-w-0 items-center gap-3 rounded-xl border border-line p-3 hover:border-brand"><Icon size={20} className="shrink-0 text-brand"/><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{label}</span><span className="block truncate text-xs text-subtle">{url}</span></span><ExternalLink size={16} className="shrink-0 text-subtle"/></a>})}</div>:<p className="text-sm text-subtle">No social links yet. {canEdit?'Edit profile to add them.':''}</p>}</section></>}
 </div>
}
