import type {SupabaseClient} from '@supabase/supabase-js';
export const profilePlatforms=[
 {key:'website',label:'Website',domains:[]},
 {key:'facebook',label:'Facebook',domains:['facebook.com','fb.com','fb.me']},
 {key:'instagram',label:'Instagram',domains:['instagram.com']},
 {key:'linkedin',label:'LinkedIn',domains:['linkedin.com']},
 {key:'youtube',label:'YouTube',domains:['youtube.com','youtu.be']},
 {key:'whatsapp',label:'WhatsApp',domains:['whatsapp.com','wa.me']},
] as const;
export type ProfilePlatform=typeof profilePlatforms[number]['key'];
const textLimits={display_name:120,category:80,bio:1000,phone:60,email:254,address:300,hours:160} as const;
export type BusinessProfile=Record<keyof typeof textLimits|ProfilePlatform,string>;
export const businessProfileColumns=[...Object.keys(textLimits),...profilePlatforms.map(p=>p.key)].join(',');
export const profileImageBucket='business-profile-images';
export type ProfileImage='logo'|'cover';
/** Read the selected workspace's fixed private logo slot under the signed-in user's RLS. */
export async function readWorkspaceLogo(sb:Pick<SupabaseClient,'storage'>,businessId:string):Promise<Blob|null>{
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(businessId))return null;
 try{
  const bucket=sb.storage.from(profileImageBucket);
  const listed=await bucket.list(businessId,{limit:5,search:'logo.jpg'});
  if(listed.error||!listed.data?.some(f=>f.name==='logo.jpg'))return null;
  const {data,error}=await bucket.download(businessId+'/logo.jpg');
  return !error&&data?.type==='image/jpeg'&&data.size>0&&data.size<=1048576?data:null;
 }catch{return null;}
}
export function emptyBusinessProfile(name=''):BusinessProfile{
 return {display_name:name,category:'',bio:'',phone:'',email:'',address:'',hours:'',website:'',facebook:'',instagram:'',linkedin:'',youtube:'',whatsapp:''};
}
/** Resolve the saved customer-facing name of this exact workspace.
 * The original workspace name is a fallback only when no profile exists. */
export function workspaceDisplayName(row:{name:unknown;business_profiles?:unknown}):string{
 const relation=Array.isArray(row.business_profiles)?(row.business_profiles.length===1?row.business_profiles[0]:null):row.business_profiles;
 const display=relation&&typeof relation==='object'?(relation as Record<string,unknown>).display_name:null;
 return (typeof display==='string'?display.trim():'')||(typeof row.name==='string'?row.name.trim():'');
}
export function normalizeProfileLink(key:ProfilePlatform,value:string):string{
 const raw=value.trim();if(!raw)return '';
 const label=profilePlatforms.find(p=>p.key===key)!;
 const invalid=()=>Error('Enter a valid HTTPS '+label.label+' link.');
 if(raw.length>500||/[\s\x00-\x1f\x7f\\]/.test(raw))throw invalid();
 let url:URL;try{url=new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw)?raw:'https://'+raw);}catch{throw invalid();}
 if(url.protocol!=='https:'||url.username||url.password||!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname)||url.hostname.endsWith('.')||url.toString().length>500)throw invalid();
 if(label.domains.length&&!(label.domains as readonly string[]).some(d=>url.hostname===d||url.hostname.endsWith('.'+d)))throw invalid();
 return url.toString();
}
export function validateBusinessProfile(raw:Record<string,unknown>):BusinessProfile{
 const p=emptyBusinessProfile();
 for(const [field,max] of Object.entries(textLimits) as [keyof typeof textLimits,number][]){
  const value=typeof raw[field]==='string'?(raw[field] as string).trim():'';
  if(value.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value))throw Error('Check '+field.replace('_',' ')+' length and characters.');
  p[field]=value;
 }
 if(!p.display_name)throw Error('Business name is required.');
 if(p.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email))throw Error('Enter a valid business email.');
 for(const {key} of profilePlatforms)p[key]=normalizeProfileLink(key,typeof raw[key]==='string'?raw[key] as string:'');
 return p;
}
function safeLink(data:Record<string,unknown>,key:ProfilePlatform):string{
 try{return normalizeProfileLink(key,typeof data[key]==='string'?data[key] as string:'');}catch{return '';}
}
/** Only explicit, approved customer-facing fields are serialized, never row IDs, media or internal settings. */
export function profileReference(data:Record<string,unknown>|null|undefined):string{
 if(!data)return '';
 const facts:Record<string,string>={};
 for(const [key,max] of Object.entries(textLimits))if(typeof data[key]==='string'&&(data[key] as string).trim())facts[key]=(data[key] as string).trim().slice(0,max);
 for(const {key,label} of profilePlatforms){const link=safeLink(data,key);if(link)facts[label]=link;}
 return Object.keys(facts).length?JSON.stringify(facts):'';
}
const patterns:Record<ProfilePlatform,RegExp>={
 website:/website|ওয়েবসাইট|ওয়েবসাইট|ওয়েব সাইট|ওয়েব সাইট|ওয়েব|ওয়েব/,
 facebook:/facebook|\bfb\b|ফেসবুক|ফেইসবুক/,
 instagram:/instagram|\binsta\b|ইনস্টাগ্রাম|ইন্সটাগ্রাম/,
 linkedin:/linkedin|linked in|লিংকডইন|লিঙ্কডইন/,
 youtube:/youtube|ইউটিউব/,
 whatsapp:/whatsapp|what's app|হোয়াটসঅ্যাপ|হোয়াটসঅ্যাপ|হোয়াটসএপ/,
};
/** Conservative direct reply. Mixed/ambiguous questions go through ordinary support flow. */
export function profileLinkReply(message:string,data:Record<string,unknown>|null|undefined):string|null{
 if(!data||message.length>150)return null;
 const text=message.normalize('NFC').toLowerCase().replace(/[?!।.,:;]+/g,' ').trim();
 if(!/(?:\blink\b|\burl\b|\bpage\b|\bprofile\b|লিংক|লিঙ্ক|পেজ|প্রোফাইল|ঠিকানা)/.test(text))return null;
 const matched=profilePlatforms.filter(p=>patterns[p.key].test(text));if(matched.length!==1)return null;
 const {key,label}=matched[0];const link=safeLink(data,key);if(!link)return null;
 const rest=text.replace(patterns[key],' ').replace(/(?:\b(?:your|the|our|send|give|share|me|please|link|url|page|profile|official|can|i|get|what|is|do|you|have|den|dao|ta|linkta|er|pls)\b|আপনাদের|আপনার|তোমাদের|তোমার|অফিশিয়াল|অফিসিয়াল|পেজের|প্রোফাইলের|লিংকটা|লিঙ্কটা|লিংকটি|লিঙ্কটি|লিংক|লিঙ্ক|প্রোফাইল|পেজ|দিবেন|দেবেন|দেন|দিন|দাও|দিতে|পারবেন|আছে|কোথায়|কোথায়|কী|কি|ঠিকানা|এর)/g,' ').replace(/\s+/g,'').trim();
 if(rest)return null;
 return /[ঀ-৿]/.test(message)?'আমাদের '+label+' লিংক: '+link:'Our '+label+' link: '+link;
}
