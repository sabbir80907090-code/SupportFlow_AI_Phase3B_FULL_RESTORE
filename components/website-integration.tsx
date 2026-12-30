'use client';

import {useState} from 'react';
import {ArrowDownToLine,ArrowRight,BookOpen,ChevronRight,Globe,Package,ShieldCheck,ShoppingBag} from 'lucide-react';
import {WebsiteAutoSync} from '@/components/website-auto-sync';
import {WebsiteOrderIntegration} from '@/components/website-order-integration';

type Props={
 businessId:string;
 role:string;
 onOpenProducts:()=>void;
 onOpenKnowledge:()=>void;
 onOpenOrders:()=>void;
};
const shortcut='flex min-h-12 min-w-0 items-center gap-2 rounded-xl border border-line bg-canvas px-3 py-3 text-left text-sm font-semibold text-ink hover:border-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand';
export function WebsiteIntegration({businessId,role,onOpenProducts,onOpenKnowledge,onOpenOrders}:Props){
 const [connectionRevision,setConnectionRevision]=useState(0);
 const [setupOpen,setSetupOpen]=useState(false);
 if(role!=='owner'&&role!=='admin')return null;
 return <div className="min-w-0 space-y-4">
  <section className="space-y-4 rounded-2xl border border-line bg-panel p-4 sm:p-5">
   <div className="flex items-start gap-3">
    <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-brand/10 text-brand"><Globe size={24} aria-hidden="true"/></span>
    <div className="min-w-0"><h2 className="text-xl font-bold text-ink">Website Integration</h2><p className="mt-1 text-sm leading-relaxed text-subtle">Connect your store once. Bring products, public business information and checkout orders into BartaCare.</p></div>
   </div>
   <div className="flex items-start gap-2 rounded-xl border border-line bg-canvas p-3 text-sm text-subtle"><ShieldCheck size={18} className="mt-0.5 shrink-0 text-brand" aria-hidden="true"/><p><strong className="text-ink">One-way: website → BartaCare.</strong> This integration never changes the website. Order approvals are recorded only in your workspace.</p></div>
   <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
    <button type="button" className={shortcut} onClick={onOpenProducts}><Package size={18} className="shrink-0 text-brand" aria-hidden="true"/><span className="min-w-0 flex-1">Products</span><ArrowRight size={16} className="shrink-0 text-subtle"/></button>
    <button type="button" className={shortcut} onClick={onOpenKnowledge}><BookOpen size={18} className="shrink-0 text-brand" aria-hidden="true"/><span className="min-w-0 flex-1">Knowledge base</span><ArrowRight size={16} className="shrink-0 text-subtle"/></button>
    <button type="button" className={shortcut} onClick={onOpenOrders}><ShoppingBag size={18} className="shrink-0 text-brand" aria-hidden="true"/><span className="min-w-0 flex-1">Orders</span><ArrowRight size={16} className="shrink-0 text-subtle"/></button>
   </div>
  </section>
  <section aria-labelledby="website-data-sync-title" className="space-y-2">
   <div className="flex min-w-0 items-start gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand/10 text-brand"><ArrowDownToLine size={19} aria-hidden="true"/></span><div><h3 id="website-data-sync-title" className="font-bold text-ink">Connect and sync your website</h3><p className="mt-0.5 text-sm text-subtle">Read product details and public FAQ, terms, privacy, delivery and return policies. Existing hand-written knowledge stays yours.</p></div></div>
   <WebsiteAutoSync key={businessId} businessId={businessId} role={role} includeKnowledge onConnectionsChanged={()=>setConnectionRevision(n=>n+1)}/>
   <details className="group rounded-xl border border-line bg-panel" onToggle={event=>setSetupOpen(event.currentTarget.open)}>
    <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-xl px-3 py-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand [&::-webkit-details-marker]:hidden">
     <ChevronRight size={18} className="shrink-0 text-brand group-open:rotate-90" aria-hidden="true"/>
     <div className="min-w-0"><span className="block text-sm font-semibold text-ink">Order webhook setup</span><span className="block text-xs leading-5 text-subtle">Configure once. Checkout orders go directly to the Orders page.</span></div>
    </summary>
    {setupOpen&&<WebsiteOrderIntegration key={businessId+':'+connectionRevision} businessId={businessId} role={role}/>}
   </details>
  </section>
 </div>;
}
