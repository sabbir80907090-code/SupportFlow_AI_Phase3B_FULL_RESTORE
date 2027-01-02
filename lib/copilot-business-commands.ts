// Deliberately bounded grammar. Unrecognized qualifiers must not trigger a mutation.
export type BusinessTask='overview'|'counts'|'report'|'history'|'knowledge-list'|'knowledge-files'|'product-list'|'product-count'|'product-detail'|'customer-count'|'order-count'|'order-status'|'knowledge-count'|'knowledge-detail'|'conversation-count'|'message-count'|'order-create'|'order-confirm'|'order-cancel'|'price'|'stock'|'product-add'|'product-edit'|'knowledge-add'|'knowledge-edit'|'knowledge-delete'|'ai-enabled'|'ai-prompt';
export type BusinessInput={task:BusinessTask;identifier?:string;value?:string;details?:string;amount?:string;currency?:string;category?:string;sku?:string;stock?:string;active?:string;from?:string;to?:string;dateTimezone?:'Asia/Dhaka';language?:'bn'|'en';status?:'all'|'pending'|'confirmed'|'cancelled'|'rejected';filter?:'all'|'active'|'in-stock'|'out-of-stock'};
export const READ_TASKS=new Set<BusinessTask>(['overview','counts','report','history','knowledge-list','knowledge-files','product-list','product-count','product-detail','customer-count','order-count','order-status','knowledge-count','knowledge-detail','conversation-count','message-count']);
export function recognizeBusinessCommand(raw:string):BusinessInput|null{
 const s=raw.normalize('NFKC').replace(/[০-৯]/g,d=>String('০১২৩৪৫৬৭৮৯'.indexOf(d))).trim().replace(/[?।!]+$/,'').trim();
 const lower=s.toLowerCase();
 // Natural read-only questions: exact bounded grammar, no model or implicit writes.
 // Preserve unsupported filters/mixed commands instead of returning an unfiltered list.
 const q=lower.replace(/\s+/g,' ').trim();
 const language=/[\u0980-\u09ff]/.test(q)?'bn':'en';
 const product='(?:products?|পণ্য(?:গুলো|গুলি)?|প্রোডাক্ট(?:গুলো|গুলি)?|প্রডাক্ট(?:গুলো|গুলি)?|প্রোডাট(?:গুলো|গুলি)?)';
 const knowledge='(?:knowledge\\s*base|knowledge|নলেজ\\s*বেস|নলেজ|জ্ঞানভান্ডার)';
 const which='(?:কি\\s*কি|কী\\s*কী|কোন\\s*কোন|কোনগুলো|কোনগুলি)';
 const current='(?:বর্তমানে |এখন |বর্তমান )?';
 const intro='(?:(?:তুমি|আমার|আমাদের|আপনার) )?';
 const file='(?:files?|documents?|ফাইল(?:গুলো|গুলি)?|ডকুমেন্ট(?:গুলো|গুলি)?)';
 const saved='(?:(?:save|saved|সেভ|সংরক্ষিত|জমা) )?';
 if(new RegExp('^'+intro+current+product+' '+current+which+' আছে$','i').test(q)
   ||new RegExp('^'+intro+current+which+' '+product+' আছে$','i').test(q)
   ||new RegExp('^'+intro+current+product+'(?: এর|ের)? (?:তালিকা|লিস্ট)(?: (?:দেখাও|দেখান|বলো|বলুন|দাও|দিন))?$','i').test(q)
   ||/^(?:(?:show|list|display) (?:me )?(?:(?:all|my|our|current) )?products|(?:what|which) products (?:do (?:i|we) have|are (?:currently )?(?:there|listed|saved))|product list|all products)$/.test(q))return {task:'product-list',language};
 if(new RegExp('^'+intro+current+knowledge+'(?:-?(?:এ|তে|এর)| (?:এ|তে|এর))? '+current+which+' '+file+' '+saved+'আছে$','i').test(q)
   ||new RegExp('^'+intro+current+knowledge+'(?:-?(?:এ|তে|এর)| (?:এ|তে|এর))? '+current+file+' '+which+' '+saved+'আছে$','i').test(q)
   ||new RegExp('^'+intro+current+which+' '+file+' '+knowledge+'(?:-?(?:এ|তে)| (?:এ|তে))? '+saved+'আছে$','i').test(q)
   ||/^(?:(?:show|list|display) (?:me )?(?:all )?(?:(?:the|my|our) )?knowledge(?: base)? (?:files|documents)|knowledge(?: base)? (?:files|documents)|(?:what|which) (?:files|documents) (?:are (?:currently )?(?:saved|stored|uploaded|listed) in|are in) (?:the |my |our )?knowledge(?: base)?)$/.test(q))return {task:'knowledge-files',language};
 if(new RegExp('^'+intro+current+knowledge+'(?:-?(?:এ|তে|এর)| (?:এ|তে|এর))? '+current+which+'(?: (?:articles?|আর্টিকেল|তথ্য))? আছে$','i').test(q)
   ||/^(?:(?:show|list|display) (?:me )?(?:all )?knowledge(?: base)? articles|what articles are (?:saved|stored) in (?:the |my )?knowledge base)$/.test(q))return {task:'knowledge-list'};

 // A common simple count needs no provider. A named workspace remains for
 // the guarded AI read path, rather than silently discarding the name.
 const customer='(?:customers?|কাস্টমার(?:গুলো|গুলি)?|গ্রাহক(?:গুলি|গুলো)?)';
 const countSubject=(subject:string)=>new RegExp('^(?:(?:how many|total|count|number of) '+subject+'(?: (?:are there|do i have|do we have))?|(?:মোট )?'+subject+'(?: সংখ্যা| কত(?:\\s*(?:টি|টা))?| কয়(?:\\s*(?:টি|টা))?| কয়(?:\\s*(?:টি|টা))?)(?: আছে)?|(?:কয়|কয়|কত|কতো)\\s*(?:টি|টা)? '+subject+'(?: আছে)?)$','i').test(q);
 if(countSubject(product))return {task:'product-count',filter:'all',language};
 if(countSubject(customer))return {task:'customer-count',language};
 if(/^(?:(?:how many|total|count|number of) (?:customers|products|customers and products)(?: (?:are there|do i have))?|(?:মোট )?(?:customer|customers|product|products|কাস্টমার|প্রোডাক্ট|পণ্য)(?: সংখ্যা| কত(?:টি|টা)?| কয়(?:টি|টা)?| কয়(?:টি|টা)?)(?: আছে)?|(?:কয়টা|কয়টা|কতটা|কতটি) (?:customer|customers|product|products|কাস্টমার|প্রোডাক্ট|পণ্য)(?: আছে)?)$/i.test(s))return {task:'counts'};
 if(/^(?:sales|sales report|revenue|revenue report|order report|বিক্রির রিপোর্ট|সেলস রিপোর্ট|অর্ডার রিপোর্ট|মোট বিক্রি|মোট revenue)$/.test(lower))return {task:'report'};
 let m=s.match(/^(?:order report|sales report|revenue report|অর্ডার রিপোর্ট|সেলস রিপোর্ট)\s+(\d{4}-\d{2}-\d{2})\s+(?:to|থেকে)\s+(\d{4}-\d{2}-\d{2})$/i);
 if(m)return {task:'report',from:m[1],to:m[2]};
 m=s.match(/^(?:confirm|cancel) (?:order )?#?(\d{1,20})$/i);
 if(m)return {task:lower.startsWith('confirm')?'order-confirm':'order-cancel',identifier:m[1]};
 m=s.match(/^(?:অর্ডার|order)\s+#?(\d{1,20})(?:-টি|টি|টা)?\s+(কনফার্ম|confirm|বাতিল|cancel|ক্যানসেল|ক্যান্সেল)(?:\s+(?:করো|করুন|করে দাও))?$/i);
 if(m)return {task:/^(কনফার্ম|confirm)$/i.test(m[2])?'order-confirm':'order-cancel',identifier:m[1]};
 m=s.match(/^#?(\d{1,20})(?: নম্বর(?:ের)?)? (?:অর্ডার|order)(?:টি|টা)? (কনফার্ম|confirm|বাতিল|cancel|ক্যানসেল|ক্যান্সেল) (?:করো|করুন|করে দাও)$/i);
 if(m)return {task:/^(কনফার্ম|confirm)$/i.test(m[2])?'order-confirm':'order-cancel',identifier:m[1]};
 m=s.match(/^set (price|stock) (?:of )?(.{1,160}?) to (\d+(?:\.\d{1,2})?)$/i);
 if(m)return {task:m[1].toLowerCase() as 'price'|'stock',identifier:m[2],value:m[3]};
 m=s.match(/^(.{1,160}?)(?:-এর| এর) (দাম|স্টক) (\d+(?:\.\d{1,2})?) (?:করো|করুন|করে দাও)$/);
 if(m)return {task:m[2]==='দাম'?'price':'stock',identifier:m[1],value:m[3]};
 m=s.match(/^(?:analyze chat|analyse chat|chat history|চ্যাট বিশ্লেষণ|চ্যাট হিস্ট্রি) (#?\+?[0-9a-f-]{6,36})$/i);
 if(m)return {task:'history',identifier:m[1]};
 // Structured chat syntax allows full text without sending private business data to a model.
 // Fully specified common create command, handled without an AI provider.
 const add=raw.trim().match(/^(.{1,160}?),\s*(?:দাম|price)\s*[:=]?\s*([০-৯0-9]+(?:\.[০-৯0-9]{1,2})?)\s*(?:টাকা|BDT)?\s*,\s*(?:স্টক|stock)\s*[:=]?\s*([০-৯0-9]+)\s*,\s*(?:যোগ করো|যোগ করুন|অ্যাড করো|এড করো|add product)[।!.]?$/i);
 if(add)return {task:'product-add',value:add[1].trim(),amount:add[2],stock:add[3],currency:'BDT',language};
 const parts=raw.trim().split('|').map(v=>v.trim());
 if(parts.length===4&&/^(add product|পণ্য যোগ)$/i.test(parts[0]))return {task:'product-add',value:parts[1],amount:parts[2],stock:parts[3],currency:'BDT',language};
 if(parts.length===5&&/^(create order|অর্ডার তৈরি)$/i.test(parts[0]))return {task:'order-create',identifier:parts[1],details:parts[2],amount:parts[3],currency:parts[4]};
 if(parts.length===4&&/^(add knowledge|knowledge যোগ)$/i.test(parts[0]))return {task:'knowledge-add',value:parts[1],category:parts[2],details:parts[3]};
 if(parts.length===5&&/^(edit knowledge|knowledge সম্পাদনা)$/i.test(parts[0]))return {task:'knowledge-edit',identifier:parts[1],value:parts[2],category:parts[3],details:parts[4]};
 m=raw.trim().match(/^(?:delete knowledge|knowledge মুছুন)\s*:\s*(.{1,160})$/i);
 if(m)return {task:'knowledge-delete',identifier:m[1]};
 m=raw.trim().match(/^(?:set ai instructions|AI নির্দেশনা)\s*:\s*([\s\S]*)$/i);
 if(m)return {task:'ai-prompt',details:m[1]};
 if(/^(?:AI চালু করো|AI চালু করুন|AI বন্ধ করো|AI বন্ধ করুন)$/i.test(s))return {task:'ai-enabled',value:/চালু/.test(s)?'true':'false'};
 if(/^(?:knowledge base|list knowledge|নলেজ বেস|Knowledge list)$/i.test(s))return {task:'knowledge-list'};
 if(/^(?:enable automatic replies|disable automatic replies|AI auto reply (?:on|off))$/i.test(s))return {task:'ai-enabled',value:/^(enable)| on$/i.test(s)?'true':'false'};
 return null;
}
export function dateRange(from:unknown,to:unknown,timezone?:unknown){
 if(timezone!==undefined&&timezone!=='Asia/Dhaka')throw Error('Unsupported date timezone.');
 if((from===undefined||from==='')&&(to===undefined||to===''))return null;
 if(typeof from!=='string'||typeof to!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to))throw Error('Enter both dates (YYYY-MM-DD).');
 const start=new Date(from+'T00:00:00Z'),end=new Date(to+'T00:00:00Z');
 if(!Number.isFinite(+start)||!Number.isFinite(+end)||start.toISOString().slice(0,10)!==from||end.toISOString().slice(0,10)!==to||+end<+start||+end-+start>365*86400000)throw Error('Invalid date range; use up to 366 calendar days.');
 const offset=timezone==='Asia/Dhaka'?6*60*60000:0;
 return {start:new Date(+start-offset).toISOString(),end:new Date(+end+86400000-offset).toISOString(),label:from+' – '+to+' ('+(timezone??'UTC')+')'};
}
