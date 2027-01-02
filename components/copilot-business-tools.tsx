'use client';
import {useState} from 'react';
import {Wrench,ArrowRight} from 'lucide-react';
import {READ_TASKS,type BusinessInput,type BusinessTask} from '@/lib/copilot-business-commands';
export type BusinessItem={label:string;value:string};
export type BusinessApproval={task:BusinessTask;id:string;token:string;before:BusinessItem[];after:BusinessItem[]};
const tasks: [BusinessTask,string,string][]=[
 ['counts','Customer & product counts','কাস্টমার ও পণ্যের সংখ্যা'],
 ['report','Orders & sales report','অর্ডার ও বিক্রির রিপোর্ট'],
 ['history','Analyze a customer chat','কাস্টমারের চ্যাট বিশ্লেষণ'],
 ['order-create','Create an order','অর্ডার তৈরি'],
 ['order-confirm','Confirm order','অর্ডার কনফার্ম'],
 ['order-cancel','Cancel order','অর্ডার বাতিল'],
 ['product-add','Add a product','নতুন পণ্য যোগ করুন'],
 ['product-edit','Edit a product','পণ্য সম্পাদনা'],
 ['price','Change product price','পণ্যের দাম পরিবর্তন'],
 ['stock','Change product stock','পণ্যের স্টক পরিবর্তন'],
 ['product-list','List products','পণ্যের তালিকা'],
 ['knowledge-list','List knowledge articles','Knowledge Base দেখুন'],
 ['knowledge-files','List knowledge source files','Knowledge-এর ফাইলের তালিকা'],
 ['knowledge-add','Add knowledge article','নতুন Knowledge যোগ করুন'],
 ['knowledge-edit','Edit knowledge article','Knowledge সম্পাদনা'],
 ['knowledge-delete','Delete knowledge article','Knowledge মুছে ফেলুন'],
 ['ai-enabled','Automatic AI replies','স্বয়ংক্রিয় AI উত্তর'],
 ['ai-prompt','AI business instructions','AI-এর ব্যবসায়িক নির্দেশনা']
];
const field='w-full min-w-0 rounded-xl border border-line bg-canvas px-3 py-2.5 text-base text-ink focus:border-brand outline-none';
export function BusinessItems({items,compact=false}:{items:BusinessItem[];compact?:boolean}){
 if(compact)return <dl className="copilot-answer-grid">{items.map((i,index)=><div className={'copilot-answer-item'+(i.value.length>45||i.value.includes('\n')||i.label.length>48?' is-wide':'')} key={index}><dt>{i.label}</dt><dd>{i.value}</dd></div>)}</dl>;
 return <dl className="mt-2 divide-y divide-line rounded-xl border border-line bg-canvas px-3">{items.map((i,index)=><div className="py-2" key={index}><dt className="text-xs font-semibold text-subtle break-words">{i.label}</dt><dd className="whitespace-pre-wrap break-words text-sm">{i.value}</dd></div>)}</dl>;
}
export function CopilotBusinessTools({language,busy,canManageProducts,initialInput,onRun}:{language:'bn'|'en';busy:boolean;canManageProducts:boolean;initialInput?:BusinessInput;onRun:(input:BusinessInput,label:string)=>void}){
 const tr=(en:string,bn:string)=>language==='bn'?bn:en;
 const [open,setOpen]=useState(Boolean(initialInput)),[input,setInput]=useState<BusinessInput>(initialInput??{task:'counts'});
 const t=input.task;
 const product=t==='product-add'||t==='product-edit';
 const creating=t==='product-add';
 const visibleTasks=tasks.filter(([task])=>canManageProducts||task!=='product-add'&&task!=='product-edit');
 const set=(key:keyof BusinessInput,value:string)=>setInput(v=>({...v,[key]:value}));
 const identifier=t==='history'||t.startsWith('order-')||t==='price'||t==='stock'||t==='knowledge-edit'||t==='knowledge-delete'||t==='product-edit';
 const knowledge=t==='knowledge-add'||t==='knowledge-edit';
 const read=READ_TASKS.has(t);
 return <div className="mt-3 rounded-xl border border-line bg-canvas">
  <button type="button" onClick={()=>setOpen(v=>!v)} aria-expanded={open} className="flex min-h-12 w-full items-center gap-2 px-3 text-left font-semibold"><Wrench className="text-brand" size={18}/>{initialInput?tr('Complete product details','পণ্যের তথ্য পূরণ করুন'):tr('Business tools','ব্যবসার কাজ করুন')}<span className="ml-auto text-subtle">{open?'−':'+'}</span></button>
  {open&&<form className="space-y-3 border-t border-line p-3" onSubmit={e=>{e.preventDefault();const task=visibleTasks.find(v=>v[0]===t);if(!task)return;const values=product?Object.fromEntries(Object.entries(input).filter(([k,v])=>v!==''||creating&&k==='stock')) as BusinessInput:input;onRun(t==='ai-prompt'?{...values,details:values.details??'',language}:{...values,language},tr(task[1],task[2]));}}>
   {!initialInput&&<label className="block text-sm font-semibold">{tr('Choose a task','কাজ বেছে নিন')}<select className={field+' mt-1'} value={t} onChange={e=>setInput({task:e.target.value as BusinessTask})} disabled={busy}>{visibleTasks.map(([value,en,bn])=><option key={value} value={value}>{tr(en,bn)}</option>)}</select></label>}
   {identifier&&<label className="block text-sm font-semibold">{t==='order-create'?tr('Customer phone or ID (optional)','কাস্টমারের ফোন বা ID (ঐচ্ছিক)'):t.startsWith('order-')?tr('Exact order number','সঠিক অর্ডার নম্বর'):t==='history'?tr('Phone, #order number or conversation ID','ফোন, #অর্ডার নম্বর অথবা Conversation ID'):t==='price'||t==='stock'||t==='product-edit'?tr('Exact product name, SKU or ID','পণ্যের সঠিক নাম, SKU বা ID'):tr('Exact article title or ID','আর্টিকেলের সঠিক শিরোনাম বা ID')}<input className={field+' mt-1'} value={input.identifier??''} required={t!=='order-create'} maxLength={160} onChange={e=>set('identifier',e.target.value)} disabled={busy}/></label>}
   {product&&canManageProducts&&<div className="space-y-3">
    <p className="text-xs text-subtle">{creating?tr('Name and price are required. Blank stock means unknown.','নাম ও দাম প্রয়োজন। স্টক খালি রাখলে অজানা থাকবে।'):tr('Fill only the fields to change; blank fields are kept as-is.','শুধু যে তথ্য পরিবর্তন করবেন সেটি পূরণ করুন। খালি ঘরের আগের তথ্য অপরিবর্তিত থাকবে।')}</p>
    <label className="block text-sm font-semibold">{tr('Product name','পণ্যের নাম')}<input className={field+' mt-1'} value={input.value??''} required={creating} maxLength={160} onChange={e=>set('value',e.target.value)} disabled={busy}/></label>
    <div className="grid gap-2 sm:grid-cols-2">
     <label className="block text-sm">{tr('Price','দাম')}<input className={field+' mt-1'} inputMode="decimal" value={input.amount??''} maxLength={20} required={creating} onChange={e=>set('amount',e.target.value)} disabled={busy}/></label>
     <label className="block text-sm">{tr('Stock','স্টক')}<input className={field+' mt-1'} inputMode="numeric" value={input.stock??''} maxLength={20} onChange={e=>set('stock',e.target.value)} disabled={busy}/></label>
     <label className="block text-sm">{tr('Currency','মুদ্রা')}<input className={field+' mt-1'} placeholder={creating?'BDT':tr('Unchanged','অপরিবর্তিত')} value={input.currency??''} maxLength={3} onChange={e=>set('currency',e.target.value)} disabled={busy}/></label>
     <label className="block text-sm">SKU<input className={field+' mt-1'} value={input.sku??''} maxLength={80} onChange={e=>set('sku',e.target.value)} disabled={busy}/></label>
    </div>
    <label className="block text-sm">{tr('Category','ক্যাটাগরি')}<input className={field+' mt-1'} value={input.category??''} maxLength={100} onChange={e=>set('category',e.target.value)} disabled={busy}/></label>
    <label className="block text-sm">{tr('Description','বিবরণ')}<textarea className={field+' mt-1'} rows={3} value={input.details??''} maxLength={5000} onChange={e=>set('details',e.target.value)} disabled={busy}/></label>
    <label className="block text-sm">{tr('AI availability','AI ব্যবহার')}<select className={field+' mt-1'} value={input.active??''} onChange={e=>set('active',e.target.value)} disabled={busy}><option value="">{creating?tr('Active (default)','সক্রিয় (ডিফল্ট)'):tr('Unchanged','অপরিবর্তিত')}</option><option value="true">{tr('Active','সক্রিয়')}</option><option value="false">{tr('Inactive','নিষ্ক্রিয়')}</option></select></label>
   </div>}
   {t==='report'&&<><p className="text-xs text-subtle">{tr('Leave both dates empty for all time. Date basis: order creation (UTC).','সব সময়ের রিপোর্টে তারিখ ফাঁকা রাখুন। অর্ডার তৈরির সময় (UTC) অনুযায়ী।')}</p><div className="grid gap-2 sm:grid-cols-2">{(['from','to'] as const).map(k=><label key={k} className="block text-sm">{k==='from'?tr('Start date','শুরুর তারিখ'):tr('End date','শেষ তারিখ')}<input type="date" className={field+' mt-1'} value={input[k]??''} onChange={e=>set(k,e.target.value)} disabled={busy}/></label>)}</div></>}
   {(t==='price'||t==='stock'||knowledge)&&<label className="block text-sm font-semibold">{knowledge?tr('Article title','আর্টিকেলের শিরোনাম'):t==='price'?tr('New price (existing currency)','নতুন দাম (বর্তমান মুদ্রায়)'):tr('New stock quantity','নতুন স্টক সংখ্যা')}<input className={field+' mt-1'} required maxLength={knowledge?160:20} inputMode={knowledge?'text':t==='price'?'decimal':'numeric'} value={input.value??''} onChange={e=>set('value',e.target.value)} disabled={busy}/></label>}
   {t==='order-create'&&<div className="grid gap-2 sm:grid-cols-2"><label className="block text-sm">{tr('Total amount (optional)','মোট দাম (ঐচ্ছিক)')}<input inputMode="decimal" className={field+' mt-1'} value={input.amount??''} onChange={e=>set('amount',e.target.value)} disabled={busy}/></label><label className="block text-sm">{tr('Currency','মুদ্রা')}<input maxLength={3} className={field+' mt-1'} value={input.currency??'BDT'} onChange={e=>set('currency',e.target.value)} disabled={busy}/></label></div>}
   {(t==='order-create'||knowledge||t==='ai-prompt')&&<label className="block text-sm font-semibold">{t==='order-create'?tr('Product/order details','পণ্য ও অর্ডারের বিবরণ'):t==='ai-prompt'?tr('New system instructions','নতুন AI নির্দেশনা'):tr('Article content','আর্টিকেলের বিষয়বস্তু')}<textarea rows={4} className={field+' mt-1'} value={input.details??''} maxLength={t==='order-create'?4000:t==='ai-prompt'?8000:12000} required={t!=='ai-prompt'} onChange={e=>set('details',e.target.value)} disabled={busy}/></label>}
   {knowledge&&<label className="block text-sm">{tr('Category','ক্যাটাগরি')}<select className={field+' mt-1'} value={input.category??'General'} onChange={e=>set('category',e.target.value)} disabled={busy}>{['General','FAQ','Policies','Business Information','Shipping','Products','Other'].map(c=><option key={c}>{c}</option>)}</select></label>}
   {t==='ai-enabled'&&<label className="block text-sm">{tr('New preference','নতুন সেটিং')}<select className={field+' mt-1'} required value={input.value??''} onChange={e=>set('value',e.target.value)} disabled={busy}><option value="">{tr('Select','বেছে নিন')}</option><option value="true">{tr('Enable','চালু')}</option><option value="false">{tr('Disable','বন্ধ')}</option></select></label>}
   {t==='order-cancel'&&<p className="text-xs text-amber-600 dark:text-amber-300">{tr('Cancelling does not refund, restock, or notify the customer. Requires the cancellation database migration.','Cancel করলে টাকা ফেরত, স্টক বৃদ্ধি বা মেসেজ যাবে না। Cancellation migration প্রয়োজন।')}</p>}
   <button type="submit" disabled={busy} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-4 py-2.5 font-bold text-white dark:text-slate-950 disabled:opacity-50">{read?tr('View result','ফলাফল দেখুন'):tr('Preview change','পরিবর্তন যাচাই করুন')}<ArrowRight size={17}/></button>
  </form>}
 </div>;
}
