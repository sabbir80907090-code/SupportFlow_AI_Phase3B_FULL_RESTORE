'use client';
import {useCallback,useEffect,useId,useRef,useState} from 'react';
import {Trash2,Loader2,Plus,Download,RefreshCw,Package,Search,Pencil,X,SlidersHorizontal,MoreHorizontal,CheckCircle2,Info} from 'lucide-react';
import {createPortal} from 'react-dom';
import {ProductUrlImport} from '@/components/product-url-import';
import {WebsiteAutoSync} from '@/components/website-auto-sync';
import {getSupabase} from '@/lib/supabase';
import type {ImportSummary} from '@/lib/product-batch-import';

type Product={id:string;name:string;description:string|null;sku:string|null;category:string|null;price:number;currency:string;stock_quantity:number|null;is_active:boolean;image_path:string|null};
const field='w-full min-w-0 min-h-11 rounded-xl border border-line bg-canvas px-3 py-2.5 text-base text-ink outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 sm:text-sm';
const empty={name:'',description:'',sku:'',category:'',price:'',currency:'BDT',stock_quantity:'',is_active:true};
export function ProductManagement({businessId,role,stockAttentionKey=0}:{businessId:string;role:string;stockAttentionKey?:number}){
 return <ProductManagementWorkspace key={businessId} businessId={businessId} role={role} stockAttentionKey={stockAttentionKey}/>;
}
function ProductManagementWorkspace({businessId,role,stockAttentionKey}:{businessId:string;role:string;stockAttentionKey:number}){
 const canEdit=role==='owner'||role==='admin';
 const [selectedIds,setSelectedIds]=useState<Set<string>>(()=>new Set());
 const [selecting,setSelecting]=useState(false);
 const [listMenuOpen,setListMenuOpen]=useState(false);
 const listMenuTrigger=useRef<HTMLButtonElement>(null);
 const listMenuPanel=useRef<HTMLDivElement>(null);
 const listMenuId=useId();
 const closeListMenu=useCallback((restoreFocus=false)=>{setListMenuOpen(false);if(restoreFocus&&listMenuTrigger.current?.isConnected)listMenuTrigger.current.focus({preventScroll:true});},[]);
 useEffect(()=>{
  if(!listMenuOpen)return;
  listMenuPanel.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({preventScroll:true});
  const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!listMenuPanel.current?.contains(e.target)&&!listMenuTrigger.current?.contains(e.target))closeListMenu();};
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();closeListMenu(true);}};
  window.addEventListener('pointerdown',outside,true);window.addEventListener('keydown',key);
  return ()=>{window.removeEventListener('pointerdown',outside,true);window.removeEventListener('keydown',key);};
 },[listMenuOpen,closeListMenu]);

 const deleteLock=useRef(false);
 const [deletePending,setDeletePending]=useState<Product[]|null>(null);
 const deleteDialogRef=useRef<HTMLDialogElement>(null);
 const cancelDeleteRef=useRef<HTMLButtonElement>(null);
 const deleteReturnFocus=useRef<HTMLElement|null>(null);
 const refreshButtonRef=useRef<HTMLButtonElement>(null);
 const [rowMenu,setRowMenu]=useState<{id:string;left:number;top:number}|null>(null);
 const rowMenuTrigger=useRef<HTMLButtonElement|null>(null);
 const rowMenuPanel=useRef<HTMLDivElement>(null);
 const rowMenuId=useId();
 const deleteTitleId=useId(),deleteDescriptionId=useId();
 const deleteDialogOpen=canEdit&&deletePending!==null;
 useEffect(()=>{
  const dialog=deleteDialogRef.current;
  if(!deleteDialogOpen||!dialog)return;
  const previous=deleteReturnFocus.current??(document.activeElement instanceof HTMLElement?document.activeElement:null);
  const overflow=document.body.style.overflow;
  if(!dialog.open)dialog.showModal();
  document.body.style.overflow='hidden';
  cancelDeleteRef.current?.focus();
  return()=>{if(dialog.open)dialog.close();document.body.style.overflow=overflow;if(previous?.isConnected&&!previous.matches(':disabled'))previous.focus({preventScroll:true});else refreshButtonRef.current?.focus({preventScroll:true});deleteReturnFocus.current=null;};
 },[deleteDialogOpen]);
 useEffect(()=>{if(!canEdit)setDeletePending(null);},[canEdit]);
 function closeDeleteDialog(){if(!deleteLock.current)setDeletePending(null);}
 const closeRowMenu=useCallback((restoreFocus=false)=>{setRowMenu(null);if(restoreFocus&&rowMenuTrigger.current?.isConnected)rowMenuTrigger.current.focus({preventScroll:true});},[]);
 function rowMenuPosition(trigger:HTMLButtonElement){
  const rect=trigger.getBoundingClientRect(),width=Math.min(176,window.innerWidth-16),height=58;
  const left=Math.max(8,Math.min(rect.right-width,window.innerWidth-width-8));
  const top=rect.bottom+height+8<=window.innerHeight?rect.bottom+4:Math.max(8,rect.top-height-4);
  return {left,top};
 }
 const rowMenuIdOpen=rowMenu?.id;
 useEffect(()=>{
  if(!rowMenuIdOpen)return;
  rowMenuPanel.current?.querySelector('button')?.focus({preventScroll:true});
  const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!rowMenuPanel.current?.contains(e.target)&&!rowMenuTrigger.current?.contains(e.target))closeRowMenu();};
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();closeRowMenu(true);}};
  const onScroll=()=>{
   const trigger=rowMenuTrigger.current;
   if(!trigger?.isConnected){closeRowMenu();return;}
   const rect=trigger.getBoundingClientRect(),list=trigger.closest('.product-list')?.getBoundingClientRect();
   if(rect.bottom<=0||rect.top>=window.innerHeight||rect.right<=0||rect.left>=window.innerWidth||list&&(rect.right<=list.left||rect.left>=list.right||rect.bottom<=list.top||rect.top>=list.bottom)){closeRowMenu();return;}
   const pos=rowMenuPosition(trigger);
   setRowMenu(old=>old&&old.id===rowMenuIdOpen&&(old.left!==pos.left||old.top!==pos.top)?{...old,...pos}:old);
  };
  window.addEventListener('pointerdown',outside,true);window.addEventListener('keydown',key);window.addEventListener('scroll',onScroll,true);window.addEventListener('resize',onScroll);
  return ()=>{window.removeEventListener('pointerdown',outside,true);window.removeEventListener('keydown',key);window.removeEventListener('scroll',onScroll,true);window.removeEventListener('resize',onScroll);};
 },[rowMenuIdOpen,closeRowMenu]);
 function toggleRowMenu(p:Product,trigger:HTMLButtonElement){
  if(!canEdit||busy||loading)return;
  if(rowMenu?.id===p.id){closeRowMenu(true);return;}
  cancelPress();closeListMenu();rowMenuTrigger.current=trigger;
  setRowMenu({id:p.id,...rowMenuPosition(trigger)});
 }
 const press=useRef<{timer:ReturnType<typeof setTimeout>;pointerId:number;x:number;y:number}|null>(null);
 const suppressClick=useRef<string|null>(null);
 const cancelPress=useCallback(()=>{if(press.current){clearTimeout(press.current.timer);press.current=null;}},[]);
 useEffect(()=>{
  window.addEventListener('scroll',cancelPress,true);
  window.addEventListener('blur',cancelPress);
  return ()=>{cancelPress();window.removeEventListener('scroll',cancelPress,true);window.removeEventListener('blur',cancelPress);};
 },[cancelPress]);
 const [items,setItems]=useState<Product[]>([]);
 const [form,setForm]=useState({...empty});
 const [editing,setEditing]=useState<string|null>(null);
 const [showForm,setShowForm]=useState(false);
 const [activeTool,setActiveTool]=useState<'import'|'sync'|null>(null);
 const [importVersion,setImportVersion]=useState(0);
 const importButtonRef=useRef<HTMLButtonElement>(null);
 const [busy,setBusy]=useState(false);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const [importNotice,setImportNotice]=useState('');
 const [search,setSearch]=useState('');
 const [filtersOpen,setFiltersOpen]=useState(false);
 const [category,setCategory]=useState('all'),[status,setStatus]=useState('all'),[sort,setSort]=useState('newest');
 const formRef=useRef<HTMLFormElement>(null);
 const [notice,setNotice]=useState('');
 const [importToast,setImportToast]=useState<ImportSummary|null>(null);
 useEffect(()=>{if(!importToast)return;const timer=setTimeout(()=>setImportToast(null),10000);return()=>clearTimeout(timer);},[importToast]);
 useEffect(()=>{if(showForm){formRef.current?.scrollIntoView({block:'start',behavior:'smooth'});formRef.current?.querySelector<HTMLInputElement>('input')?.focus({preventScroll:true});}},[showForm,editing]);
 const [photo,setPhoto]=useState<File|null>(null);
 const [preview,setPreview]=useState('');
 const [removePhoto,setRemovePhoto]=useState(false);
 const [imageUrls,setImageUrls]=useState<Record<string,string>>({});
 const refresh=useCallback(async()=>{const db=getSupabase();if(!db){setError('Sign in required');setLoading(false);return;}setLoading(true);const {data,error}=await db.from('business_products').select('id,name,description,sku,category,price,currency,stock_quantity,is_active,image_path').eq('business_id',businessId).order('created_at',{ascending:false}).limit(500);if(error)setError(error.message);else{setItems(data??[]);setError('');const paths=(data??[]).filter(p=>p.image_path).map(p=>p.image_path as string);if(paths.length){const signed=await db.storage.from('business-product-images').createSignedUrls(paths,3600);if(signed.data){const map:Record<string,string>={};signed.data.forEach((entry,i)=>{if(entry.signedUrl)map[paths[i]]=entry.signedUrl});setImageUrls(map)}}else setImageUrls({});}setLoading(false)},[businessId]);
 useEffect(()=>{void refresh()},[refresh]);
 function change<K extends keyof typeof empty>(key:K,value:(typeof empty)[K]){setForm(old=>({...old,[key]:value}))}
 function edit(p:Product){setActiveTool(null);setImportNotice('');setEditing(p.id);setForm({name:p.name,description:p.description??'',sku:p.sku??'',category:p.category??'',price:String(p.price),currency:p.currency,stock_quantity:p.stock_quantity===null?'':String(p.stock_quantity),is_active:p.is_active});setPhoto(null);setPreview('');setRemovePhoto(false);setShowForm(true)}
 function openAdd(){
  if(busy)return;
  if(showForm&&!editing){setShowForm(false);return;}
  setActiveTool(null);setImportNotice('');setForm({...empty});setEditing(null);setPhoto(null);setPreview('');setRemovePhoto(false);setShowForm(true);
 }
 function toggleTool(tool:'import'|'sync'){
  if(busy)return;
  setShowForm(false);setActiveTool(current=>current===tool?null:tool);
 }
 function cancelImport(){
  setActiveTool(null);setImportVersion(version=>version+1);
  requestAnimationFrame(()=>importButtonRef.current?.focus());
 }
 function finishImport(summary:ImportSummary){
  setImportToast(summary);
  if(summary.complete){
   setActiveTool(current=>current==='import'?null:current);setImportVersion(version=>version+1);
   requestAnimationFrame(()=>{if(document.activeElement===document.body)importButtonRef.current?.focus({preventScroll:true});});
  }
 }
 function clearSelection(restoreFocus=false){setSelectedIds(new Set());setSelecting(false);closeListMenu(restoreFocus);}
 async function save(e:React.FormEvent){e.preventDefault();if(!canEdit||busy)return;const db=getSupabase();if(!db)return;const price=Number(form.price),stock=form.stock_quantity.trim()===''?null:Number(form.stock_quantity);if(!form.name.trim()||!form.price.trim()||!Number.isFinite(price)||price<0||(stock!==null&&(!Number.isInteger(stock)||stock<0||stock>2147483647))){setError('Enter a valid name, price and stock quantity');return}setBusy(true);setError('');let imagePath:string|null=editing?(items.find(p=>p.id===editing)?.image_path??null):null;let uploadedPath:string|null=null;if(removePhoto)imagePath=null;if(photo){if(!['image/jpeg','image/png','image/webp'].includes(photo.type)||photo.size>5242880){setError('Select a JPG, PNG or WebP image under 5 MB');setBusy(false);return}const extension=photo.type==='image/png'?'png':photo.type==='image/webp'?'webp':'jpg';uploadedPath=businessId+'/'+crypto.randomUUID()+'.'+extension;const upload=await db.storage.from('business-product-images').upload(uploadedPath,photo,{contentType:photo.type,upsert:false});if(upload.error){setError(upload.error.message);setBusy(false);return}imagePath=uploadedPath;}const payload={image_path:imagePath,name:form.name.trim(),description:form.description.trim()||null,sku:form.sku.trim()||null,category:form.category.trim()||null,price,currency:form.currency.trim().toUpperCase(),stock_quantity:stock,is_active:form.is_active};const result=editing?await db.from('business_products').update(payload).eq('id',editing).eq('business_id',businessId):await db.from('business_products').insert({...payload,business_id:businessId});if(result.error){setError(result.error.message);if(uploadedPath)await db.storage.from('business-product-images').remove([uploadedPath]);}else{const previous=editing?items.find(p=>p.id===editing)?.image_path:null;if(previous&&previous!==imagePath)await db.storage.from('business-product-images').remove([previous]);setPhoto(null);setPreview('');setRemovePhoto(false);setShowForm(false);setEditing(null);setForm({...empty});await refresh();setNotice('Product saved.')}setBusy(false)}
 async function removeProducts(products:Product[]){
  if(!canEdit||busy||loading||deleteLock.current||!products.length)return;
  const db=getSupabase();if(!db){setError('Sign in required');setDeletePending(null);return;}
  deleteLock.current=true;setBusy(true);setError('');setNotice('');
  const deletedIds=new Set<string>();let failure='',cleanupWarning=false;
  try{
   for(let i=0;i<products.length;i+=50){
    const ids=products.slice(i,i+50).map(p=>p.id);
    const result=await db.from('business_products').delete().eq('business_id',businessId).in('id',ids).select('id,image_path');
    if(result.error){failure=result.error.message;break;}
    const deleted=result.data??[];
    deleted.forEach(p=>deletedIds.add(p.id));
    const paths=Array.from(new Set(deleted.map(p=>p.image_path).filter((p):p is string=>typeof p==='string'&&p.startsWith(businessId+'/'))));
    if(paths.length){
     try{
      const remaining=await db.from('business_products').select('image_path').eq('business_id',businessId).in('image_path',paths);
      if(remaining.error)cleanupWarning=true;
      else{
       const used=new Set((remaining.data??[]).map(p=>p.image_path));
       const unused=paths.filter(p=>!used.has(p));
       if(unused.length){const cleanup=await db.storage.from('business-product-images').remove(unused);if(cleanup.error)cleanupWarning=true;}
      }
     }catch{cleanupWarning=true;}
    }
    if(deleted.length!==ids.length){failure='Some products could not be deleted. Check permissions or refresh and try again.';break;}
   }
  }catch(e){failure=e instanceof Error?e.message:'Product deletion failed.';}
  finally{
   setItems(old=>old.filter(p=>!deletedIds.has(p.id)));
   setSelectedIds(old=>new Set([...old].filter(id=>!deletedIds.has(id))));
   if(selectedIds.size&&[...selectedIds].every(id=>deletedIds.has(id)))setSelecting(false);
   if(editing&&deletedIds.has(editing)){setEditing(null);setShowForm(false);setForm({...empty});setPhoto(null);setPreview('');setRemovePhoto(false);}
   try{await refresh();}catch{setLoading(false);failure=failure||'Could not refresh the catalogue.';}
   if(deletedIds.size)setNotice(`${deletedIds.size} product(s) deleted.${cleanupWarning?' Some images could not be cleaned up.':''}`);
   if(failure)setError(failure);
   deleteLock.current=false;setBusy(false);setDeletePending(null);
  }
 }
 const categories=Array.from(new Set(items.map(p=>p.category?.trim()).filter((value):value is string=>!!value))).sort((a,b)=>a.localeCompare(b));
 useEffect(()=>{if(stockAttentionKey){setSearch('');setCategory('all');setStatus('attention');setSort('stock');setFiltersOpen(true);}},[stockAttentionKey]);
 const visible=items.filter(p=>(p.name+' '+(p.sku??'')+' '+(p.category??'')).toLowerCase().includes(search.trim().toLowerCase())&&(category==='all'||p.category?.trim()===category)&&(status==='all'||(status==='active'&&p.is_active)||(status==='inactive'&&!p.is_active)||(status==='out'&&p.stock_quantity===0)||(status==='unknown'&&p.stock_quantity===null)||(status==='low'&&p.stock_quantity!==null&&p.stock_quantity>0&&p.stock_quantity<=5)||(status==='attention'&&p.is_active&&p.stock_quantity!==null&&p.stock_quantity<=5))).sort((a,b)=>sort==='name'?a.name.localeCompare(b.name):sort==='stock'?(a.stock_quantity??Infinity)-(b.stock_quantity??Infinity):0);
 const hasFilters=!!search||category!=='all'||status!=='all'||sort!=='newest';
 const selected=visible.filter(p=>selectedIds.has(p.id));
 const selectionMode=canEdit&&selecting;
 const menuProduct=rowMenu?visible.find(p=>p.id===rowMenu.id):undefined;
 useEffect(()=>{if(busy||loading||!canEdit){cancelPress();closeRowMenu();closeListMenu();}},[busy,loading,canEdit,cancelPress,closeRowMenu,closeListMenu]);
 useEffect(()=>{cancelPress();closeRowMenu();closeListMenu();},[search,category,status,sort,items,cancelPress,closeRowMenu,closeListMenu]);
 function isControl(target:EventTarget|null){return target instanceof Element&&!!target.closest('button,input,label,a,select,textarea');}
 function startPress(e:React.PointerEvent<HTMLTableRowElement>,id:string){
  cancelPress();suppressClick.current=null;
  if(!canEdit||busy||loading||selectionMode||!e.isPrimary||e.button!==0||isControl(e.target))return;
  const timer=setTimeout(()=>{
   press.current=null;suppressClick.current=id;
   setSelecting(true);setSelectedIds(new Set([id]));
  },500);
  press.current={timer,pointerId:e.pointerId,x:e.clientX,y:e.clientY};
 }
 function movePress(e:React.PointerEvent<HTMLTableRowElement>){
  const p=press.current;if(p&&p.pointerId===e.pointerId&&Math.hypot(e.clientX-p.x,e.clientY-p.y)>10)cancelPress();
 }
 function clickRow(e:React.MouseEvent<HTMLTableRowElement>,id:string){
  if(isControl(e.target))return;
  if(suppressClick.current===id){suppressClick.current=null;return;}
  if(selectionMode&&!busy&&!loading)toggleProduct(id);
 }
 useEffect(()=>{setSelectedIds(new Set());setSelecting(false);},[search,category,status,canEdit]);
 useEffect(()=>{setSelectedIds(old=>new Set([...old].filter(id=>items.some(p=>p.id===id))));},[items]);
 function toggleProduct(id:string){setSelecting(true);setSelectedIds(old=>{const next=new Set(old);if(next.has(id))next.delete(id);else next.add(id);return next;});}
 function selectAllShown(){if(!canEdit||busy||loading||!visible.length)return;cancelPress();setSelecting(true);setSelectedIds(new Set(visible.map(p=>p.id)));closeListMenu(true);}
 function selectManually(){if(!canEdit||busy||loading||!visible.length)return;cancelPress();setSelecting(true);setSelectedIds(new Set());closeListMenu(true);}
 function confirmSelectedDelete(){if(canEdit&&!busy&&!loading&&selected.length){cancelPress();deleteReturnFocus.current=listMenuTrigger.current;closeListMenu();setDeletePending([...selected]);}}
 return <div className="product-catalogue flex min-h-0 min-w-0 flex-1 flex-col gap-3">
 <dialog ref={deleteDialogRef} aria-labelledby={deleteTitleId} aria-describedby={deleteDescriptionId} onCancel={e=>{e.preventDefault();closeDeleteDialog();}} className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md max-h-[85dvh] overflow-y-auto rounded-2xl border border-line bg-panel p-5 text-ink shadow-2xl backdrop:bg-black/70 sm:p-6">
  {deletePending&&<div className="space-y-4">
   <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-rose-500/15 text-rose-500"><Trash2 size={26} aria-hidden="true"/></div>
   <h2 id={deleteTitleId} className="text-center text-xl font-bold">{deletePending.length===1?'Delete product?':'Delete products?'}</h2>
   <div id={deleteDescriptionId} className="space-y-2 text-center text-sm text-subtle">
    <p className="break-words">{deletePending.length===1?<>Are you sure you want to delete <strong className="text-ink">{deletePending[0].name}</strong>?</>:`Are you sure you want to delete ${deletePending.length} selected products?`}</p>
    <p className="font-medium text-rose-500">This action cannot be undone.</p><p>This only removes products from BartaCare. Website-synced products may reappear if auto sync is enabled.</p>
   </div>
   <div className="grid grid-cols-2 gap-3">
    <button ref={cancelDeleteRef} type="button" disabled={busy} onClick={closeDeleteDialog} className="min-h-11 rounded-xl border border-line px-3 py-2 text-sm font-semibold disabled:opacity-50">Cancel</button>
    <button type="button" disabled={busy||loading||!canEdit} onClick={()=>void removeProducts(deletePending)} className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-rose-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60">{busy?<><Loader2 size={16} className="animate-spin" aria-hidden="true"/>Deleting...</>:`Delete (${deletePending.length})`}</button>
   </div>
   {busy&&<p role="status" className="text-center text-xs text-subtle">Deleting selected products. Please wait.</p>}
  </div>}
 </dialog>
 {importToast&&createPortal(<div className="fixed left-1/2 top-4 z-[80] flex w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 items-start gap-3 rounded-xl border border-line bg-panel p-4 text-ink shadow-xl">
  <div role="status" aria-live="polite" aria-atomic="true" className="flex min-w-0 flex-1 items-start gap-3">
   {importToast.complete?<CheckCircle2 size={22} className="shrink-0 text-emerald-500" aria-hidden="true"/>:<Info size={22} className="shrink-0 text-brand" aria-hidden="true"/>}
   <div className="min-w-0"><p className="text-sm font-semibold">{importToast.title}</p><p className="mt-1 text-xs text-subtle">{importToast.detail||'Saved to your product catalogue.'}</p></div>
  </div>
  <button type="button" aria-label="Dismiss import notification" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-subtle hover:bg-canvas" onClick={()=>setImportToast(null)}><X size={18} aria-hidden="true"/></button>
 </div>,document.body)}
 <div className="product-catalogue-controls shrink-0 space-y-3">
 <section className="rounded-2xl border border-line bg-panel p-4 sm:p-5">
  <div className="flex items-start gap-3">
   <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand"><Package size={23} aria-hidden="true"/></span>
   <div className="min-w-0"><h2 className="text-lg font-bold text-ink sm:text-xl">Product catalogue</h2><p className="mt-1 text-sm text-subtle">Keep product prices, stock and photos ready for AI replies.</p></div>
  </div>
  {canEdit&&<div aria-label="Product actions" className={`mt-4 grid gap-2 ${role==='owner'?'grid-cols-3':'grid-cols-2'}`}>
   <button type="button" disabled={busy} aria-expanded={showForm} onClick={openAdd} className="flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-xl bg-brand px-2 py-2.5 text-center text-xs font-semibold text-white hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50 sm:flex-row sm:gap-2 sm:px-4 sm:text-sm"><Plus size={18} aria-hidden="true"/>Add product</button>
   {role==='owner'&&<button ref={importButtonRef} type="button" disabled={busy} aria-expanded={activeTool==='import'} onClick={()=>toggleTool('import')} className={`flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2.5 text-center text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50 sm:flex-row sm:gap-2 sm:px-4 sm:text-sm ${activeTool==='import'?'border-brand bg-brand/10 text-brand':'border-line text-ink hover:bg-canvas'}`}><Download size={18} aria-hidden="true"/>Import products</button>}
   <button type="button" disabled={busy} aria-expanded={activeTool==='sync'} onClick={()=>toggleTool('sync')} className={`flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2.5 text-center text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50 sm:flex-row sm:gap-2 sm:px-4 sm:text-sm ${activeTool==='sync'?'border-brand bg-brand/10 text-brand':'border-line text-ink hover:bg-canvas'}`}><RefreshCw size={18} aria-hidden="true"/>Auto sync</button>
  </div>}
  {!canEdit&&<p className="mt-2 text-xs text-subtle">Only owners and admins can edit products.</p>}
 </section>
 {role==='owner'&&<div hidden={activeTool!=='import'}><ProductUrlImport key={businessId+':'+importVersion} businessId={businessId} onSaved={refresh} onCancel={cancelImport} onFinished={finishImport}/></div>}
 {canEdit&&<div hidden={activeTool!=='sync'}><WebsiteAutoSync key={'sync-'+businessId} businessId={businessId} role={role} onSynced={refresh}/></div>}
 {notice&&<p role="status" className="rounded-xl border border-line bg-panel p-3 text-sm">{notice}</p>}
 {error&&<p role="alert" className="rounded-xl border border-rose-500 p-3 text-sm text-rose-500">{error}</p>}
 {showForm&&importNotice&&<p role="status" className="break-all rounded-xl border border-line p-3 text-sm text-subtle">{importNotice}</p>}
 {showForm&&canEdit&&<form ref={formRef} aria-label={editing?'Edit product':'Add product'} onSubmit={save} className="grid min-w-0 gap-4 scroll-mt-24 rounded-2xl border border-line bg-panel p-4 sm:grid-cols-2 sm:p-5"><div className="flex items-start justify-between gap-2 sm:col-span-2"><div><h3 className="text-lg font-bold text-ink">{editing?'Edit product':'Add product'}</h3><p className="mt-1 text-xs text-subtle">Name and price are required. Leave stock blank if unknown.</p></div><button type="button" aria-label="Close product form" disabled={busy} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line text-subtle" onClick={()=>{setShowForm(false);setImportNotice('');}}><X size={18}/></button></div><label className="space-y-1 text-sm font-semibold"><span>Product name <span className="text-rose-500">*</span></span><input className={field} required maxLength={160} placeholder="Product name" value={form.name} onChange={e=>change('name',e.target.value)}/></label><label className="space-y-1 text-sm font-semibold"><span>SKU (optional)</span><input className={field} maxLength={80} placeholder="SKU (optional)" value={form.sku} onChange={e=>change('sku',e.target.value)}/></label><label className="space-y-1 text-sm font-semibold"><span>Category (optional)</span><input className={field} maxLength={100} placeholder="Category" value={form.category} onChange={e=>change('category',e.target.value)}/></label><label className="space-y-1 text-sm font-semibold"><span>Price <span className="text-rose-500">*</span></span><input className={field} required type="number" min="0" step="0.01" placeholder="Price" value={form.price} onChange={e=>change('price',e.target.value)}/></label><label className="space-y-1 text-sm font-semibold"><span>Currency (e.g. BDT)</span><input className={field} required maxLength={3} minLength={3} placeholder="Currency (BDT)" value={form.currency} onChange={e=>change('currency',e.target.value)}/></label><label className="space-y-1 text-sm font-semibold"><span>Stock quantity (optional)</span><input className={field} type="number" min="0" step="1" placeholder="Blank = unknown" value={form.stock_quantity} onChange={e=>change('stock_quantity',e.target.value)}/></label><div className="sm:col-span-2 space-y-2"><label className="block text-sm font-semibold" htmlFor="product-photo">Product photo (JPG, PNG, WebP; max 5 MB)</label><input id="product-photo" className={field} type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{const file=e.target.files?.[0]??null;if(file&&(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>5242880)){setError('Select a JPG, PNG or WebP image under 5 MB');e.target.value='';return}setPhoto(file);setRemovePhoto(false);if(file){const reader=new FileReader();reader.onload=()=>setPreview(String(reader.result??''));reader.readAsDataURL(file)}else setPreview('')}}/>{(preview||(!removePhoto&&editing&&items.find(p=>p.id===editing)?.image_path&&imageUrls[items.find(p=>p.id===editing)!.image_path!]))&&<img alt="Product preview" src={preview||imageUrls[items.find(p=>p.id===editing)!.image_path!]} className="h-32 w-32 rounded-xl object-cover"/>}{(preview||(!removePhoto&&editing&&items.find(p=>p.id===editing)?.image_path))&&<button type="button" className="text-sm text-rose-500 underline" onClick={()=>{setPhoto(null);setPreview('');setRemovePhoto(true)}}>Remove photo</button>}</div><textarea aria-label="Product description" className={field+' sm:col-span-2'} maxLength={5000} rows={3} placeholder="Describe size, colour, model, warranty or other verified facts" value={form.description} onChange={e=>change('description',e.target.value)}/><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.is_active} onChange={e=>change('is_active',e.target.checked)}/>AI active — use this product in customer replies</label><div className="flex flex-wrap gap-2 sm:col-span-2"><button disabled={busy} className="min-h-11 flex-1 rounded-xl bg-brand px-5 py-3 font-semibold text-white disabled:opacity-50 sm:flex-none">{busy?'Saving...':'Save product'}</button><button type="button" disabled={busy} className="min-h-11 flex-1 rounded-xl border border-line px-5 py-3 text-sm sm:flex-none" onClick={()=>{setShowForm(false);setImportNotice('');}}>Cancel</button></div></form>}
 <div className="grid grid-cols-3 gap-2 sm:gap-3" aria-label="Catalogue status">
  {([{label:'All products',value:'all',count:items.length},{label:'AI active',value:'active',count:items.filter(x=>x.is_active).length},{label:'Out of stock',value:'out',count:items.filter(x=>x.stock_quantity===0).length}]).map(metric=><button key={metric.value} type="button" aria-pressed={status===metric.value} onClick={()=>setStatus(metric.value)} className={`min-w-0 rounded-xl border p-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand sm:p-4 ${status===metric.value?'border-brand bg-brand/10':'border-line bg-panel hover:bg-canvas'}`}><p className="text-xs font-medium leading-4 text-subtle">{metric.label}</p><p className="mt-1 text-xl font-bold tabular-nums text-ink sm:text-2xl">{loading?'…':metric.count}</p></button>)}
 </div>
 <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold text-ink">Your products <span className="ml-1 rounded-full bg-panel px-2 py-1 text-xs font-semibold text-subtle">{items.length}</span></h3><div className="flex flex-wrap items-center gap-2"><button ref={refreshButtonRef} type="button" disabled={busy||loading} onClick={()=>void refresh()} className="grid h-11 w-11 place-items-center rounded-xl border border-line text-subtle disabled:opacity-50" aria-label="Refresh products"><RefreshCw size={17} aria-hidden="true"/></button>
 {canEdit&&<div className="relative">
  <button ref={listMenuTrigger} type="button" aria-label="More product list actions" title="More product list actions" aria-expanded={listMenuOpen} aria-controls={listMenuId} disabled={busy||loading} className="grid h-11 w-11 place-items-center rounded-xl border border-line text-subtle hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50" onClick={()=>{if(listMenuOpen){closeListMenu(true);return;}cancelPress();closeRowMenu();setListMenuOpen(true);}}><MoreHorizontal size={20} aria-hidden="true"/></button>
  {listMenuOpen&&<div ref={listMenuPanel} id={listMenuId} role="group" aria-label="Product list actions" className="absolute right-0 top-full z-40 mt-1.5 w-56 max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-panel p-1.5 shadow-2xl">
   <button type="button" disabled={busy||loading||!visible.length} onClick={selectAllShown} className="flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-semibold text-ink hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50">Select all shown ({visible.length})</button>
   <button type="button" disabled={busy||loading||!visible.length} onClick={selectManually} className="flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-semibold text-ink hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50">Select manually</button>
   {selected.length>0&&<button type="button" disabled={busy||loading} onClick={confirmSelectedDelete} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm font-semibold text-rose-500 hover:bg-rose-500/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-500"><Trash2 size={16} aria-hidden="true"/>Delete selected ({selected.length})</button>}
   {selectionMode&&<button type="button" disabled={busy||loading} onClick={()=>clearSelection(true)} className="flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-semibold text-subtle hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand">Cancel selection</button>}
  </div>}
 </div>}
 </div></div>
 <div className="space-y-2 rounded-2xl border border-line bg-panel p-3 sm:p-4">
  <div className="flex min-w-0 gap-2">
   <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border border-line bg-canvas px-3 focus-within:border-brand"><Search size={18} className="shrink-0 text-subtle" aria-hidden="true"/><input aria-label="Search products" className="min-w-0 flex-1 bg-transparent py-2.5 text-base text-ink outline-none sm:text-sm" placeholder="Name, SKU or category" value={search} onChange={e=>setSearch(e.target.value)}/>{search&&<button type="button" aria-label="Clear product search" className="grid h-10 w-10 shrink-0 place-items-center text-subtle" onClick={()=>setSearch('')}><X size={16}/></button>}</label>
   <button type="button" aria-expanded={filtersOpen} aria-controls="product-advanced-filters" onClick={()=>setFiltersOpen(v=>!v)} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-line px-3 text-sm font-semibold text-ink hover:bg-canvas"><SlidersHorizontal size={16} aria-hidden="true"/>Filters{(category!=='all'||status!=='all'||sort!=='newest')&&<span className="h-2 w-2 rounded-full bg-brand" aria-hidden="true"/>}</button>
  </div>
  <div id="product-advanced-filters" hidden={!filtersOpen}>
   <div className="grid gap-2 sm:grid-cols-3"><label className="text-sm">Category<select className={field+' mt-1'} value={category} onChange={e=>setCategory(e.target.value)}><option value="all">All categories</option>{categories.map(c=><option key={c} value={c}>{c}</option>)}</select></label><label className="text-sm">Product status<select className={field+' mt-1'} value={status} onChange={e=>setStatus(e.target.value)}><option value="all">All products</option><option value="active">AI active</option><option value="inactive">AI inactive</option><option value="out">Out of stock</option><option value="low">Low stock (1–5)</option><option value="attention">Stock alerts (active, 0–5)</option><option value="unknown">Stock unknown</option></select></label><label className="text-sm">Sort by<select className={field+' mt-1'} value={sort} onChange={e=>setSort(e.target.value)}><option value="newest">Newest first</option><option value="name">Name A–Z</option><option value="stock">Lowest stock first</option></select></label></div>
  </div>
  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-subtle"><span aria-live="polite">{loading?'Loading catalogue…':`${visible.length} of ${items.length} products${items.length===500?' · latest 500 loaded':''}`}</span>{hasFilters&&<button type="button" className="min-h-10 px-2 font-semibold text-brand" onClick={()=>{setSearch('');setCategory('all');setStatus('all');setSort('newest');}}>Clear filters</button>}</div>
 </div>
 {selectionMode&&<div aria-label="Product selection" className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-panel p-3 sm:gap-3">
 <span className="text-sm font-semibold text-ink" aria-live="polite">{selected.length} selected</span>
 <button type="button" disabled={busy||loading} className="min-h-11 rounded-lg border border-line px-3 text-sm disabled:opacity-50" onClick={()=>clearSelection(true)}>Cancel selection</button>
 {selected.length>0&&<button type="button" disabled={busy||loading} className="ml-auto flex min-h-11 items-center justify-center gap-2 rounded-lg bg-rose-600 px-3 text-sm font-semibold text-white disabled:opacity-50" onClick={confirmSelectedDelete}><Trash2 size={15} aria-hidden="true"/>Delete selected ({selected.length})</button>}
 </div>}
 </div>
 <div className="product-list rounded-2xl border border-line bg-panel" role="region" aria-label="Scrollable product list" tabIndex={0}><table className="responsive-products w-full min-w-[650px] text-left text-sm"><thead><tr className="border-b border-line text-subtle"><th className="p-4">Product</th><th className="p-4">SKU / Category</th><th className="p-4">Price</th><th className="p-4">Stock</th><th className="p-4">Status</th>{canEdit&&<th className="p-4">Actions</th>}</tr></thead><tbody>{visible.map(p=><tr key={p.id} className={'border-b border-line '+(canEdit?'select-none cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ':'')+(selectionMode&&selectedIds.has(p.id)?'bg-violet-500/15 ':'')} tabIndex={canEdit?0:undefined} aria-selected={selectionMode?selectedIds.has(p.id):undefined} onPointerDown={e=>startPress(e,p.id)} onPointerMove={movePress} onPointerUp={cancelPress} onPointerCancel={cancelPress} onPointerLeave={cancelPress} onContextMenu={e=>{if(canEdit&&!isControl(e.target))e.preventDefault();}} onClick={e=>clickRow(e,p.id)} onKeyDown={e=>{if(e.target!==e.currentTarget||!canEdit||busy||loading)return;if(e.key===' '||e.key==='Enter'){e.preventDefault();if(!e.repeat)toggleProduct(p.id);}else if(e.key==='Escape'){clearSelection();}}}><td data-label="Product" className="p-4"><div className="flex items-center gap-3">{selectionMode&&<label className="flex min-h-11 min-w-8 shrink-0 items-center justify-center"><input type="checkbox" className="h-5 w-5 accent-violet-500" aria-label={`Select ${p.name}`} checked={selectedIds.has(p.id)} disabled={busy||loading} onChange={()=>toggleProduct(p.id)}/></label>}{p.image_path&&imageUrls[p.image_path]?<img draggable={false} src={imageUrls[p.image_path]} alt={p.name} className="h-12 w-12 rounded-lg object-cover"/>:<div className="flex h-12 w-12 items-center justify-center rounded-lg bg-canvas text-xs text-subtle">No photo</div>}<div className="min-w-0 flex-1"><div className="break-words font-semibold text-ink">{p.name}</div>{p.description&&<div className="mt-1 max-w-xs line-clamp-2 text-xs leading-5 text-subtle">{p.description}</div>}</div></div></td><td data-label="SKU / Category" className="p-4">{p.sku??'—'}<div className="text-xs text-subtle">{p.category??'—'}</div></td><td data-label="Price" className="p-4">{p.currency} {Number(p.price).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}</td><td data-label="Stock" className="p-4"><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${p.stock_quantity===null?'bg-canvas text-subtle':p.stock_quantity===0?'bg-rose-500/10 text-rose-500':p.stock_quantity<=5?'bg-amber-500/10 text-amber-600 dark:text-amber-400':'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'}`}>{p.stock_quantity===null?'Unknown':p.stock_quantity===0?'Out of stock':p.stock_quantity<=5?`Low: ${p.stock_quantity}`:`${p.stock_quantity} in stock`}</span></td><td data-label="Status" className="p-4"><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${p.is_active?'bg-brand/10 text-brand':'bg-canvas text-subtle'}`}>{p.is_active?'AI active':'Inactive'}</span></td>{canEdit&&<td data-label="Actions" className="p-4"><div className="flex items-center gap-2"><button type="button" disabled={busy||loading} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold text-brand hover:bg-canvas" aria-label={`Edit ${p.name}`} onClick={()=>edit(p)}><Pencil size={15} aria-hidden="true"/>Edit</button><button type="button" disabled={busy||loading} aria-label={`More actions for ${p.name}`} aria-expanded={rowMenu?.id===p.id} aria-controls={rowMenu?.id===p.id?rowMenuId:undefined} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line text-subtle hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50" title="More actions" onClick={e=>toggleRowMenu(p,e.currentTarget)}><MoreHorizontal size={20} aria-hidden="true"/></button></div></td>}</tr>)}{!loading&&visible.length===0&&<tr><td className="p-8 text-center text-subtle" colSpan={canEdit?6:5}>{items.length===0?(canEdit?'Your catalogue is empty. Add a product or import one from a website.':'No products yet. Ask your workspace owner to add products.'):'No products match these filters. Try clearing them.'}</td></tr>}</tbody></table>{loading&&<p className="p-4 text-subtle">Loading products...</p>}</div>
 <p className="shrink-0 text-center text-xs text-subtle">BartaCare · Your customer support workspace</p>
 {canEdit&&rowMenu&&menuProduct&&createPortal(<div ref={rowMenuPanel} id={rowMenuId} role="group" aria-label={`Actions for ${menuProduct.name}`} style={{position:'fixed',left:rowMenu.left,top:rowMenu.top,width:'min(176px, calc(100vw - 16px))'}} className="z-[70] rounded-xl border border-line bg-panel p-1.5 shadow-2xl"><button type="button" className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm font-semibold text-rose-500 hover:bg-rose-500/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-500" disabled={busy||loading} onClick={()=>{if(canEdit&&!busy&&!loading){deleteReturnFocus.current=rowMenuTrigger.current;closeRowMenu();setDeletePending([menuProduct]);}}}><Trash2 size={17} aria-hidden="true"/>Delete</button></div>,document.body)}
 </div>;
}
