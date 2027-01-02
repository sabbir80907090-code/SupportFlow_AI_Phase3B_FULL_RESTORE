import {createHmac,randomUUID,timingSafeEqual} from 'node:crypto';
import type {SupabaseClient} from '@supabase/supabase-js';
import {UUID,normalizeIdentifier,phoneVariants,ORDER_COUNT_STATUSES,PRODUCT_COUNT_FILTERS,formatOrderCount} from './admin-copilot';
import {canUseCopilot} from './copilot-access';
import {READ_TASKS,dateRange,type BusinessInput,type BusinessTask} from './copilot-business-commands';

type Ctx={database:Pick<SupabaseClient,'rpc'>;userDb:SupabaseClient;businessId:string;userId:string;secret:string};
type Row=Record<string,unknown>;
type Mutation={task:BusinessTask;id:string;before:Row|null;after:Row};
type Ticket=Mutation&{businessId:string;userId:string;expires:number};
type Label={label:string;value:string};
const ttl=600000;
const categories=['General','FAQ','Policies','Business Information','Shipping','Products','Other'];
const orderFields='id,order_number,customer_id,product_details,total_amount,currency,status';
const productFields='id,name,sku,price,currency,stock_quantity,updated_at';
const fullProductFields=productFields+',description,category,is_active';
const kbFields='id,title,category,content,updated_at';
const settingsFields='enabled,system_prompt,updated_at';
const text=(v:unknown,max:number,optional=false)=>{
 if(typeof v!=='string'||v.length>max||(!optional&&!v.trim()))throw Error('Invalid or missing field.');
 return v.trim();
};
const amount=(v:unknown,integer=false,optional=false)=>{
 if(optional&&(v===undefined||v===''))return null;
 const normalized=normalizeIdentifier(text(v,20));
 if(!/^\d+(?:\.\d{1,2})?$/.test(normalized))throw Error('Enter a non-negative amount.');
 const n=Number(normalized);
 if(!Number.isFinite(n)||n>2147483647||(integer&&!Number.isInteger(n)))throw Error('Amount is outside the supported range.');
 return n;
};
const scope=(ctx:Ctx,table:string,fields:string)=>ctx.userDb.from(table).select<string,Record<string,any>>(fields).eq('business_id',ctx.businessId);
async function exact(q:PromiseLike<{data:unknown;error:unknown}>):Promise<Row>{
 const {data,error}=await q;if(error||!Array.isArray(data)||data.length!==1)throw Error('No unique matching record. Check the identifier and workspace.');
 return data[0];
}
async function match(ctx:Ctx,table:string,fields:string,identifier:unknown,columns:string[]){
 const id=text(identifier,160);
 if(UUID.test(id))return exact(scope(ctx,table,fields).eq('id',id).limit(2));
 const found=new Map<string,Row>();
 for(const column of columns){
  const q=scope(ctx,table,fields);
  const v=column==='phone'||column==='sender_id'?phoneVariants(normalizeIdentifier(id)): [column==='order_number'?normalizeIdentifier(id).replace(/^#/,''):id];
  const {data,error}=await q.in(column,v).limit(2);
  if(error||!data)throw Error('Record lookup failed.');
  for(const row of data)found.set(row.id,row);
 }
 if(found.size!==1)throw Error('No unique matching record. Use its exact ID.');
 return [...found.values()][0];
}
async function historyChat(ctx:Ctx,identifier:unknown){
 const id=normalizeIdentifier(text(identifier,160));
 const fields='id,display_name,channel,sender_id';
 if(UUID.test(id))return exact(scope(ctx,'support_conversations',fields).eq('id',id).limit(2));
 const found=new Map<string,Row>();
 const add=(rows:Row[]|null,error:unknown)=>{
  if(error||!rows)throw Error('Chat lookup unavailable.');
  if(rows.length>20)throw Error('Too many matches; use the conversation ID.');
  for(const r of rows)found.set(String(r.id),r);
 };
 if(!id.startsWith('#')){
  const direct=await scope(ctx,'support_conversations',fields).in('sender_id',phoneVariants(id)).limit(21);
  add(direct.data,direct.error);
 }
 const orders=new Map<string,Row>();
 const collect=(rows:Row[]|null,error:unknown)=>{
  if(error||!rows||rows.length>20)throw Error('Too many matches or order lookup unavailable. Use a conversation ID.');
  for(const r of rows)orders.set(String(r.id),r);
 };
 const orderFields='id,source_channel,external_sender_id';
 const exactOrder=await scope(ctx,'orders',orderFields).eq('order_number',id.replace(/^#/,'')).limit(21);
 collect(exactOrder.data,exactOrder.error);
 if(!id.startsWith('#')){
  const phones=phoneVariants(id);
  const customers=await scope(ctx,'customers','id').in('phone',phones).limit(21);
  if(customers.error||!customers.data||customers.data.length>20)throw Error('Too many customer matches. Use a conversation ID.');
  if(customers.data.length){
   const linked=await scope(ctx,'orders',orderFields).in('customer_id',customers.data.map(c=>c.id)).limit(21);
   collect(linked.data,linked.error);
  }
  const delivery=await scope(ctx,'orders',orderFields).in('delivery_phone',phones).limit(21);
  collect(delivery.data,delivery.error);
 }
 if(orders.size>20)throw Error('Too many matches; use a conversation ID.');
 for(const order of orders.values()){
  if(!order.source_channel||!order.external_sender_id)continue;
  const chat=await scope(ctx,'support_conversations',fields).eq('channel',order.source_channel).eq('sender_id',order.external_sender_id).limit(21);
  add(chat.data,chat.error);
 }
 if(found.size!==1)throw Error('No unique chat found. Use the exact conversation ID or #order number.');
 return [...found.values()][0];
}
function mac(body:string,secret:string){return createHmac('sha256',secret).update('bartacare-business-action:v1:'+body).digest('base64url');}
export function signBusinessTicket(m:Mutation,ctx:Pick<Ctx,'businessId'|'userId'|'secret'>,now=Date.now()){
 const t:Ticket={...m,businessId:ctx.businessId,userId:ctx.userId,expires:now+ttl};
 const body=Buffer.from(JSON.stringify(t)).toString('base64url');
 return body+'.'+mac(body,ctx.secret);
}
export function readBusinessTicket(token:unknown,ctx:Pick<Ctx,'businessId'|'userId'|'secret'>,now=Date.now()):Ticket{
 if(typeof token!=='string'||token.length>100000)throw Error('Invalid approval.');
 const [body,sig,...extra]=token.split('.');
 if(extra.length||!body||!sig||!/^[\w-]+$/.test(body)||!/^[\w-]+$/.test(sig))throw Error('Invalid approval.');
 const expected=mac(body,ctx.secret);
 if(sig.length!==expected.length||!timingSafeEqual(Buffer.from(sig),Buffer.from(expected)))throw Error('Invalid approval.');
 const t=JSON.parse(Buffer.from(body,'base64url').toString()) as Ticket;
 if(t.businessId!==ctx.businessId||t.userId!==ctx.userId||!UUID.test(t.id)||!Number.isSafeInteger(t.expires)||t.expires<=now)throw Error('Approval expired or invalid.');
 return t;
}
const show=(row:Row|null)=>row?Object.entries(row).filter(([k])=>!['updated_at','id'].includes(k)).map(([label,v])=>({label,value:v==null?'—':String(v)})):[];
function signed(ctx:Ctx,m:Mutation,notice:string){
 return {reply:notice,targets:[],kind:'business-preview',businessApproval:{task:m.task,id:m.id,token:signBusinessTicket(m,ctx),before:show(m.before),after:show(m.after)}};
}
const result=(reply:string,items:Label[])=>({reply,targets:[],kind:'business-read',items});
const item=(label:string,value:unknown)=>({label,value:String(value)});
async function count(ctx:Ctx,table:string,status?:string,range?:ReturnType<typeof dateRange>,chat?:string){
 let q=ctx.userDb.from(table).select('id',{head:true,count:'exact'}).eq('business_id',ctx.businessId);
 if(status)q=q.eq('status',status);
 if(range)q=q.gte('created_at',range.start).lt('created_at',range.end);
 if(chat)q=q.eq('conversation_id',chat);
 if(table==='support_messages')q=q.is('deleted_at',null);
 const {count,error}=await q;if(error||typeof count!=='number'||!Number.isSafeInteger(count)||count<0)throw Error('Count unavailable.');
 return count;
}
async function read(ctx:Ctx,input:BusinessInput){
 const bn=input.language==='bn',tr=(en:string,ba:string)=>bn?ba:en;
 const n=(value:number)=>value.toLocaleString(bn?'bn-BD':'en-US');
 if(input.task==='product-count'){
  const filter=input.filter??'all';
  if(!PRODUCT_COUNT_FILTERS.includes(filter))throw Error('Unsupported product filter');
  let q=ctx.userDb.from('business_products').select('id',{head:true,count:'exact'}).eq('business_id',ctx.businessId);
  if(filter!=='all')q=q.eq('is_active',true);
  if(filter==='in-stock')q=q.gt('stock_quantity',0);
  if(filter==='out-of-stock')q=q.eq('stock_quantity',0);
  const {count:total,error}=await q;
  if(error||typeof total!=='number'||!Number.isSafeInteger(total)||total<0)throw Error('Product count unavailable.');
  const labels={all:tr('All saved products (including inactive)','সব সেভ করা পণ্য (নিষ্ক্রিয়সহ)'),active:tr('Active products','সক্রিয় পণ্য'),'in-stock':tr('Active products with known stock above zero','সক্রিয় পণ্য, জানা স্টক শূন্যের বেশি'),'out-of-stock':tr('Active products with stock exactly zero','সক্রিয় পণ্য, স্টক ঠিক শূন্য')};
  return result(labels[filter]+': '+n(total)+'.',[item(tr('Verified product count','যাচাইকৃত পণ্যের সংখ্যা'),n(total))]);
 }
 if(input.task==='customer-count'||input.task==='knowledge-count'||input.task==='conversation-count'||input.task==='message-count'){
  const sources={'customer-count':{table:'customers',label:tr('Saved customers','সেভ করা কাস্টমার')},'knowledge-count':{table:'knowledge_articles',label:tr('Knowledge articles','Knowledge আর্টিকেল')},'conversation-count':{table:'support_conversations',label:tr('Saved Inbox conversations','সেভ করা Inbox conversation')},'message-count':{table:'support_messages',label:tr('Visible non-deleted Inbox messages','দৃশ্যমান Inbox মেসেজ (ডিলিট করা বাদ)')}};
  const source=sources[input.task],total=await count(ctx,source.table);
  return result(source.label+': '+n(total)+'.',[item(source.label,n(total))]);
 }
 if(input.task==='order-count'){
  const status=input.status??'all';
  if(!ORDER_COUNT_STATUSES.includes(status))throw Error('Unsupported order status');
  const range=dateRange(input.from,input.to,input.dateTimezone),total=await count(ctx,'orders',status==='all'?undefined:status,range);
  const reply=formatOrderCount({status,language:bn?'bn':'en'},total);
  return result(reply+(range?tr(' Date range: ',' তারিখের সীমা: ')+range.label:''),[item(tr('Verified order count','যাচাইকৃত অর্ডারের সংখ্যা'),n(total)),item(tr('Order creation date','অর্ডার তৈরির তারিখ'),range?.label??tr('All time','সব সময়'))]);
 }
 if(input.task==='order-status'){
  const row=await match(ctx,'orders','id,order_number,status,total_amount,currency',input.identifier,['order_number']);
  return result(tr('Verified order status','যাচাইকৃত অর্ডার স্ট্যাটাস')+' #'+row.order_number+': '+row.status+'.',[item(tr('Order number','অর্ডার নম্বর'),row.order_number),item(tr('Status','স্ট্যাটাস'),row.status),item(tr('Order value, not payment','অর্ডার মূল্য, পেমেন্ট নয়'),row.total_amount==null?tr('Unknown','অজানা'):String(row.total_amount)+' '+String(row.currency))]);
 }
 if(input.task==='product-detail'){
  const row=await match(ctx,'business_products','id,name,sku,price,currency,stock_quantity,is_active',input.identifier,['sku','name']);
  return result(tr('Verified product','যাচাইকৃত পণ্য')+': '+row.name+'.',[item('SKU',row.sku??'—'),item(tr('Price','দাম'),String(row.price)+' '+String(row.currency)),item(tr('Stock','স্টক'),row.stock_quantity==null?tr('Unknown','অজানা'):row.stock_quantity),item(tr('Active status','সক্রিয় স্ট্যাটাস'),row.is_active===true?tr('Active','সক্রিয়'):row.is_active===false?tr('Inactive','নিষ্ক্রিয়'):tr('Unknown','অজানা'))]);
 }
 if(input.task==='knowledge-detail'){
  const row=await match(ctx,'knowledge_articles','id,title,category,content,source_filename',input.identifier,['title']);
  return result(tr('Stored Knowledge article','সেভ করা Knowledge আর্টিকেল')+': '+row.title+'.',[item(tr('Category','ক্যাটাগরি'),row.category),item(tr('Source filename','Source filename'),row.source_filename??'—'),item(tr('Stored content','সেভ করা তথ্য'),row.content)]);
 }

 if(input.task==='overview'){
  const stockQuery=ctx.userDb.from('business_products').select('id',{head:true,count:'exact'}).eq('business_id',ctx.businessId).eq('is_active',true).eq('stock_quantity',0);
  const [customers,products,orders,pending,confirmed,conversations,articles,stock]=await Promise.all([
   count(ctx,'customers'),count(ctx,'business_products'),count(ctx,'orders'),count(ctx,'orders','pending'),count(ctx,'orders','confirmed'),
   count(ctx,'support_conversations'),count(ctx,'knowledge_articles'),stockQuery
  ]);
  if(stock.error||typeof stock.count!=='number'||!Number.isSafeInteger(stock.count)||stock.count<0||pending+confirmed>orders)throw Error('Workspace data changed or unavailable. Try again.');
  const rate=orders===0?tr('Not applicable (no orders)','প্রযোজ্য নয় (অর্ডার নেই)'):((confirmed/orders)*100).toLocaleString(bn?'bn-BD':'en-US',{minimumFractionDigits:1,maximumFractionDigits:1})+'%';
  const items=[
   item(tr('Total orders','মোট অর্ডার'),n(orders)),item(tr('Pending orders','পেন্ডিং অর্ডার'),n(pending)),item(tr('Confirmed orders','কনফার্ম অর্ডার'),n(confirmed)),
   item(tr('Confirmed share of orders','অর্ডারের কনফার্ম হার'),rate),item(tr('Customers','কাস্টমার'),n(customers)),item(tr('Saved products','সেভ করা পণ্য'),n(products)),
   item(tr('Active products with zero stock','সক্রিয় পণ্য যার স্টক শূন্য'),n(stock.count)),item(tr('Inbox conversations','Inbox conversation'),n(conversations)),item(tr('Knowledge articles','Knowledge আর্টিকেল'),n(articles))
  ];
  const summary=tr('Verified snapshot of your selected workspace (all time).','নির্বাচিত Workspace-এর যাচাইকৃত সারাংশ (সব সময়)।');
  const guidance=[pending?tr('Review '+n(pending)+' pending orders.','পেন্ডিং '+n(pending)+'টি অর্ডার যাচাই করুন।'):'',stock.count?tr('Check '+n(stock.count)+' active products with zero stock.','শূন্য স্টকের '+n(stock.count)+'টি সক্রিয় পণ্য যাচাই করুন।'):''].filter(Boolean).join(' ');
  return result(summary+(guidance?' '+guidance:''),items);
 }
 if(input.task==='counts'){
  const [customers,products]=await Promise.all([count(ctx,'customers'),count(ctx,'business_products')]);
  return result('সঠিক Workspace-এর মোট সংখ্যা (সব Products সহ) / Workspace totals.',[item('Customers',customers),item('Products',products)]);
 }
 if(input.task==='report'){
  const range=dateRange(input.from,input.to,input.dateTimezone);
  const statuses=['pending','confirmed','cancelled','rejected'];
  const [total,...counts]=await Promise.all([count(ctx,'orders',undefined,range),...statuses.map(s=>count(ctx,'orders',s,range))]);
  if(counts.reduce((a,b)=>a+b,0)!==total)throw Error('Orders changed while reading. Try again.');
  const items=statuses.map((s,i)=>item(s,counts[i]));items.unshift(item(tr('Total orders','মোট অর্ডার'),n(total)),item(tr('Order creation date','অর্ডার তৈরির তারিখ'),range?.label??tr('All time','সব সময়')));
  const rate=(value:number)=>total===0?tr('Not applicable (no orders)','প্রযোজ্য নয় (অর্ডার নেই)'):(value/total*100).toLocaleString(bn?'bn-BD':'en-US',{minimumFractionDigits:1,maximumFractionDigits:1})+'%';
  items.push(item(tr('Confirmed share of orders','অর্ডারের কনফার্ম হার'),rate(counts[1])),item(tr('Cancelled or rejected share','বাতিল বা রিজেক্টের হার'),rate(counts[2]+counts[3])));

  if(counts[1]>5000)return result('৫,০০০-এর বেশি confirmed order; নির্ভুল মোট মূল্য পেতে ছোট date range দিন। / Narrow the date range for value totals.',items);
  const sums=new Map<string,bigint>();let missing=0,seen=0,last='';
  while(seen<counts[1]){
   let q=scope(ctx,'orders','id,total_amount,currency').eq('status','confirmed').order('id').limit(500);
   if(range)q=q.gte('created_at',range.start).lt('created_at',range.end);
   if(last)q=q.gt('id',last);
   const {data,error}=await q;if(error||!data||!data.length)throw Error('Report changed or unavailable. Try again.');
   for(const row of data){last=row.id;seen++;if(row.total_amount===null){missing++;continue;}const value=String(row.total_amount);if(!/^\d{1,12}(?:\.\d{1,2})?$/.test(value))throw Error('Invalid stored total.');const [whole,fraction='']=value.split('.');const cents=BigInt(whole)*BigInt(100)+BigInt(fraction.padEnd(2,'0'));sums.set(row.currency,(sums.get(row.currency)??BigInt(0))+cents);}
   if(seen>5000)throw Error('Report changed. Narrow the dates.');
  }
  if(seen!==counts[1]||await count(ctx,'orders','confirmed',range)!==seen)throw Error('Orders changed while reading. Try again.');
  for(const [currency,n] of sums)items.push(item('Confirmed order value · '+currency,(n/BigInt(100)).toString()+'.'+(n%BigInt(100)).toString().padStart(2,'0')));
  items.push(item('Confirmed orders with unknown amount',missing));
  return result(tr('Confirmed order value is not payments or actual revenue. Delivery, refund and payment data are not included in this report.','কনফার্ম অর্ডারের মূল্য পেমেন্ট বা প্রকৃত Revenue নয়। Delivery, refund ও payment তথ্য এই রিপোর্টে নেই।'),items);
 }
 if(input.task==='history'){
  const chat=await historyChat(ctx,input.identifier);
  const id=String(chat.id),total=await count(ctx,'support_messages',undefined,undefined,id);
  if(total>5000)return result('এই চ্যাটে ৫,০০০-এর বেশি visible message রয়েছে। সম্পূর্ণ বিশ্লেষণের জন্য Inbox ব্যবহার করুন; আংশিক ফলাফল দেখানো হয়নি।',[item('Chat',chat.display_name),item('Visible messages',total)]);
  const tags=[['Order/অর্ডার',/order|অর্ডার|কনফার্ম/i],['Delivery/ডেলিভারি',/deliver|shipping|ডেলিভারি|কুরিয়ার/i],['Payment/পেমেন্ট',/payment|pay|পেমেন্ট|টাকা|বিকাশ/i],['Stock/স্টক',/stock|available|স্টক|পাওয়া/i],['Complaint/অভিযোগ',/complaint|problem|refund|দুঃখিত|অভিযোগ|সমস্যা|ফেরত/i]] as const;
  const hits=tags.map(()=>0);let inbound=0,outbound=0,seen=0,first='',lastDate='',cursor='';
  // Full visible history (within cap). Only aggregate topic mentions, never send transcripts to a provider.
  while(seen<total){
   let q=scope(ctx,'support_messages','id,direction,text,created_at').eq('conversation_id',id).is('deleted_at',null).order('id').limit(200);
   if(cursor)q=q.gt('id',cursor);
   const {data,error}=await q;if(error||!data?.length)throw Error('Chat history changed or unavailable.');
   for(const m of data){cursor=m.id;seen++;if(!first||m.created_at<first)first=m.created_at;if(m.created_at>lastDate)lastDate=m.created_at;if(m.direction==='inbound')inbound++;else if(m.direction==='outbound')outbound++;tags.forEach(([,re],i)=>{if(re.test(m.text))hits[i]++;});}
   if(seen>5000)throw Error('History changed while reading.');
  }
  if(seen!==total||await count(ctx,'support_messages',undefined,undefined,id)!==seen)throw Error('History changed. Try again.');
  return result('সকল দৃশ্যমান মেসেজের keyword-ভিত্তিক বিশ্লেষণ; বিষয় উল্লেখের সংখ্যা, ঘটনার প্রমাণ নয়। Deleted messages বাদ। External AI provider-এ chat পাঠানো হয়নি।',[item('Customer',chat.display_name),item('Channel',chat.channel),item('Messages analyzed',seen),item('Customer messages',inbound),item('Business messages',outbound),item('First message',first||'—'),item('Latest message',lastDate||'—'),...tags.map(([label],i)=>item(label,hits[i]))]);
 }
 if(input.task==='product-list'){
  const bn=input.language==='bn';
  const tr=(en:string,ba:string)=>bn?ba:en;
  const {data,error}=await scope(ctx,'business_products','id,name,sku,price,currency,stock_quantity,is_active').order('name').order('id').limit(101);
  if(error||!data)throw Error(tr('Product list unavailable.','পণ্যের তালিকা পাওয়া যাচ্ছে না।'));
  const limited=data.length>100, rows=data.slice(0,100);
  const reply=limited?tr('Showing the first 100 products. Open Products for the full list.','প্রথম ১০০টি পণ্য দেখানো হচ্ছে। সম্পূর্ণ তালিকার জন্য Products খুলুন।'):rows.length?tr('Products in this workspace: '+rows.length+'.','এই Workspace-এ '+rows.length.toLocaleString('bn-BD')+'টি পণ্য আছে।'):tr('No products are saved in this workspace.','এই Workspace-এ কোনো পণ্য সেভ করা নেই।');
  return result(reply,rows.map(r=>item(r.name,[r.sku?('SKU: '+r.sku):null,tr('Price: ','দাম: ')+r.price+' '+r.currency,tr('Stock: ','স্টক: ')+(r.stock_quantity==null?tr('Unknown','অজানা'):String(r.stock_quantity)),r.is_active===true?tr('Active','সক্রিয়'):r.is_active===false?tr('Inactive','নিষ্ক্রিয়'):tr('Status unknown','স্ট্যাটাস অজানা')].filter(Boolean).join(' · '))));
 }
 if(input.task==='knowledge-files'){
  const bn=input.language==='bn',tr=(en:string,ba:string)=>bn?ba:en;
  const total=await count(ctx,'knowledge_articles');
  if(total>5000)return result(tr('More than 5,000 articles; open Knowledge for a complete source list. No partial file count was presented.','৫,০০০-এর বেশি আর্টিকেল আছে। সম্পূর্ণ তালিকার জন্য Knowledge খুলুন। আংশিক ফাইল সংখ্যা দেখানো হয়নি।'),[item(tr('Total articles','মোট আর্টিকেল'),total)]);
  const names=new Map<string,number>();let seen=0,last='',withoutSource=0;
  while(seen<total){
   let q=scope(ctx,'knowledge_articles','id,source_filename').order('id').limit(500);
   if(last)q=q.gt('id',last);
   const {data,error}=await q;
   if(error||!data?.length)throw Error(tr('Knowledge source list unavailable. Try again.','Knowledge-এর source তালিকা পাওয়া যাচ্ছে না। আবার চেষ্টা করুন।'));
   for(const row of data){
    if(typeof row.id!=='string'||row.id===last)throw Error('Knowledge source list changed. Try again.');
    last=row.id;seen++;
    const source=typeof row.source_filename==='string'?row.source_filename.trim():'';
    if(source)names.set(source,(names.get(source)??0)+1);else withoutSource++;
   }
   if(seen>total)throw Error('Knowledge source list changed. Try again.');
  }
  if(seen!==total||await count(ctx,'knowledge_articles')!==total)throw Error('Knowledge source list changed. Try again.');
  const rows=[...names.entries()].sort(([a],[b])=>a.localeCompare(b)).slice(0,100);
  const items=rows.map(([name,n])=>item(name,tr(n+' linked article(s)',n.toLocaleString('bn-BD')+'টি সংযুক্ত আর্টিকেল')));
  if(withoutSource)items.push(item(tr('Articles without a saved source filename','Source filename ছাড়া আর্টিকেল'),withoutSource));
  const reply=names.size
   ?tr('Knowledge Base has '+names.size+' distinct saved source filename(s). Original file storage is not verified.','Knowledge Base-এ '+names.size.toLocaleString('bn-BD')+'টি ভিন্ন source filename সেভ আছে। মূল ফাইলের storage যাচাই করা হয়নি।')
   :tr('No source filenames are saved in Knowledge Base.','Knowledge Base-এ কোনো source filename সেভ নেই।');
  return result(reply+(names.size>100?tr(' Showing the first 100 filenames.',' প্রথম ১০০টি filename দেখানো হচ্ছে।'):''),items);
 }
 if(input.task==='knowledge-list'){
  const {data,error}=await scope(ctx,'knowledge_articles','id,title,category').order('title').limit(101);
  if(error||!data)throw Error('Knowledge list unavailable.');
  return result('Knowledge Base · '+(data.length>100?'First 100 articles; use Knowledge for the full list.':data.length+' articles.'),data.slice(0,100).map(r=>item(r.title,r.category+' · '+r.id)));
 }
 throw Error('Unsupported read action.');
}
// Avoid repeat manual creates without a distinct SKU. The catalogue's unique
// SKU constraint remains authoritative; a retry of the same approval uses its ID.
async function ensureNewProduct(ctx:Ctx,after:Row){
 let q=scope(ctx,'business_products','id');
 if(typeof after.sku==='string'&&after.sku)q=q.eq('sku',after.sku);
 else q=q.eq('name',after.name).eq('currency',after.currency);
 const {data,error}=await q.limit(1);
 if(error||!data)throw Error('Could not check for existing products.');
 if(data.length)throw Error('A matching product already exists. Edit it, or use a distinct SKU for a variant.');
}
export async function previewBusiness(ctx:Ctx,input:BusinessInput){
 if(!input||typeof input.task!=='string')throw Error('Select a business task.');
 if(READ_TASKS.has(input.task))return read(ctx,input);
 const task=input.task;
 if(task==='order-create'){
  const customer=input.identifier?.trim()?await match(ctx,'customers','id,name,phone',input.identifier,['phone']):null;
  const currency=text(input.currency||'BDT',3).toUpperCase();if(!/^[A-Z]{3}$/.test(currency))throw Error('Use a three-letter currency.');
  const after={customer_id:customer?.id??null,product_details:text(input.details,4000),total_amount:amount(input.amount,false,true),currency,status:'pending'};
  return signed(ctx,{task,id:randomUUID(),before:null,after},'Create a manual pending order'+(customer?' for '+customer.name:' without a linked customer')+'. No stock reservation or payment confirmed.');
 }
 if(task==='order-confirm'||task==='order-cancel'){
  const before=await match(ctx,'orders',orderFields,input.identifier,['order_number']);
  if(task==='order-confirm'&&before.status!=='pending'||task==='order-cancel'&&!['pending','confirmed'].includes(String(before.status)))throw Error('Order status does not allow this action.');
  return signed(ctx,{task,id:String(before.id),before,after:{status:task==='order-confirm'?'confirmed':'cancelled'}},'Review order status change. It does not send messages, refund payment, or change stock.');
 }
 if(task==='product-add'||task==='product-edit'){
  const member=await scope(ctx,'business_members','role').eq('user_id',ctx.userId).maybeSingle();
  if(member.error||!['owner','admin'].includes(String(member.data?.role)))throw Error('Only an owner or admin may add or edit product details.');
  const creating=task==='product-add';
  const before=creating?null:await match(ctx,'business_products',fullProductFields,input.identifier,['sku','name']);
  const after:Row={};
  if(creating||input.value!==undefined)after.name=text(input.value,160);
  if(creating||input.amount!==undefined)after.price=amount(input.amount);
  if(creating||input.currency!==undefined){const c=text(input.currency||'BDT',3).toUpperCase();if(!/^[A-Z]{3}$/.test(c))throw Error('Use a three-letter currency.');after.currency=c;}
  if(creating||input.stock!==undefined)after.stock_quantity=amount(input.stock,true,true);
  for(const [field,value,max] of [['sku',input.sku,80],['category',input.category,100],['description',input.details,5000]] as const){
   if(creating||value!==undefined)after[field]=value===undefined?null:text(value,max,true)||null;
  }
  if(creating||input.active!==undefined){
   if(input.active!==undefined&&!['true','false'].includes(input.active))throw Error('Choose an active or inactive product.');
   after.is_active=input.active!=='false';
  }
  if(!Object.keys(after).length)throw Error('Specify at least one product field to change.');
  if(creating)await ensureNewProduct(ctx,after);
  const bn=input.language==='bn';
  return signed(ctx,{task,id:before?String(before.id):randomUUID(),before,after},creating?(bn?'নতুন পণ্যটি যাচাই করুন। অনুমোদনের পর Products-এ সেভ হবে।':'Review the new product. It will be saved to Products only after approval.'):(bn?'পণ্যের পরিবর্তন যাচাই করুন। ছবি ও আগের অর্ডার অপরিবর্তিত থাকবে।':'Review the catalogue change. Existing photos and orders are unchanged.'));
 }
 if(task==='price'||task==='stock'){
  const before=await match(ctx,'business_products',productFields,input.identifier,['sku','name']);
  const after=task==='price'?{price:amount(input.value)}:{stock_quantity:amount(input.value,true)};
  return signed(ctx,{task,id:String(before.id),before,after},'Review the exact catalogue change. Existing order totals are not changed.');
 }
 if(task==='knowledge-add'||task==='knowledge-edit'||task==='knowledge-delete'){
  const before=task==='knowledge-add'?null:await match(ctx,'knowledge_articles',kbFields,input.identifier,['title']);
  const after:Row=task==='knowledge-delete'?{}:{title:text(input.value,160),content:text(input.details,12000),category:text(input.category||'General',40)};
  if(task!=='knowledge-delete'&&!categories.includes(String(after.category)))throw Error('Invalid knowledge category.');
  return signed(ctx,{task,id:before?String(before.id):randomUUID(),before,after},task==='knowledge-delete'?'Delete this exact article permanently after approval.':'Review the knowledge article. Customer AI may use the new content.');
 }
 if(task==='ai-enabled'||task==='ai-prompt'){
  const {data,error}=await scope(ctx,'support_ai_settings',settingsFields).maybeSingle();if(error)throw Error('Settings unavailable.');
  if(task==='ai-enabled'&&!['true','false'].includes(String(input.value)))throw Error('Select on or off.');
  const after=task==='ai-enabled'?{enabled:input.value==='true'}:{system_prompt:text(input.details,8000,true)};
  return signed(ctx,{task,id:ctx.businessId,before:data,after},'Review AI settings. This changes customer AI behaviour, not provider keys or access roles.');
 }
 throw Error('Unsupported business task.');
}
const matches=(row:Row,expected:Row)=>Object.entries(expected).every(([k,v])=>Object.is(row[k],v));
export async function approveBusiness(ctx:Ctx,token:unknown){
 const t=readBusinessTicket(token,ctx);
 const member=await scope(ctx,'business_members','role').eq('user_id',ctx.userId).maybeSingle();
 if(member.error||!canUseCopilot(member.data?.role))throw Error('Copilot access changed.');
 if((t.task==='product-add'||t.task==='product-edit')&&!['owner','admin'].includes(String(member.data?.role)))throw Error('Only an owner or admin may add or edit product details.');
 const done=(detail:string)=>({reply:detail,kind:'business-read',targets:[],items:[item('Record ID',t.id),...(t.before?.name?[item('Product',t.before.name)]:[]),...(t.before?.order_number?[item('Order',t.before.order_number)]:[]),...(t.task==='knowledge-delete'?[item('Deleted article',t.before?.title??t.id)]:show(t.after))]});
 const table=t.task.startsWith('order-')?'orders':t.task==='price'||t.task==='stock'||t.task==='product-add'||t.task==='product-edit'?'business_products':t.task.startsWith('knowledge-')?'knowledge_articles':'support_ai_settings';
 const fields=table==='orders'?orderFields:table==='business_products'?(t.task==='product-add'||t.task==='product-edit'?fullProductFields:productFields):table==='knowledge_articles'?kbFields:settingsFields;
 const key=table==='support_ai_settings'?'business_id':'id';
 const current=async()=>{const {data,error}=await scope(ctx,table,fields).eq(key,t.id).maybeSingle();if(error)throw Error('Cannot verify record.');return data as Row|null;};
 const row=await current();
 if(t.task==='knowledge-delete'&&!row)return done('Article no longer exists.');
 if(row&&matches(row,t.after)&&t.task!=='knowledge-delete')return done('Verified: requested values are already saved.');
 if(member.data?.role==='agent'){
  // Only the verified ticket supplies mutation parameters. The server-only RPC
  // rechecks membership under lock without expanding Dashboard RLS permissions.
  if(t.before!==null&&(!row||!matches(row,t.before))||t.before===null&&row)
   throw Error('Record changed. Make a fresh preview.');
  const {error}=await ctx.database.rpc('copilot_moderator_apply',{
   p_business_id:ctx.businessId,p_actor:ctx.userId,p_task:t.task,p_id:t.id,
   p_before:t.before,p_after:t.after
  });
  if(error)throw Error('Copilot change not confirmed. Check the record and refresh the preview.');
 }else if(t.before===null){
  if(row)throw Error('Record changed. Make a fresh preview.');
  if(t.task==='product-add')await ensureNewProduct(ctx,t.after);
  const {error}=t.task==='order-create'
   ?await ctx.userDb.rpc('copilot_create_manual_order',{p_business_id:ctx.businessId,p_order_id:t.id,p_customer_id:t.after.customer_id,p_product_details:t.after.product_details,p_total_amount:t.after.total_amount,p_currency:t.after.currency})
   :await ctx.userDb.from(table).insert({...t.after,business_id:ctx.businessId,[key]:t.id});
  if(error){const actual=await current();if(!actual||!matches(actual,t.after))throw Error('Save not confirmed. Retry the same preview or check the source screen.');}
 }else{
  if(!row||!matches(row,t.before))throw Error('Record changed. Make a fresh preview.');
  if(t.task==='order-confirm'||t.task==='order-cancel'){
   const call=t.task==='order-confirm'?await ctx.userDb.rpc('decide_order',{p_order_id:t.id,p_decision:'confirmed'}):await ctx.userDb.rpc('copilot_cancel_order',{p_business_id:ctx.businessId,p_order_id:t.id,p_expected_status:t.before.status});
   if(call.error){const actual=await current();if(!actual||!matches(actual,t.after))throw Error(t.task==='order-cancel'?'Cancel could not be confirmed. Cancel migration must be installed; check Orders.':'Confirm could not be verified; check Orders.');}
  }else{
   const base=ctx.userDb.from(table);
   let q=(t.task==='knowledge-delete'?base.delete():base.update({...t.after,updated_at:new Date().toISOString()})).eq('business_id',ctx.businessId).eq(key,t.id).eq('updated_at',t.before.updated_at);
   if(t.task==='product-edit')for(const [field,value] of Object.entries(t.before)){
    if(field!=='id'&&field!=='updated_at')q=value===null?q.is(field,null):q.eq(field,value);
   }
   const {data,error}=await q.select(key);
   if(error||!data||data.length!==1)throw Error('No verified change. Check the source screen and make a fresh preview.');
  }
 }
 const actual=await current();
 if(t.task==='knowledge-delete'?actual!==null:!actual||!matches(actual,t.after))throw Error('Saved state could not be verified. Check the source screen.');
 return done(t.task==='knowledge-delete'?'Knowledge article deleted and verified.':'Saved and verified in your workspace.'+(t.task==='order-create'?' Order #'+actual?.order_number:''));
}
