'use client';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {getSupabase} from '@/lib/supabase';
import {useVoiceTyping,VoiceTypingControl,VoiceTypingStatus} from './voice-typing';
import {INBOX_MEDIA_ACCEPT,INBOX_MEDIA_BUCKET,INBOX_MEDIA_CAPTION_LIMIT,cleanMediaName,inboxMediaPath,inspectInboxMedia,isDuplicateMediaUpload,type InboxMediaFormat} from '@/lib/inbox-media';
import {needsReply,needsAttention,waitMinutes,sortByPriority,matchesInboxQueue,type InboxQueue} from '@/lib/inbox-priority';
import {MessageCircle,RefreshCw,Search,Send,Pause,Play,Inbox,ChevronLeft,AlertCircle,MoreHorizontal,Trash2,SlidersHorizontal,X,ChevronRight,CheckCircle2,Bot,UserRound,Copy,Paperclip,Image as ImageIcon,Video} from 'lucide-react';

type Conversation={id:string;channel:string;sender_id:string;display_name:string;ai_paused:boolean;last_message_at:string|null;last_inbound_at:string|null;last_outbound_at:string|null;assigned_to:string|null};
type Message={id:string;direction:string;text:string;kind:string;created_at:string;event_id:string;deleted_at:string|null;telegram_delivery:{bot:string;chat:string;message:string}|null};
type MediaDraft={file:File;format:InboxMediaFormat;requestId:string};
type ReplyDraft={text:string;requestId:string;attachment?:MediaDraft};
type Queued={id:string;text:string;status:string};
type MessagePreview={text:string;direction:string};
const compactText=(text:string)=>text.replace(/\s+/g,' ').trim();
function waitingTime(minutes:number){return minutes<1?'just now':minutes<60?`${minutes}m`:minutes<1440?`${Math.floor(minutes/60)}h ${minutes%60}m`:`${Math.floor(minutes/1440)}d ${Math.floor(minutes%1440/60)}h`;}
const formatTime=(value:string)=>new Date(value).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
const dayKey=(value:string|Date)=>new Date(value).toDateString();
function dateLabel(value:string,now=new Date()){
 const d=new Date(value),yesterday=new Date(now);yesterday.setDate(now.getDate()-1);
 return dayKey(d)===dayKey(now)?'Today':dayKey(d)===dayKey(yesterday)?'Yesterday':d.toLocaleDateString([],{month:'short',day:'numeric',...(d.getFullYear()!==now.getFullYear()?{year:'numeric'}:{})});
}
const listTime=(value:string)=>dateLabel(value)==='Today'?formatTime(value):dateLabel(value);
const initials=(name:string)=>name.trim().split(/\s+/).slice(0,2).map(w=>Array.from(w)[0]??'').join('').toUpperCase()||'?';
const channelClass=(channel:string)=>['telegram','website','whatsapp','messenger'].includes(channel)?channel:'other';
const channelName=(name:string)=>name==='telegram'?'Telegram':name==='website'?'Website':name.charAt(0).toUpperCase()+name.slice(1);

export function UnifiedInbox({businessId,role,onDraftChange}:{businessId:string;role:'owner'|'admin'|'agent';onDraftChange?:(dirty:boolean)=>void}){
 const [conversations,setConversations]=useState<Conversation[]>([]);
 const [previews,setPreviews]=useState<Record<string,MessagePreview>>({});
 const [sort,setSort]=useState<'priority'|'newest'>('priority');
 const rowRefs=useRef<Record<string,HTMLButtonElement|null>>({});
 const [selected,setSelected]=useState('');
 const [channel,setChannel]=useState('all');
 const [mode,setMode]=useState('all');
 const [priority,setPriority]=useState<InboxQueue>('all');
 const [priorityReady,setPriorityReady]=useState(false);
 const [userId,setUserId]=useState('');
 const [deliveryReviewIds,setDeliveryReviewIds]=useState<string[]>([]);
 const [deliveryReviewCount,setDeliveryReviewCount]=useState(0);
 const [deliveryReviewOnly,setDeliveryReviewOnly]=useState(false);
 const [deliveryReviewError,setDeliveryReviewError]=useState(false);
 useEffect(()=>{let live=true;getSupabase()?.auth.getUser().then(({data})=>{if(live)setUserId(data.user?.id??'')});return()=>{live=false}},[businessId]);
 const [drafts,setDrafts]=useState<Record<string,ReplyDraft>>({});
 const [mediaSending,setMediaSending]=useState<string|null>(null);
 function editDraft(id:string,text:string,reset=false){setDrafts(old=>({...old,[id]:{text,requestId:!reset&&old[id]?.requestId?old[id].requestId:crypto.randomUUID(),attachment:reset?undefined:old[id]?.attachment}}));}
 function editAttachment(id:string,attachment?:MediaDraft){setDrafts(old=>({...old,[id]:{text:old[id]?.text??'',requestId:old[id]?.requestId??crypto.randomUUID(),attachment}}));}
 useEffect(()=>{onDraftChange?.(Object.values(drafts).some(d=>d.text.trim().length>0||!!d.attachment))},[drafts,onDraftChange]);
 useEffect(()=>()=>onDraftChange?.(false),[onDraftChange]);
 const [search,setSearch]=useState('');
 const [filtersOpen,setFiltersOpen]=useState(false);
 const [error,setError]=useState('');
 const [tick,setTick]=useState(0);
 const [loading,setLoading]=useState(true),[refreshing,setRefreshing]=useState(false);
 useEffect(()=>{const timer=setInterval(()=>{if(document.visibilityState==='visible')setTick(n=>n+1)},10000);return()=>clearInterval(timer)},[]);
 useEffect(()=>{let live=true;const db=getSupabase();if(!db){setLoading(false);setRefreshing(false);setError('Inbox is unavailable. Reload the page and sign in again.');return;}
  setRefreshing(true);
  async function load(){
   try{
    const {data,error}=await db!.from('support_conversations').select('id,channel,sender_id,display_name,ai_paused,last_message_at,assigned_to,last_inbound_at,last_outbound_at').eq('business_id',businessId).order('last_message_at',{ascending:false}).limit(100);
    if(!live)return;
    let rows:Conversation[];
    if(error){
     // An unapplied migration must never break the existing working Inbox.
     const {data:oldData,error:oldError}=await db!.from('support_conversations').select('id,channel,sender_id,display_name,ai_paused,last_message_at').eq('business_id',businessId).order('last_message_at',{ascending:false}).limit(100);
     if(!live)return;
     if(oldError)throw oldError;
     setPriorityReady(false);setPriority('all');
     rows=(oldData??[]).map(c=>({...c,assigned_to:null,last_inbound_at:null,last_outbound_at:null}));
    }else{setPriorityReady(true);rows=(data??[]) as Conversation[];}
    setError('');setConversations(rows);
    setSelected(prev=>prev&&rows.some(c=>c.id===prev)?prev:'');
    setLoading(false);setRefreshing(false);
    // Optional, read-only enrichment. One non-deleted message per already-listed
    // conversation, never another tenant's messages and never provider credentials.
    // A schema/cache/network error must not break conversation listing.
    const ids=rows.map(row=>row.id);
    if(!ids.length){setPreviews({});return;}
    try{
     const {data:latest,error:previewError}=await db!.from('support_conversations').select('id,support_messages(text,direction)').eq('business_id',businessId).in('id',ids).is('support_messages.deleted_at',null).order('created_at',{ascending:false,referencedTable:'support_messages'}).order('id',{ascending:false,referencedTable:'support_messages'}).limit(1,{referencedTable:'support_messages'});
     if(!live)return;
     if(previewError){setPreviews({});return;}
     const next:Record<string,MessagePreview>={};
     for(const row of latest??[]){const message=row.support_messages?.[0];if(message)next[row.id]=message;}
     setPreviews(next);
    }catch{if(live)setPreviews({});}
   }catch{if(live)setError('Could not refresh conversations. Please try again.');}
   finally{if(live){setLoading(false);setRefreshing(false);}}
  }
  void load();return()=>{live=false};
 },[businessId,tick]);
 // Read-only, tenant-scoped delivery monitoring. Only Owner/Admin see the summary.
 // Select only conversation IDs: never fetch provider credentials or message text.
 useEffect(()=>{
  let live=true;
  if(role==='agent'){setDeliveryReviewIds([]);setDeliveryReviewCount(0);setDeliveryReviewOnly(false);setDeliveryReviewError(false);return;}
  const db=getSupabase();
  if(!db){setDeliveryReviewError(true);return;}
  db.from('support_outbox').select('conversation_id',{count:'exact'})
   .eq('business_id',businessId).eq('status','needs_review')
   .order('created_at',{ascending:false}).limit(100)
   .then(({data,count,error})=>{
    if(!live)return;
    if(error){setDeliveryReviewError(true);setDeliveryReviewIds([]);setDeliveryReviewCount(0);return;}
    const ids=[...new Set((data??[]).map(x=>x.conversation_id).filter((x):x is string=>typeof x==='string'))];
    setDeliveryReviewIds(ids);
    setDeliveryReviewCount(count??0);
    setDeliveryReviewError(false);
    if((count??0)===0)setDeliveryReviewOnly(false);
   });
  return()=>{live=false};
 },[businessId,role,tick]);
 const active=conversations.find(c=>c.id===selected);
 const now=Date.now();
 // Every unanswered inbound message belongs in Needs Reply, even during its first two minutes.
 const pendingReplies=conversations.filter(needsReply).length;
 const unassignedReplies=conversations.filter(c=>matchesInboxQueue(c,'unassigned',userId)).length;
 const myChats=conversations.filter(c=>!!userId&&c.assigned_to===userId).length;
 const query=search.trim().toLowerCase();
 const matches=conversations.filter(c=>(!deliveryReviewOnly||deliveryReviewIds.includes(c.id))&&(channel==='all'||c.channel===channel)&&(mode==='all'||(mode==='human'?c.ai_paused:!c.ai_paused))&&(!priorityReady||matchesInboxQueue(c,priority,userId))&&([`${c.display_name} ${c.sender_id}`,previews[c.id]?.text??''].some(value=>value.toLowerCase().includes(query))));
 const filtered=priorityReady&&sort==='priority'?sortByPriority(matches,now):matches;
 const hasExtraFilters=channel!=='all'||mode!=='all'||sort==='newest';
 const hasFilters=!!search||priority!=='all'||hasExtraFilters||deliveryReviewOnly;
 function clearFilters(){setSearch('');setChannel('all');setMode('all');setPriority('all');setSort('priority');setDeliveryReviewOnly(false);setFiltersOpen(false);}
 function backToList(){setSelected('');requestAnimationFrame(()=>rowRefs.current[selected]?.focus({preventScroll:true}));}
 return <div className="inbox-root">
  {error&&<p role="alert" className="flex items-center gap-2 rounded-xl border border-rose-400/40 bg-rose-500/10 p-3 text-sm text-rose-500"><AlertCircle size={16} className="shrink-0"/><span className="flex-1">{error}</span><button type="button" disabled={refreshing} onClick={()=>setTick(n=>n+1)} className="min-h-11 shrink-0 px-2 font-semibold underline">Retry</button></p>}
  <div className={`inbox-layout ${active?'has-thread':''}`}>
   <aside className="inbox-list-pane" aria-label="Conversations">
    <div className="inbox-list-header">
     <div className="min-w-0"><h2 className="text-xl font-bold tracking-tight text-ink">Conversations</h2><p className="mt-1 text-xs text-subtle">{loading?'Loading chats…':!priorityReady?'Recent chats':pendingReplies>0?`${pendingReplies} ${pendingReplies===1?'needs':'need'} a reply`:'You’re all caught up'} · {conversations.length} recent</p></div>
     <button type="button" onClick={()=>setTick(n=>n+1)} title="Refresh conversations" aria-label="Refresh conversations" disabled={refreshing} className="inbox-icon-button"><RefreshCw size={18} className={refreshing?'animate-spin':''}/></button>
    </div>
    {role!=='agent'&&deliveryReviewCount>0&&
     <div role="status" aria-live="polite" className="flex items-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs">
      <AlertCircle size={17} className="shrink-0 text-amber-600 dark:text-amber-400"/>
      <div className="min-w-0 flex-1">
       <p className="font-semibold text-ink">{deliveryReviewCount} {deliveryReviewCount===1?'reply needs':'replies need'} delivery check</p>
       <p className="mt-0.5 text-subtle">Check the provider before sending again.</p>
      </div>
      <button type="button" aria-pressed={deliveryReviewOnly} onClick={()=>{
       if(!deliveryReviewOnly){setSearch('');setChannel('all');setMode('all');setPriority('all');setSort('priority')}
       setDeliveryReviewOnly(v=>!v);
      }} className="min-h-11 shrink-0 rounded-lg border border-amber-500/40 bg-panel px-3 font-semibold text-ink hover:opacity-80">{deliveryReviewOnly?'Show all':'Review'}</button>
     </div>}
    {role!=='agent'&&deliveryReviewError&&<p role="status" className="border-b border-line px-3 py-2 text-xs text-subtle">Delivery check unavailable. Use Refresh to retry.</p>}
    <div className="inbox-list-controls">
     <div className="inbox-search-row">
      <label className="inbox-search"><Search size={17} className="shrink-0 text-subtle"/><input aria-label="Search conversations" aria-description="Search by customer, ID or latest message" placeholder="Search chats" title="Search by customer, ID or latest message" value={search} onChange={e=>setSearch(e.target.value)}/>{search&&<button type="button" aria-label="Clear search" onClick={()=>setSearch('')} className="inbox-icon-button"><X size={16}/></button>}</label>
      <button type="button" title="Channel and AI filters" aria-label="Channel and AI filters" aria-expanded={filtersOpen} aria-controls="inbox-extra-filters" onClick={()=>setFiltersOpen(v=>!v)} className={`inbox-icon-button inbox-filter-button !w-auto gap-1.5 px-2.5 ${hasExtraFilters?'is-active':''}`}><SlidersHorizontal size={17}/><span className="text-xs font-semibold">Filters</span>{hasExtraFilters&&<span className="inbox-filter-dot"/>}</button>
     </div>
     <div className="inbox-queue-tabs !grid !grid-cols-2" aria-label="Inbox priority filters">
      {([['all','All',conversations.length],['attention','Needs reply',pendingReplies],['mine','My chats',myChats],['unassigned','Unassigned',unassignedReplies]] as const).map(([value,label,count])=>
       <button type="button" key={value} disabled={!priorityReady&&value!=='all'} aria-pressed={priority===value} onClick={()=>setPriority(value)} className="inbox-queue-tab"><span>{label}</span><span className="inbox-count">{count}</span></button>)}
     </div>
     <div id="inbox-extra-filters" hidden={!filtersOpen} className="inbox-extra-filters">
      <label className="block text-xs font-semibold text-subtle">Channel<select aria-label="Filter channel" className="inbox-filter-select" value={channel} onChange={e=>setChannel(e.target.value)}>{['all','telegram','messenger','whatsapp','website'].map(c=><option key={c} value={c}>{c==='all'?'All channels':channelName(c)}</option>)}</select></label>
      <label className="block text-xs font-semibold text-subtle">AI replies<select aria-label="Filter AI mode" className="inbox-filter-select" value={mode} onChange={e=>setMode(e.target.value)}><option value="all">All modes</option><option value="human">AI paused</option><option value="ai">AI not paused</option></select></label>
      <label className="col-span-2 block text-xs font-semibold text-subtle">Sort by<select aria-label="Sort conversations" className="inbox-filter-select" value={sort} onChange={e=>setSort(e.target.value==='newest'?'newest':'priority')}><option value="priority">Needs reply first</option><option value="newest">Newest first</option></select></label>
      <div className="col-span-2 flex items-center justify-between gap-2">
       <button type="button" disabled={!hasExtraFilters} onClick={()=>{setChannel('all');setMode('all');setSort('priority')}} className="min-h-11 px-1 text-xs font-semibold text-brand disabled:opacity-40">Reset filters</button>
       <button type="button" onClick={()=>setFiltersOpen(false)} className="min-h-11 rounded-xl bg-brand px-4 text-sm font-semibold text-white">Done</button>
      </div>
     </div>
     <div className="inbox-list-caption"><span role="status">{loading?'Loading…':`${filtered.length} ${filtered.length===1?'conversation':'conversations'}`}{channel!=='all'?` · ${channelName(channel)}`:''}</span>{hasFilters?<button type="button" className="inbox-reset" onClick={clearFilters}>Clear filters</button>:<span>{conversations.length===100?'Latest 100 · ':''}{priorityReady?'Needs reply first':'Most recent first'}</span>}</div>
    </div>
    <div className="inbox-list-scroll">
     {filtered.map(c=><button type="button" key={c.id} ref={el=>{rowRefs.current[c.id]=el;}} disabled={!!mediaSending&&mediaSending!==c.id} aria-current={selected===c.id?true:undefined} onClick={()=>{setSelected(c.id);setFiltersOpen(false)}} className="inbox-conversation-row">
      <span className="inbox-avatar">{initials(c.display_name)}<span className={`inbox-channel-mark channel-${channelClass(c.channel)}`} aria-hidden="true"><MessageCircle size={11}/></span></span>
      <span className="inbox-row-main">
       <span className="inbox-row-line"><span className="inbox-customer-name">{c.display_name||'Unnamed customer'}</span>{c.last_message_at&&<time title={new Date(c.last_message_at).toLocaleString()} dateTime={c.last_message_at} className="inbox-row-time">{listTime(c.last_message_at)}</time>}</span>
       <span className="inbox-row-preview block truncate text-sm leading-snug text-subtle">
        {drafts[c.id]?.text.trim()||drafts[c.id]?.attachment?<><span className="font-semibold text-brand">Draft: </span>{drafts[c.id].attachment?'📎 '+cleanMediaName(drafts[c.id].attachment!.file.name)+(drafts[c.id].text.trim()?' · ':''):''}{compactText(drafts[c.id].text)}</>:previews[c.id]?<>{previews[c.id].direction==='outbound'&&<span className="font-medium">Latest reply: </span>}{compactText(previews[c.id].text)}</>:<span className="text-xs">{c.last_message_at?'Open chat to view messages':'No messages yet'}</span>}
       </span>
       <span className="inbox-row-line"><span className="inbox-channel-label" title={c.ai_paused?'AI paused for this chat':'AI is not paused for this chat'}>{channelName(c.channel)} · {c.ai_paused?'AI paused':'AI not paused'}</span>{needsReply(c)&&<span className={`inbox-waiting ${needsAttention(c,now)?'is-urgent':''}`}>Needs reply</span>}</span>
       {(c.assigned_to||needsReply(c))&&<span className="inbox-row-tags">{c.assigned_to&&<span>{c.assigned_to===userId?'Assigned to you':'Assigned to teammate'}</span>}{needsReply(c)&&<span>Waiting {waitingTime(waitMinutes(c,now))}</span>}</span>}
      </span><ChevronRight className="inbox-row-chevron" size={16} aria-hidden="true"/>
     </button>)}
     {!loading&&!filtered.length&&<div className="grid justify-items-center gap-2 px-5 py-10 text-center text-subtle">
       <Inbox size={26}/>
       <p className="text-sm font-semibold text-ink">{conversations.length===0?'No conversations yet':deliveryReviewOnly?'No recent delivery checks':search||channel!=='all'||mode!=='all'?'No matching conversations':priority==='unassigned'?'No unassigned replies':priority==='mine'?'No chats assigned to you':priority==='attention'?'No replies waiting':'No matching conversations'}</p>
       <p className="max-w-[240px] text-xs leading-relaxed">{conversations.length===0?'Messages from your connected channels will appear here.':deliveryReviewOnly?'Some delivery checks may be in older conversations outside this latest-100 list. Check the provider before replying again.':search||channel!=='all'||mode!=='all'?'Try a customer name, ID or recent message, or clear the filters.':priority==='unassigned'?'Unanswered chats without a teammate will appear here.':priority==='mine'?'Open a conversation and choose Take chat to see it here.':priority==='attention'?'New unanswered messages will appear here automatically.':'Try clearing your filters.'}</p>
       {conversations.length>0&&(search||channel!=='all'||mode!=='all'||priority!=='all'||deliveryReviewOnly)&&<button type="button" className="min-h-11 rounded-lg border border-line px-4 text-xs font-semibold text-brand" onClick={clearFilters}>Show all conversations</button>}
      </div>}
     {loading&&!filtered.length&&<p className="p-5 text-center text-sm text-subtle">Loading conversations…</p>}
    </div>
   </aside>
   {active?<Thread key={active.id} conversation={active} businessId={businessId} tick={tick} role={role} userId={userId} priorityReady={priorityReady} draft={drafts[active.id]?.text??''} requestId={drafts[active.id]?.requestId} attachment={drafts[active.id]?.attachment} editAttachment={file=>editAttachment(active.id,file)} onMediaSending={sending=>setMediaSending(sending?active.id:null)} editDraft={(text,reset)=>editDraft(active.id,text,reset)} refresh={()=>setTick(n=>n+1)} back={backToList}/>:<div className="inbox-empty-thread"><span className="inbox-empty-icon"><MessageCircle size={32}/></span><p className="text-lg font-bold text-ink">Select a conversation</p><p className="max-w-xs text-sm leading-relaxed">Choose a customer from the list to read and reply to their messages.</p></div>}
  </div>
 </div>
}
function Thread({conversation,businessId,tick,role,userId,priorityReady,refresh,back,draft,requestId,attachment,editAttachment,onMediaSending,editDraft}:{conversation:Conversation;businessId:string;tick:number;role:'owner'|'admin'|'agent';userId:string;priorityReady:boolean;draft:string;requestId:string|undefined;attachment?:MediaDraft;editAttachment:(attachment?:MediaDraft)=>void;onMediaSending:(sending:boolean)=>void;editDraft:(text:string,reset?:boolean)=>void;refresh:()=>void;back:()=>void}){
 const [messages,setMessages]=useState<Message[]>([]),[queued,setQueued]=useState<Queued[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[loadError,setLoadError]=useState(''),[newMessages,setNewMessages]=useState(false);
 const composerRef=useRef<HTMLTextAreaElement|null>(null);
 const messageScrollRef=useRef<HTMLDivElement|null>(null);
 const olderAnchor=useRef<{height:number;top:number}|null>(null);
 const threadHeading=useRef<HTMLHeadingElement|null>(null);
 const [notice,setNotice]=useState('');
 const [sending,setSending]=useState(false),[uploading,setUploading]=useState(false),[checkingFile,setCheckingFile]=useState(false);
 const [mediaAvailable,setMediaAvailable]=useState(false);
 const [attachmentPreview,setAttachmentPreview]=useState('');
 const fileInput=useRef<HTMLInputElement|null>(null);
 useEffect(()=>{if(!attachment||attachment.format.kind!=='photo'){setAttachmentPreview('');return;}const url=URL.createObjectURL(attachment.file);setAttachmentPreview(url);return()=>URL.revokeObjectURL(url);},[attachment]);
 useEffect(()=>{if(!notice)return;const timer=setTimeout(()=>setNotice(''),5000);return()=>clearTimeout(timer);},[notice]);
 useEffect(()=>{threadHeading.current?.focus({preventScroll:true});},[]);
 const nearBottom=useRef(true),firstLoad=useRef(true),locked=useRef(false);
 const [deletingId,setDeletingId]=useState<string|null>(null);
 const [loadingOlder,setLoadingOlder]=useState(false),[hasOlder,setHasOlder]=useState(true);
 const olderLock=useRef(false);
 useLayoutEffect(()=>{const el=messageScrollRef.current,anchor=olderAnchor.current;if(el&&anchor){el.scrollTop=anchor.top+el.scrollHeight-anchor.height;olderAnchor.current=null;}},[messages,hasOlder]);
 function mergeMessages(previous:Message[],incoming:Message[]){return [...new Map([...previous,...incoming].map(m=>[m.id,m])).values()].sort((a,b)=>a.created_at.localeCompare(b.created_at)||a.id.localeCompare(b.id));}
 async function loadOlder(){
  const db=getSupabase(),oldest=messages[0];if(!db||!oldest||olderLock.current)return;olderLock.current=true;setLoadingOlder(true);setError('');
  try{const {data,error}=await db.from('support_messages').select('id,direction,text,kind,created_at,event_id,deleted_at,telegram_delivery').eq('business_id',businessId).eq('conversation_id',conversation.id).or(`created_at.lt.${oldest.created_at},and(created_at.eq.${oldest.created_at},id.lt.${oldest.id})`).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(100);if(error)throw error;const el=messageScrollRef.current;if(el)olderAnchor.current={height:el.scrollHeight,top:el.scrollTop};setMessages(previous=>mergeMessages(previous,data??[]));setHasOlder((data?.length??0)===100);}
  catch{setError('Could not load older messages. Please try again.');}finally{olderLock.current=false;setLoadingOlder(false);}
 }
 const selectedReply=messages.find(message=>message.id===deletingId);
 const canDeleteOnTelegram=conversation.channel==='telegram'&&selectedReply?.telegram_delivery&&Date.now()-Date.parse(selectedReply.created_at)<48*3600000;
 async function deleteMessage(id:string,onTelegram=false){
  const db=getSupabase();if(!db||busy)return;
  setBusy(true);setError('');
  let providerDeleted=false;
  try{
   if(onTelegram){
    const {data:{session}}=await db.auth.getSession();
    if(!session)throw Error('Sign in again.');
    const response=await fetch('/api/inbox/telegram-reply',{method:'DELETE',
     headers:{authorization:'Bearer '+session.access_token,'content-type':'application/json'},
     body:JSON.stringify({businessId,messageId:id})});
    if(!response.ok){const result=await response.json();throw Error(result.error||'Telegram deletion could not be confirmed.');}
    providerDeleted=true;
   }
   const {data,error}=await db.rpc('soft_delete_support_message',{p_message_id:id});
   if(error||!data)throw Error(providerDeleted?'Telegram removed the reply. Use Delete from inbox to finish.':'Could not remove this reply from the inbox.');
   setMessages(old=>old.filter(m=>m.id!==id));setDeletingId(null);refresh();
  }catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(false)}
 }
 function scrollToLatest(smooth=true){const el=messageScrollRef.current;if(el)el.scrollTo({top:el.scrollHeight,behavior:smooth&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches?'smooth':'auto'});nearBottom.current=true;setNewMessages(false);}
 async function copyReply(text:string){setError('');setNotice('');try{await navigator.clipboard.writeText(text);setNotice('Reply copied.');}catch{setError('Could not copy. Select the reply text to copy it.');}}

 useEffect(()=>{let live=true;const db=getSupabase();if(db)Promise.all([
  db.from('support_messages').select('id,direction,text,kind,created_at,event_id,deleted_at,telegram_delivery').eq('business_id',businessId).eq('conversation_id',conversation.id).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(100),
  db.from('support_outbox').select('id,text,status').eq('business_id',businessId).eq('conversation_id',conversation.id).neq('status','sent').order('created_at',{ascending:false}).limit(30)
 ]).then(([m,q])=>{if(!live)return;setLoading(false);if(m.error||q.error)setLoadError(m.error?.message??q.error?.message??'Load failed');else{setLoadError('');if(firstLoad.current)setHasOlder((m.data?.length??0)===100);setMessages(previous=>mergeMessages(previous,m.data??[]));setQueued(q.data??[])}});return()=>{live=false}},[businessId,conversation.id,tick]);
 const latestMessage=messages.at(-1)?.id,latestQueued=queued[0]?.id;
 useEffect(()=>{if(loading)return;if(firstLoad.current||nearBottom.current){scrollToLatest(!firstLoad.current);firstLoad.current=false;}else setNewMessages(true);},[latestMessage,latestQueued,loading]);
 const assignedElsewhere=!!conversation.assigned_to&&conversation.assigned_to!==userId;
 const canReply=!!userId&&!assignedElsewhere;
 useEffect(()=>{
  let live=true;const db=getSupabase();
  if(!db||!canReply||conversation.channel!=='telegram'){setMediaAvailable(false);return;}
  db.rpc('support_inbox_media_available',{p_conversation_id:conversation.id}).then(({data,error})=>{if(live)setMediaAvailable(!error&&data===true);});
  return()=>{live=false;};
 },[businessId,conversation.id,conversation.channel,canReply,tick]);
 const captionLimit=attachment?INBOX_MEDIA_CAPTION_LIMIT:conversation.channel==='messenger'?2000:4096;
 const voice=useVoiceTyping({value:draft,onChange:editDraft,maxLength:captionLimit,disabled:!canReply||busy||checkingFile||!!deletingId});
 const canSend=canReply&&!busy&&!checkingFile&&!voice.active&&draft.length<=captionLimit&&(attachment?mediaAvailable:!!draft.trim());
 async function chooseAttachment(file:File){
  if(!mediaAvailable||!canReply||busy||checkingFile)return;
  setCheckingFile(true);setError('');setNotice('');
  try{
   const format=await inspectInboxMedia(file);
   editAttachment({file,format,requestId:crypto.randomUUID()});
  }catch(e){setError(e instanceof Error?e.message:'Could not open this file.');}
  finally{setCheckingFile(false);}
 }
 useEffect(()=>{const el=composerRef.current;if(el){el.style.height='auto';el.style.height=Math.min(el.scrollHeight,128)+'px';}},[draft,canReply]);
 const visibleMessages=messages.filter(m=>!m.deleted_at);
 const handleLabel=priorityReady?(assignedElsewhere?(role==='agent'?'Assigned to teammate':'Take over chat'):conversation.ai_paused&&conversation.assigned_to===userId?'Resume AI':'Take chat'):(conversation.ai_paused?'Resume AI':'Pause AI');
 const isResuming=handleLabel==='Resume AI';
 async function send(e:React.FormEvent){
  e.preventDefault();const db=getSupabase();if(!db||locked.current||voice.isActive()||!canSend||!requestId)return;
  locked.current=true;setBusy(true);setSending(true);setNotice('');setError('');
  if(attachment)onMediaSending(true);
  try{
   if(attachment){
    const path=inboxMediaPath(businessId,conversation.id,userId,attachment.requestId,attachment.format.extension);
    // Rechecking the exact queued request prevents a retry after a lost response
    // from uploading a second copy or sending another provider message.
    const {data:existing,error:lookupError}=await db.from('support_outbox').select('id')
     .eq('business_id',businessId).eq('conversation_id',conversation.id).eq('request_id',attachment.requestId).maybeSingle();
    if(lookupError)throw Error('Could not check the attachment queue. Try again.');
    if(!existing){
     setUploading(true);
     const uploadBody=attachment.file.type===attachment.format.mime?attachment.file:new Blob([attachment.file],{type:attachment.format.mime});
     const upload=await db.storage.from(INBOX_MEDIA_BUCKET).upload(path,uploadBody,{contentType:attachment.format.mime,upsert:false});
     if(upload.error&&!isDuplicateMediaUpload(upload.error))throw Error('Upload failed. Try again. If storage is full, wait for earlier attachments to clear.');
     setUploading(false);
     const {error}=await db.rpc('queue_support_media_reply',{p_conversation_id:conversation.id,p_caption:draft.trim(),
      p_request_id:attachment.requestId,p_filename:cleanMediaName(attachment.file.name),p_mime:attachment.format.mime});
     if(error)throw Error(error.message||'Could not queue attachment. Try again.');
    }
    setNotice('Attachment queued for delivery.');
   }else{
    const {error}=await db.rpc('queue_support_reply',{p_conversation_id:conversation.id,p_text:draft.trim(),p_request_id:requestId});
    if(error)throw error;
    setNotice('Reply queued for delivery.');
   }
   editDraft('',true);nearBottom.current=true;refresh();
  }catch(e){setError(e instanceof Error?e.message:typeof e==='object'&&e&&'message' in e?String(e.message):'Could not queue reply. Try again.')}
  finally{locked.current=false;setBusy(false);setSending(false);setUploading(false);if(attachment)onMediaSending(false);}
 }
 async function pause(){const db=getSupabase();if(!db||locked.current||!userId||(assignedElsewhere&&role==='agent'))return;locked.current=true;setBusy(true);setError('');try{const {error}=await db.rpc('set_support_pause',{p_conversation_id:conversation.id,p_paused:priorityReady?(assignedElsewhere||!conversation.assigned_to?true:!conversation.ai_paused):!conversation.ai_paused});if(error)throw error;refresh()}catch(e){setError(e instanceof Error?e.message:String(e))}finally{locked.current=false;setBusy(false)}}
 return <section className="inbox-thread" aria-label="Conversation">
  <header className="inbox-thread-header">
   <div className="inbox-thread-person"><button type="button" aria-label="Back to conversations" disabled={busy} onClick={back} className="inbox-icon-button inbox-back"><ChevronLeft size={22}/></button><span className="inbox-avatar">{initials(conversation.display_name)}<span className={`inbox-channel-mark channel-${channelClass(conversation.channel)}`} aria-hidden="true"><MessageCircle size={11}/></span></span><div className="min-w-0"><h3 ref={threadHeading} tabIndex={-1} className="truncate text-base font-bold text-ink focus:outline-none">{conversation.display_name||'Unnamed customer'}</h3><div className="inbox-thread-subline"><span>{channelName(conversation.channel)}</span><span className={`inbox-mode-badge ${conversation.ai_paused?'is-human':''}`}>{conversation.ai_paused?<UserRound size={12}/>:<Bot size={12}/>} {conversation.ai_paused?'AI paused':'AI not paused'}</span></div></div></div>
   <button type="button" disabled={busy||!userId||(assignedElsewhere&&role==='agent')} onClick={pause} className={`inbox-handoff ${isResuming?'is-resume':''}`}>{isResuming?<Play size={15}/>:<Pause size={15}/>} {handleLabel}</button>
  </header>
  {conversation.assigned_to&&<p className="inbox-assignment">{conversation.assigned_to===userId?'You are handling this chat.':'A teammate is handling this chat.'} {assignedElsewhere&&role==='agent'?'Ask an Owner or Admin to transfer it.':''}</p>}
  <div ref={messageScrollRef} onScroll={e=>{const el=e.currentTarget;nearBottom.current=el.scrollHeight-el.scrollTop-el.clientHeight<100;if(nearBottom.current)setNewMessages(false)}} className="inbox-message-scroll">
   {loading&&<p role="status" className="py-12 text-center text-sm text-subtle">Loading messages…</p>}
   {!loading&&!loadError&&!messages.some(m=>!m.deleted_at)&&!queued.length&&<p className="py-12 text-center text-sm text-subtle">No messages in this conversation yet.</p>}
   {hasOlder&&messages.length>0&&<button type="button" disabled={loadingOlder} onClick={()=>void loadOlder()} className="mx-auto block min-h-11 rounded-xl border border-line px-4 text-sm text-brand">{loadingOlder?'Loading older messages…':'Load older messages'}</button>}
   {visibleMessages.map((m,index)=><div key={m.id}>{(index===0||dayKey(m.created_at)!==dayKey(visibleMessages[index-1].created_at))&&<div className="inbox-date-divider"><span>{dateLabel(m.created_at)}</span></div>}<div className={`inbox-message-row ${m.direction==='outbound'?'is-outbound':''}`}><div className="inbox-message-bubble"><p className="inbox-message-text">{m.text}</p><div className="inbox-message-meta"><time dateTime={m.created_at}>{formatTime(m.created_at)}</time>{m.direction==='outbound'&&m.event_id.startsWith('outbox:')&&<span title="Published to chat or accepted by the messaging provider; this does not confirm it was read." className="inline-flex items-center gap-1"><CheckCircle2 size={12}/>Sent</span>}{m.direction==='outbound'&&userId&&(
     <details name="reply-actions" className="inbox-reply-actions">
      <summary aria-label="Reply options" className="inbox-icon-button list-none [&::-webkit-details-marker]:hidden">
       <MoreHorizontal size={20} aria-hidden="true"/>
      </summary>
      <button type="button" onClick={event=>{event.currentTarget.closest('details')?.removeAttribute('open');void copyReply(m.text);}} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-panel px-3 text-sm font-semibold text-ink"><Copy size={15} aria-hidden="true"/> Copy reply</button>
      <button type="button" disabled={busy} onClick={event=>{
       event.currentTarget.closest('details')?.removeAttribute('open');
       setDeletingId(m.id);
      }} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-panel px-3 text-sm font-semibold text-ink disabled:opacity-50">
       <Trash2 size={15} aria-hidden="true"/> Delete
      </button>
     </details>
    )}</div></div></div></div>)}
   {queued.map(q=><div key={q.id} className="inbox-message-row is-outbound"><div className="inbox-message-bubble is-queued"><p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-ink">{q.text}</p><p className="mt-2 text-xs text-amber-600">{q.status==='claimed'?'Sending…':q.status==='needs_review'?'Delivery unconfirmed — needs review':q.status==='queued'?'Waiting to send':'Status unavailable'}</p>{q.status==='needs_review'&&<p className="mt-1 text-xs text-subtle">The provider did not confirm delivery. Check the conversation in {channelName(conversation.channel)} before sending again to avoid a duplicate.</p>}</div></div>)}
  </div>
  {deletingId&&<div role="dialog" aria-modal="true" aria-label="Confirm delete message" className="mx-4 my-2 rounded-xl border border-rose-500/40 bg-panel p-4 text-sm"><p className="font-semibold text-ink">Delete this sent reply?</p><p className="mt-1 text-subtle">This hides the reply in BartaCare. A delivered copy may still be visible to the customer.</p><div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={()=>setDeletingId(null)} className="min-h-11 rounded-lg border border-line px-4">Cancel</button><button type="button" disabled={busy} onClick={()=>void deleteMessage(deletingId)} className="min-h-11 rounded-lg bg-rose-600 px-4 font-semibold text-white">{busy?'Deleting…':'Delete from inbox'}</button>{canDeleteOnTelegram&&<button type="button" disabled={busy} onClick={()=>void deleteMessage(deletingId,true)} className="min-h-11 rounded-lg border border-rose-500 px-4">Delete from Telegram and inbox</button>}</div></div>}
  {newMessages&&<button type="button" onClick={()=>scrollToLatest()} className="mx-auto my-2 min-h-10 rounded-full border border-brand px-4 text-sm text-brand">View latest messages ↓</button>}
  {loadError&&<p role="alert" className="mx-4 mt-2 text-sm text-rose-500">Could not refresh messages. <button type="button" onClick={refresh} className="underline">Try again</button></p>}
  {error&&<p role="alert" className="mx-4 mt-2 text-sm text-rose-500">{error}</p>}
  <div className="inbox-composer">
   <p role="status" aria-live="polite" className={notice?'mb-1.5 px-1 text-xs font-medium text-emerald-600 dark:text-emerald-400':'sr-only'}>{notice}</p>
   {!canReply?<p className="inbox-composer-note">{assignedElsewhere?'A teammate is handling this chat. '+(role==='agent'?'Ask an admin to transfer it.':'Take over chat to reply.'):'Verifying your access…'}</p>:(!conversation.ai_paused||!conversation.assigned_to)&&<p className="inbox-composer-note"><Bot size={14} className="shrink-0"/>{conversation.ai_paused?'Sending a reply assigns this chat to you.':'Sending a manual reply takes the chat and pauses AI.'}</p>}
   {attachment&&<div className="mb-2 flex min-w-0 items-center gap-2 rounded-xl border border-line bg-canvas p-2">
    <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-panel text-brand">{attachment.format.kind==='photo'?(attachmentPreview?<img src={attachmentPreview} alt="Selected photo" className="h-full w-full object-cover"/>:<ImageIcon size={23}/>):<Video size={23}/>}</span>
    <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-ink">{cleanMediaName(attachment.file.name)}</p><p className="mt-0.5 text-xs text-subtle">{attachment.format.kind==='photo'?'Photo':'Video'} · {(attachment.file.size/1048576).toFixed(2)} MB</p></div>
    <button type="button" aria-label="Remove attachment" title="Remove attachment" disabled={busy} onClick={()=>{editAttachment(undefined);setError('')}} className="inbox-icon-button"><X size={19}/></button>
   </div>}
   {attachment&&draft.length>captionLimit&&<p role="status" className="mb-2 text-xs text-rose-500">Shorten the caption to 1,024 characters, or remove the attachment.</p>}
   <input ref={fileInput} type="file" accept={INBOX_MEDIA_ACCEPT} className="hidden" aria-label="Choose photo or video" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void chooseAttachment(file);}}/>
   <form onSubmit={send} className="inbox-composer-form">
    <button type="button" aria-label="Attach photo or video" title={conversation.channel!=='telegram'?'Photo/video attachments: Telegram only':mediaAvailable?'Attach JPG, PNG or MP4':'Attachments unavailable for this chat'} disabled={!mediaAvailable||busy||checkingFile||!!attachment||voice.active} onClick={()=>fileInput.current?.click()} className="inbox-icon-button !min-w-11 disabled:opacity-40"><Paperclip size={20}/></button>
    <textarea ref={composerRef} aria-label="Reply" required={!attachment} maxLength={captionLimit} rows={1} disabled={busy||!canReply} value={draft} onChange={e=>editDraft(e.target.value)} onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();e.currentTarget.form?.requestSubmit();}}} placeholder={canReply?(attachment?'Add a caption (optional)…':'Write a reply…'):'Reply unavailable'} className="inbox-composer-input"/>
    <VoiceTypingControl voice={voice} disabled={!canReply||busy||checkingFile||!!deletingId}/>
    <button type="submit" aria-label={uploading?'Uploading attachment':sending?'Queueing reply':attachment?'Send attachment':'Send reply'} disabled={!canSend} className="inbox-send-button !flex !w-auto min-w-11 gap-1.5 px-3 font-semibold"><Send size={17}/><span className="hidden text-xs min-[360px]:inline">{uploading?'Uploading…':sending?'Queueing…':'Send'}</span></button>
   </form>
   <VoiceTypingStatus voice={voice}/>
   <div className="inbox-composer-footer"><span>{uploading?'Uploading attachment…':checkingFile?'Checking file…':draft.trim()||attachment?'Draft kept for this Inbox session':<span className="hidden md:inline">Ctrl/⌘ + Enter to send</span>}</span>{(draft.length>0||attachment)&&<span>{draft.length}/{captionLimit}</span>}</div>
   <p className="px-1 pt-0.5 text-[11px] text-subtle">{mediaAvailable?'Telegram only · JPG/PNG ≤5 MB · MP4 ≤20 MB':conversation.channel==='telegram'?'Attachments unavailable for this chat.':'Photo/video: Telegram only'}</p>
  </div>
 </section>
}

