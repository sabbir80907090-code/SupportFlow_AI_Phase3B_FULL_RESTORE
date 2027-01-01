'use client';
import {useCallback,useEffect,useState} from 'react';
import {getSupabase} from '@/lib/supabase';
import {BarChart3,RefreshCw,Wallet,Coins,Activity,AlertCircle} from 'lucide-react';
type Totals={calls:number;input_tokens:number;output_tokens:number;total_tokens:number;missing_token_calls:number;unpriced_calls:number;estimated_usd:number};
type Model={provider:string;model:string;calls:number;input_tokens:number;output_tokens:number;total_tokens:number;unpriced_calls:number;estimated_usd:number};
type Day={day:string;calls:number;estimated_usd:number};
type Rate={provider:string;model:string;input_usd_per_million:number;output_usd_per_million:number};
type Data={month:string;summary:{totals:Totals;models:Model[];daily:Day[]};rates:Rate[];budget:{monthly_budget_usd:number|null;monthly_token_budget:number|null}|null;providerBalance:null;providerBalanceStatus:string};
const money=(n:number)=>'$'+n.toFixed(n<0.01&&n>0?5:2);
const count=(n:number)=>Number(n||0).toLocaleString('en-US');
export function AiUsageDashboard({businessId,view='overview'}:{businessId:string;view?:'overview'|'summary'}){
 const [data,setData]=useState<Data|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const load=useCallback(async()=>{
  setLoading(true);setError('');
  try{
   const db=getSupabase();if(!db)throw Error('Sign in required');
   const {data:auth}=await db.auth.getSession();if(!auth.session)throw Error('Sign in required');
   const res=await fetch('/api/ai/usage',{headers:{authorization:'Bearer '+auth.session.access_token,'x-business-id':businessId},cache:'no-store'});
   const json=await res.json();if(!res.ok)throw Error(json.error||'Unable to load usage');
   setData(json as Data);
  }catch(e){setError(e instanceof Error?e.message:'Unable to load usage')}finally{setLoading(false)}
 },[businessId]);
 useEffect(()=>{setData(null);void load()},[load]);
 const totals=data?.summary?.totals;
 const priced=totals?.unpriced_calls===0;
 const estimated=Number(totals?.estimated_usd??0);
 const remaining=data?.budget?.monthly_budget_usd==null?null:Math.max(0,Number(data.budget.monthly_budget_usd)-estimated);
 const tokenRemaining=data?.budget?.monthly_token_budget==null?null:Math.max(0,Number(data.budget.monthly_token_budget)-Number(totals?.total_tokens??0));
 const box='rounded-2xl border border-line bg-panel p-4 shadow-soft sm:p-5';
 const stat=(label:string,value:string,detail:string,Icon:typeof Activity,compact=false)=><div className={compact?'min-w-0 rounded-xl border border-line bg-canvas p-3 sm:p-4':box}><div className="flex items-center justify-between gap-2 text-sm text-subtle"><span>{label}</span><Icon size={18} className="shrink-0" aria-hidden="true"/></div><p className="mt-2 break-words text-2xl font-extrabold tabular-nums text-ink">{value}</p><p className="mt-1 text-xs leading-5 text-subtle">{detail}</p></div>;
 return <div className={view==='summary'?box+' space-y-4':'space-y-5'}>
  {view==='summary'&&<div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="text-lg font-bold text-ink">AI usage</h3><p className="mt-1 text-xs text-subtle">This month · USD estimates for this workspace</p></div><button type="button" aria-label="Refresh AI usage" onClick={()=>void load()} disabled={loading} className="flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-line px-3 text-sm disabled:opacity-50"><RefreshCw size={16} className={loading?'animate-spin':''} aria-hidden="true"/><span className="hidden min-[380px]:inline">Refresh</span></button></div>}
  {view==='overview'&&<div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-xl font-bold">AI Usage & Cost</h3><p className="mt-1 text-sm text-subtle">Only this business workspace · Current UTC month · USD estimates</p></div><button type="button" onClick={()=>void load()} disabled={loading} className="flex min-h-11 items-center gap-2 rounded-xl border border-line px-4 text-sm"><RefreshCw size={16}/> Refresh</button></div>}
  {error&&<div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/40 p-3 text-sm text-rose-500"><span className="min-w-0 break-words">{error}</span>{!data&&<button type="button" onClick={()=>void load()} disabled={loading} className="min-h-11 rounded-lg border border-line px-3 font-semibold text-ink">Try again</button>}</div>}
  {loading&&!data?<p className="text-sm text-subtle">Loading usage data…</p>:data&&<>
   {view==='summary'&&<>
    <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
     {stat('Estimated spend',priced?money(estimated):money(estimated)+'+',
       priced?'Estimated from recorded AI calls.':'Partial estimate: some calls have no pricing or usage.',BarChart3,true)}
     {stat('Tokens used',count(Number(totals?.total_tokens??0)),
       count(Number(totals?.calls??0))+' recorded calls'+(Number(totals?.missing_token_calls??0)>0?' · '+count(Number(totals?.missing_token_calls??0))+' missing usage':''),Activity,true)}
    </div>
    <div className="space-y-2">
     {remaining!==null&&<>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 text-sm"><span className="text-subtle">Workspace budget remaining</span><span className="font-semibold text-ink">{priced?money(remaining):'Unknown'}</span></div>
      <p className="text-xs leading-5 text-subtle">Saved workspace tracking target, not the AI provider’s wallet balance.</p>
     </>}
     <p className="flex items-start gap-2 border-t border-line pt-3 text-xs leading-5 text-subtle"><Wallet size={16} className="mt-0.5 shrink-0" aria-hidden="true"/> Provider balance is unavailable through this API. Check your provider account for actual billing.</p>
    </div>
   </>}
   {view==='overview'&&<>
   <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
    {stat('Provider account balance','Unavailable','Your provider does not expose a common balance API.',Wallet)}
    {stat('Estimated spend',priced?money(estimated):money(estimated)+'+',
      priced?'Based on reviewed model rates or workspace overrides.':'Partial estimate: some calls have no rates or token data.',BarChart3)}
    {stat('Budget remaining',remaining===null?'Not set':priced?money(remaining):'Unknown',
      'Monthly workspace budget; not provider wallet balance.',Coins)}
    {stat('Tokens used',count(Number(totals?.total_tokens??0)),count(Number(totals?.calls??0))+' provider calls · '+count(Number(totals?.missing_token_calls??0))+' missing usage',Activity)}
   </div>
   <div className="grid grid-cols-1 gap-4">
    <section className={box}><h4 className="font-bold">Token breakdown</h4><div className="mt-4 grid grid-cols-2 gap-3"><div><p className="text-xs text-subtle">Input tokens</p><p className="text-xl font-bold">{count(Number(totals?.input_tokens??0))}</p></div><div><p className="text-xs text-subtle">Output tokens</p><p className="text-xl font-bold">{count(Number(totals?.output_tokens??0))}</p></div></div><p className="mt-4 text-xs text-subtle">Unreported tokens are not included. Historical calls before tracking are unavailable.</p>{tokenRemaining!==null&&<p className="mt-3 text-sm font-semibold">Token budget remaining: {count(tokenRemaining)}</p>}</section>

   </div>
   <section className={box}><h4 className="font-bold">Usage by model</h4><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[540px] text-left text-sm"><thead><tr className="border-b border-line text-subtle"><th className="p-2">Provider / Model</th><th className="p-2">Calls</th><th className="p-2">Tokens</th><th className="p-2">Estimated USD</th></tr></thead><tbody>{(data.summary.models??[]).map(row=><tr className="border-b border-line" key={row.provider+row.model}><td className="p-2"><p className="font-semibold">{row.model}</p><p className="text-xs text-subtle">{row.provider}</p></td><td className="p-2">{count(Number(row.calls))}</td><td className="p-2">{count(Number(row.total_tokens))}</td><td className="p-2">{Number(row.unpriced_calls)>0?'Partial / unavailable':money(Number(row.estimated_usd))}</td></tr>)}</tbody></table>{!data.summary.models?.length&&<p className="p-3 text-sm text-subtle">No recorded AI calls this month.</p>}</div></section>
   </>}
   {view==='overview'&&<p className="flex gap-2 text-xs text-subtle"><AlertCircle size={16} className="shrink-0"/> Provider balance and token quota are not the same as workspace tracking targets. Pricing, cached tokens, provider discounts, taxes and untracked calls may differ from actual billing.</p>}
  </>}
 </div>;
}
