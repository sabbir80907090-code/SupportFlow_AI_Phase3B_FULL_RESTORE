'use client';

import {useEffect,useRef,useState} from 'react';
import {BookOpen,CheckCircle2,ChevronDown,FileText,Pencil,Plus,RefreshCw,Search,Trash2,Upload,X} from 'lucide-react';
import {getSupabase} from '@/lib/supabase';

type Article={id:string;title:string;content:string;updated_at:string;category:string;source_filename:string|null};
const categories=['General','FAQ','Policies','Business Information','Shipping','Products','Other'];
const columns='id,title,content,updated_at,category,source_filename';
const field='w-full min-h-11 rounded-xl border border-line bg-canvas px-3 py-2.5 text-base text-ink outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 sm:text-sm';
const outline='inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-3 py-2 text-sm font-semibold text-ink hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50';
const primary='inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50';

export function KnowledgeBase({businessId,role}:{businessId:string;role:string}){
 const [articles,setArticles]=useState<Article[]>([]);
 const [loading,setLoading]=useState(true),[loadError,setLoadError]=useState(''),[refresh,setRefresh]=useState(0);
 const [title,setTitle]=useState(''),[content,setContent]=useState(''),[edit,setEdit]=useState<string|null>(null);
 const [category,setCategory]=useState('General'),[filter,setFilter]=useState('All'),[search,setSearch]=useState('');
 const [sourceFile,setSourceFile]=useState<string|null>(null),[busy,setBusy]=useState(false),[importing,setImporting]=useState(false);
 const [formError,setFormError]=useState(''),[importNote,setImportNote]=useState('');
 const [message,setMessage]=useState(''),[actionError,setActionError]=useState('');
 const [expanded,setExpanded]=useState<string[]>([]);
 const lock=useRef(false), fileInput=useRef<HTMLInputElement>(null), formRef=useRef<HTMLFormElement>(null), titleInput=useRef<HTMLInputElement>(null);
 const canEdit=role==='owner'||role==='admin';
 useEffect(()=>{
  let live=true;
  setLoading(true);setLoadError('');
  const sb=getSupabase();
  if(!sb){setLoadError('Knowledge base is unavailable. Reload and sign in again.');setLoading(false);return;}
  sb.from('knowledge_articles').select(columns).eq('business_id',businessId).order('updated_at',{ascending:false}).then(({data,error})=>{
   if(!live)return;
   if(error)setLoadError('Could not load your articles. Please try again.');
   else setArticles(data??[]);
   setLoading(false);
  });
  return()=>{live=false};
 },[businessId,refresh]);

 function focusForm(){
  formRef.current?.scrollIntoView({block:'start'});
  titleInput.current?.focus({preventScroll:true});
 }
 function editArticle(article:Article){
  if(!canEdit||busy||importing)return;
  setEdit(article.id);setTitle(article.title);setContent(article.content);
  setCategory(article.category);setSourceFile(article.source_filename);
  setFormError('');setImportNote('');setMessage('');setActionError('');
  focusForm();
 }
 function resetForm(){
  setEdit(null);setTitle('');setContent('');setCategory('General');
  setSourceFile(null);setFormError('');setImportNote('');
 }
 function cancelEdit(){
  if(lock.current||importing)return;
  resetForm();focusForm();
 }
 async function save(e:React.FormEvent){
  e.preventDefault();
  const sb=getSupabase();
  if(!sb||!canEdit||busy||lock.current||importing||loading)return;
  if(!title.trim()||!content.trim()){setFormError('Enter a title and some content before saving.');return;}
  lock.current=true;setBusy(true);setFormError('');
  try{
   const values={title:title.trim(),content:content.trim(),category,source_filename:sourceFile,updated_at:new Date().toISOString()};
   const {data,error}=await (edit?sb.from('knowledge_articles').update(values).eq('business_id',businessId).eq('id',edit):sb.from('knowledge_articles').insert({...values,business_id:businessId})).select(columns).single();
   if(error)throw error;
   if(!data)throw new Error('The article could not be saved. Try again.');
   setArticles(a=>[data,...a.filter(x=>x.id!==data.id)]);
   setMessage(edit?'Article updated.':'Article added to your knowledge base.');
   setSearch('');setFilter('All');resetForm();
  }catch(e){setFormError(e instanceof Error?e.message:typeof e==='object'&&e&&'message' in e?String(e.message):'Unable to save the article. Please try again.');}
  finally{lock.current=false;setBusy(false);}
 }
 async function remove(id:string){
  const sb=getSupabase();
  if(!sb||!canEdit||busy||lock.current||!confirm('Delete this article? It will no longer be available to AI replies.'))return;
  lock.current=true;setBusy(true);setActionError('');setMessage('');
  try{
   const {error}=await sb.from('knowledge_articles').delete().eq('business_id',businessId).eq('id',id);
   if(error)throw error;
   setArticles(a=>a.filter(x=>x.id!==id));setExpanded(a=>a.filter(x=>x!==id));if(edit===id)resetForm();setMessage('Article deleted.');
  }catch{setActionError('Could not delete the article. Please try again.');}
  finally{lock.current=false;setBusy(false);}
 }
 async function importText(file:File){
  if(!canEdit||busy||importing)return;
  setFormError('');setImportNote('');
  if(file.size>1048576){setFormError('Choose a TXT file under 1 MB.');return;}
  if(!/\.txt$/i.test(file.name)){setFormError('Choose a .txt file.');return;}
  setImporting(true);
  try{
   const text=await file.text();
   if(!text.trim()){setFormError('This file is empty. Choose another file.');return;}
   setTitle(file.name.replace(/\.txt$/i,'').slice(0,160));setContent(text.slice(0,12000));setSourceFile(file.name);
   setImportNote(text.length>12000?'Imported the first 12,000 characters. Review imported text before saving.':'Review imported text before saving.');
  }catch{setFormError('Could not read the file. Please try again.');}
  finally{setImporting(false);}
 }
 const query=search.trim().toLowerCase();
 const visible=articles.filter(a=>(filter==='All'||a.category===filter)&&`${a.title} ${a.content} ${a.category} ${a.source_filename??''}`.toLowerCase().includes(query));
 const filtered=!!query||filter!=='All';
 const clearFilters=()=>{setSearch('');setFilter('All');};

 return <div className="min-w-0 space-y-4">
  <section className="rounded-2xl border border-line bg-panel p-4 sm:p-6">
   <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
    <div className="flex min-w-0 items-start gap-3">
     <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand"><BookOpen size={22} aria-hidden="true"/></span>
     <div className="min-w-0"><h2 className="text-lg font-bold text-ink sm:text-xl">Knowledge base</h2><p className="mt-1 text-sm leading-relaxed text-subtle">Teach AI about your business, products, delivery and policies.</p></div>
    </div>
   </div>
   {canEdit&&<form id="knowledge-article-form" ref={formRef} onSubmit={save} aria-labelledby="knowledge-form-heading" aria-busy={busy||importing} className="mt-5 scroll-mt-24 space-y-4 border-t border-line pt-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
     <div><h3 id="knowledge-form-heading" className="font-bold text-ink">{edit?'Edit knowledge':'Add new knowledge'}</h3><p className="mt-1 text-xs leading-5 text-subtle">Write the information AI should use in customer replies.</p></div>
     {!edit&&<div className="flex min-w-0 flex-col items-start gap-1 sm:items-end">
      <input ref={fileInput} type="file" accept=".txt,text/plain" className="hidden" onChange={e=>{const f=e.target.files?.[0];if(f)void importText(f);e.target.value=''}}/>
      <button type="button" className={outline} disabled={busy||importing||loading} onClick={()=>fileInput.current?.click()}><Upload size={16} aria-hidden="true"/>{importing?'Reading…':'Import TXT'}</button><span className="text-xs text-subtle">Optional · up to 1 MB</span>
     </div>}
    </div>
    {formError&&<p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-500">{formError}</p>}
    {importNote&&<p role="status" className="rounded-xl bg-brand/10 p-3 text-sm text-ink">{importNote}</p>}
    <fieldset disabled={busy||importing||loading} className="min-w-0 space-y-4">
     <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <label className="block min-w-0 space-y-1.5 text-sm font-semibold text-ink">Article title<input ref={titleInput} className={field} required maxLength={160} placeholder="e.g. Delivery charges" value={title} onChange={e=>setTitle(e.target.value)}/></label>
      <label className="block min-w-0 space-y-1.5 text-sm font-semibold text-ink">Category<select className={field} value={category} onChange={e=>setCategory(e.target.value)}>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
     </div>
     <label className="block space-y-1.5 text-sm font-semibold text-ink">What should AI know?<textarea className={field+' min-h-[9rem] resize-y'} rows={5} required maxLength={12000} value={content} onChange={e=>setContent(e.target.value)} placeholder="e.g. Delivery inside Dhaka costs 80 taka. Outside Dhaka costs 120 taka."/><span className="block text-right text-xs font-normal text-subtle">{content.length.toLocaleString()} / 12,000 characters</span></label>
    </fieldset>
    {sourceFile&&<p className="break-all text-xs text-subtle">Source document: {sourceFile}</p>}
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
     <p className="max-w-sm text-xs leading-5 text-subtle">Use clear business facts. Never include passwords, API keys or private customer data.</p>
     <div className="flex flex-wrap gap-2 sm:shrink-0">
      {edit&&<button type="button" disabled={busy||importing} className={outline+' flex-1 sm:flex-none'} onClick={cancelEdit}>Cancel edit</button>}
      <button type="submit" disabled={busy||importing||loading||!title.trim()||!content.trim()} className={primary+' flex-1 sm:flex-none'}>{!edit&&<Plus size={18} aria-hidden="true"/>}{busy?'Saving…':edit?'Save changes':'Add article'}</button>
     </div>
    </div>
   </form>}
   {!canEdit&&<p className="mt-3 text-xs text-subtle">You can read articles. Owners and admins can add or edit them.</p>}
  </section>

  {message&&<p role="status" className="flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-sm text-ink"><CheckCircle2 size={18} className="shrink-0 text-emerald-500" aria-hidden="true"/>{message}</p>}
  {actionError&&<p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-500">{actionError}</p>}
  <section aria-label="Articles" className="space-y-3">
   <div className="flex flex-wrap items-center justify-between gap-2">
    <h3 className="font-bold text-ink">Your articles <span className="ml-1 rounded-full bg-panel px-2 py-1 text-xs font-semibold text-subtle">{articles.length}</span></h3>
    <button type="button" disabled={loading||busy} onClick={()=>setRefresh(n=>n+1)} className={outline} aria-label="Refresh articles"><RefreshCw size={16} aria-hidden="true"/><span>Refresh</span></button>
   </div>
   <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,14rem)]">
    <label className="flex min-h-11 min-w-0 items-center gap-2 rounded-xl border border-line bg-panel px-3 focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/20">
     <Search size={18} className="shrink-0 text-subtle" aria-hidden="true"/>
     <input aria-label="Search articles" placeholder="Search articles" value={search} onChange={e=>setSearch(e.target.value)} className="min-w-0 flex-1 bg-transparent py-2.5 text-base text-ink outline-none placeholder:text-subtle sm:text-sm"/>
     {search&&<button aria-label="Clear search" type="button" onClick={()=>setSearch('')} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-subtle hover:text-ink"><X size={17}/></button>}
    </label>
    <select aria-label="Filter articles by category" className={field} value={filter} onChange={e=>setFilter(e.target.value)}><option value="All">All categories</option>{categories.map(c=><option key={c}>{c}</option>)}</select>
   </div>
   {!loading&&!loadError&&<div className="flex items-center justify-between gap-2 text-xs text-subtle"><span role="status">{visible.length} {visible.length===1?'article':'articles'}{filtered?` of ${articles.length}`:''}</span>{filtered&&<button type="button" onClick={clearFilters} className="min-h-11 px-2 font-semibold text-brand">Clear filters</button>}</div>}
   {loading&&<p role="status" className="rounded-xl border border-line bg-panel p-6 text-center text-sm text-subtle">Loading articles…</p>}
   {loadError&&<div role="alert" className="rounded-xl border border-rose-500/30 bg-panel p-5"><p className="text-sm text-ink">{loadError}</p><button type="button" className={outline+' mt-3'} onClick={()=>setRefresh(n=>n+1)}><RefreshCw size={16}/>Try again</button></div>}
   {!loading&&!loadError&&visible.length>0&&<div className="grid min-w-0 gap-3 xl:grid-cols-2">{visible.map(a=>{
    const isExpanded=expanded.includes(a.id);
    return <article key={a.id} className="flex min-w-0 flex-col rounded-2xl border border-line bg-panel p-4 sm:p-5">
     <div className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-canvas text-brand"><FileText size={19} aria-hidden="true"/></span>
      <div className="min-w-0 flex-1"><h4 className="break-words font-bold text-ink">{a.title}</h4><div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-subtle"><span className="rounded-md bg-brand/10 px-2 py-1 font-semibold text-brand">{a.category}</span>{a.updated_at&&<time dateTime={a.updated_at}>Updated {new Date(a.updated_at).toLocaleDateString()}</time>}</div></div>
     </div>
     <p className={`mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-subtle ${isExpanded?'':'line-clamp-3'}`}>{a.content}</p>
     {a.source_filename&&<p className="mt-2 break-all text-xs text-subtle">Source: {a.source_filename}</p>}
     <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
      <button type="button" aria-expanded={isExpanded} onClick={()=>setExpanded(ids=>isExpanded?ids.filter(id=>id!==a.id):[...ids,a.id])} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand">{isExpanded?'Show less':'Read article'}<ChevronDown size={16} className={isExpanded?'rotate-180':''} aria-hidden="true"/></button>
      {canEdit&&<div className="flex items-center gap-2"><button disabled={busy||importing||loading} onClick={()=>editArticle(a)} className={outline} aria-label={`Edit ${a.title}`}><Pencil size={15} aria-hidden="true"/>Edit</button><button disabled={busy} className="grid h-11 w-11 place-items-center rounded-xl border border-line text-rose-500 hover:bg-rose-500/10 disabled:opacity-50" aria-label={`Delete ${a.title}`} onClick={()=>void remove(a.id)}><Trash2 size={17}/></button></div>}
     </div>
    </article>;
   })}</div>}
   {!loading&&!loadError&&visible.length===0&&<div className="grid justify-items-center gap-3 rounded-2xl border border-dashed border-line bg-panel p-8 text-center">
    <BookOpen size={30} className="text-brand" aria-hidden="true"/><p className="font-semibold text-ink">{filtered?'No matching articles':'No articles yet'}</p>
    <p className="max-w-sm text-sm text-subtle">{filtered?'Try another keyword or choose a different category.':'Add FAQs, delivery fees or product details to help AI answer customers accurately.'}</p>
    {filtered?<button type="button" className={outline} onClick={clearFilters}>Clear filters</button>:canEdit&&<button type="button" className={primary} onClick={focusForm}><Plus size={18}/>Add first article</button>}
   </div>}
  </section>

 </div>;
}
