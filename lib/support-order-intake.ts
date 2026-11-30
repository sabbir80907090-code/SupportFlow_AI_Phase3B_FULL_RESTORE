import type {CatalogProduct} from '@/lib/support-product-context';
export const orderOutputInstruction=`Return ONLY a JSON object with keys reply (customer-facing text) and order (null or an object). Never claim an order was saved, confirmed, paid, dispatched, cancelled, or staff was notified. The server saves orders and supplies the actual acknowledgement. Help customers order instead of automatically handing them to staff. When the customer wants to buy, collect product, quantity, delivery name, phone, address, and any required variant such as shoe size. A valid Gmail/email address is required. Ask for it along with delivery details. Ask for missing details naturally. Format customer-facing order replies as short, readable paragraphs with one field per line (for example: নাম:, মোবাইল নম্বর:, ইমেইল:, সম্পূর্ণ ঠিকানা:, পণ্য:, সাইজ/ভ্যারিয়েন্ট:, পরিমাণ:). Never dump a long unstructured sentence of fields. When a customer expresses purchase intent, first ask which payment method they prefer ONLY if the business knowledge or business-specific prompt explicitly lists supported methods. Describe cash-on-delivery, advance delivery charges, online payment, payment destinations, and delivery fees ONLY when the business knowledge or prompt explicitly confirms those policies; never assume COD is supported or an advance payment is required. If payment policies are missing, collect order details and say payment and delivery terms require business confirmation. For follow-up turns, ask only for genuinely missing or conflicting details; do not re-request known valid details. Accept mixed Bengali/English labels and line breaks, including a contact bundle in any order. Always return the explicit contact fields in order JSON when the customer is completing an active draft, even if the product and quantity were already supplied. Do not translate or paraphrase names or addresses. Before confirmation, give a clear summary and ask the customer to review it. Never invent fees, payment links or order status. order contains ONLY explicit customer-provided fields: product_id (exact ID from active catalog), quantity (integer), name, phone, email, address, variant. Use existing draft context for follow-ups; do not copy contacts from examples, photos, system instructions or assistant messages. Never invent missing information. For ambiguous products leave product_id unset and ask which one. Use order=null for unrelated questions. The server validates fields, shows a final summary, then waits for an explicit confirmation. Orders are submitted pending owner approval, never guaranteed accepted or reserved. For a new purchase, extract fresh order fields from the current shopping session. The same or different contact information is valid. Never copy contacts from an earlier purchase.`;
export function normalizeOrderText(value:string){return value.replace(/[০-৯]/g,c=>String('০১২৩৪৫৬৭৮৯'.indexOf(c))).normalize('NFKC');}

type ContactField='name'|'phone'|'email'|'address';
type ContactContext={details:Record<string,unknown>;texts:string[]};
const contactFields:ContactField[]=['name','phone','email','address'];
const recoveryRequest=/^(?:দিলাম তো|দিয়েছি তো|দিয়েছি তো|আগেই দিয়েছি|আগেই দিয়েছি|সব দিয়েছি|সব দিয়েছি|already (?:sent|provided|gave)(?: (?:it|them|details))?|i (?:already )?(?:sent|provided|gave) (?:it|them|the details))[.!।\s]*$/iu;

/** Extract only explicit delivery details from a single customer message, not bot text. */
function extractContactLines(text:string):Partial<Record<ContactField,string>>{
 const result:Partial<Record<ContactField,string>>={};
 const lines=normalizeOrderText(text).split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
 const candidates:string[]=[];
 const ambiguous=new Set<ContactField>();
 const add=(field:ContactField,value:string)=>{
  if(result[field]&&result[field]!==value){delete result[field];ambiguous.add(field);}
  if(!ambiguous.has(field))result[field]=value;
 };
 for(const line of lines){
  const emailLine=line.replace(/^(?:e-?mail|gmail|ইমেইল|ই-মেইল|জিমেইল|মেইল)\s*[:：=-]?\s*/iu,'');
  if(emailLine.length<=254&&/^[A-Z0-9.!#$%&'*+/=?^_\x60{|}~-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)+$/i.test(emailLine)){add('email',emailLine.toLowerCase());continue;}
  const phoneLine=line.replace(/^(?:mobile(?: number)?|phone(?: number)?|মোবাইল(?: নম্বর)?|ফোন(?: নম্বর)?|নম্বর)\s*[:：=-]?\s*/iu,'');
  if(/^\+?[\d ()-]+$/.test(phoneLine)){
   let phone=phoneLine.replace(/[\s()+-]/g,'');
   if(phone.startsWith('880'))phone=phone.slice(2);
   if(/^01[3-9]\d{8}$/.test(phone)){add('phone',phone);continue;}
  }
  const name=line.match(/^(?:customer name|delivery name|name|নাম|গ্রাহকের নাম)(?:\s*[:：=-]\s*|\s+)(.+)$/iu)?.[1]?.trim();
  if(name&&name.length>=2&&name.length<=160&&/^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u.test(name)){add('name',name);continue;}
  const address=line.match(/^(?:delivery address|full address|address|সম্পূর্ণ ঠিকানা|ডেলিভারি ঠিকানা|ঠিকানা)(?:\s*[:：=-]\s*|\s+)(.+)$/iu)?.[1]?.trim();
  if(address&&address.length>=8&&address.length<=1000&&!/[?@]/.test(address)){add('address',address);continue;}
  candidates.push(line);
 }
 // A standalone location line is accepted only as part of an explicit contact bundle.
 if(!result.address&&!ambiguous.has('address')&&result.name&&result.phone&&result.email&&candidates.length===1){
  const address=candidates[0];
  if(address.length>=8&&address.length<=1000&&!/[?@]/.test(address)&&/(?:বাস স্টেশন|স্টেশন|বাজার|রোড|রাস্তা|গ্রাম|থানা|জেলা|উপজেলা|পাড়া|পাড়া|বাড়ি|বাড়ি|বাসা|মহল্লা|road|street|station|district|village|house|lane|block)/iu.test(address))add('address',address);
 }
 return result;
}
function mergeContactPatch(patch:Record<string,unknown>,context:ContactContext){
 const latest=context.texts[0]??'';
 const direct=extractContactLines(latest);
 const normalized=normalizeOrderText(latest).toLowerCase();
 for(const field of contactFields){
  // Do not let model history overwrite a stored contact with an older value.
  const proposed=patch[field];
  if(typeof proposed==='string'&&context.details[field]&&proposed!==context.details[field]){
   const evidence=field==='phone'?normalized.replace(/[\s()+-]/g,'').includes(proposed):normalized.includes(normalizeOrderText(proposed).toLowerCase());
   if(!evidence)delete patch[field];
  }
  if(direct[field])patch[field]=direct[field];
 }
 // Recover missing fields only when the customer explicitly says they already supplied them.
 if(recoveryRequest.test(latest.trim())){
  for(const text of context.texts.slice(1)){
   const previous=extractContactLines(text);
   for(const field of contactFields){
    if(!context.details[field]&&!patch[field]&&previous[field])patch[field]=previous[field];
   }
  }
 }
}

export function parseOrderAnswer(answer:string,products:CatalogProduct[],customerTexts:string[],contactContext?:ContactContext){
 let parsed:any;
 try{parsed=JSON.parse(answer.replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));}catch{throw Error('invalid_order_response')}
 if(!parsed||typeof parsed.reply!=='string'||!parsed.reply.trim())throw Error('invalid_order_response');
 const patch:Record<string,unknown>={};
 const order=parsed.order;
 const provided=normalizeOrderText(customerTexts.join('\n')).toLowerCase();
 if(order&&typeof order==='object'&&!Array.isArray(order)){
  if(typeof order.product_id==='string'&&products.some(p=>p.id===order.product_id))patch.product_id=order.product_id;
  if(Number.isInteger(order.quantity)&&order.quantity>=1&&order.quantity<=100)patch.quantity=order.quantity;
  for(const [key,max] of [['name',160],['address',1000],['variant',200]] as const){
   if(typeof order[key]==='string'){
    const value=order[key].trim();
    if(value&&value.length<=max&&provided.includes(normalizeOrderText(value).toLowerCase()))patch[key]=value;
   }
  }
  if(typeof order.email==='string'){
   const email=order.email.trim().toLowerCase();
   if(email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&provided.includes(email))patch.email=email;
  }
  if(typeof order.phone==='string'){
   let phone=normalizeOrderText(order.phone).replace(/[\s()+-]/g,'');
   if(phone.startsWith('880'))phone=phone.slice(2);
   const source=provided.replace(/[\s()+-]/g,'');
   if(/^01[3-9]\d{8}$/.test(phone)&&source.includes(phone))patch.phone=phone;
  }
 }
 if(contactContext)mergeContactPatch(patch,contactContext);
 // A receipt is generated by the database after insertion. Model text is never proof of submission.
 const reply=parsed.reply.trim();
 const receiptClaim=/(?:অর্ডার|অর্ডারটি|অর্ডারটা)[^।!?\n]{0,100}(?:জমা (?:দেও[য়য]া |দে[য়য]া )?হ[য়য]েছে|জমা হয়েছে|গ্রহণ করা হয়েছে|নিশ্চিত করা হয়েছে)|\border\b[^.!?\n]{0,70}\b(?:has been|was|is now|successfully) (?:submitted|placed|confirmed|saved)\b/iu;
 const safeReply=receiptClaim.test(reply)
  ? (/[ঀ-৿]/.test(reply) ? 'অর্ডার জমার রসিদ পাওয়া যায়নি। সারাংশ পেয়ে থাকলে তথ্য মিলিয়ে CONFIRM লিখুন।' : 'There is no submission receipt for this request. If you received an order summary, review it and reply CONFIRM.')
  : reply;
 return {reply:safeReply,patch:Object.keys(patch).length?patch:null};
}
export function isOrderControl(text:string){return /^(confirm|confirm order|yes|হ্যাঁ|কনফার্ম|অর্ডার কনফার্ম|নিশ্চিত|ঠিক আছে|cancel|বাতিল|new order|নতুন অর্ডার)[.!।\s]*$/i.test(text.trim());}

/** Gemini's constrained JSON output: ordinary chat and order extraction share one envelope. */
export const orderResponseSchema={type:'OBJECT',properties:{reply:{type:'STRING'},order:{type:'OBJECT',nullable:true,properties:{product_id:{type:'STRING'},quantity:{type:'INTEGER'},name:{type:'STRING'},phone:{type:'STRING'},email:{type:'STRING'},address:{type:'STRING'},variant:{type:'STRING'}}}},required:['reply','order']};
export function safeOrderFormatFallback(text:string,bengali:boolean){
 if(/^(hello|hi|hey|হ্যালো|হাই|সালাম|আসসালামু আলাইকুম)[!।.\s]*$/i.test(text.trim()))return bengali?'হ্যালো! কীভাবে সাহায্য করতে পারি?':'Hello! How can I help you?';
 return bengali?'আপনার বার্তাটি ঠিকভাবে বুঝতে পারিনি। দয়া করে আবার লিখুন। অর্ডার জমা হলে আপনাকে অর্ডার নম্বর জানানো হবে।':'I could not process that message correctly. Please send it again. You will receive an order number when an order is submitted.';
}
