// Deliberately bounded grammar. Unrecognized qualifiers must not trigger a mutation.
export type BusinessTask='counts'|'report'|'history'|'knowledge-list'|'order-create'|'order-confirm'|'order-cancel'|'price'|'stock'|'knowledge-add'|'knowledge-edit'|'knowledge-delete'|'ai-enabled'|'ai-prompt';
export type BusinessInput={task:BusinessTask;identifier?:string;value?:string;details?:string;amount?:string;currency?:string;category?:string;from?:string;to?:string};
export const READ_TASKS=new Set<BusinessTask>(['counts','report','history','knowledge-list']);
export function recognizeBusinessCommand(raw:string):BusinessInput|null{
 const s=raw.normalize('NFKC').replace(/[০-৯]/g,d=>String('০১২৩৪৫৬৭৮৯'.indexOf(d))).trim().replace(/[?।!]+$/,'').trim();
 const lower=s.toLowerCase();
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
 const parts=raw.trim().split('|').map(v=>v.trim());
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
export function dateRange(from:unknown,to:unknown){
 if((from===undefined||from==='')&&(to===undefined||to===''))return null;
 if(typeof from!=='string'||typeof to!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to))throw Error('Enter both dates (YYYY-MM-DD).');
 const start=new Date(from+'T00:00:00Z'),end=new Date(to+'T00:00:00Z');
 if(!Number.isFinite(+start)||!Number.isFinite(+end)||start.toISOString().slice(0,10)!==from||end.toISOString().slice(0,10)!==to||+end<+start||+end-+start>365*86400000)throw Error('Invalid date range; use up to 366 calendar days.');
 return {start:start.toISOString(),end:new Date(+end+86400000).toISOString(),label:from+' – '+to+' (UTC)'};
}
