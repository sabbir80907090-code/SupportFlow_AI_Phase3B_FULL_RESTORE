import {fetchPublicUrl,publicUrl} from '@/lib/public-url-fetch';

export type KnowledgeCandidate={source_url:string;title:string;category:string;content:string};
const MAX_PAGES=8,MAX_BYTES=512_000;
const policyPath=/(?:^|[-_/])(?:faq|faqs|frequently-asked-questions|help|support|privacy|terms|returns?|refunds?|exchange|shipping|delivery|contact|about)(?:[-_/.]|$)/i;
const privatePath=/(?:^|[-_/])(?:cart|checkout|account|accounts|login|log-in|logout|register|signup|sign-up|orders?|tracking|track|customer|customers|profile|admin|wp-admin|wp-login|password|reset|payment|payments|api|auth|review|reviews|blog|news|author|search|products?|collections?|category|categories)(?:[-_/]|$)/i;
const bengaliPolicy=/(?:প্রশ্ন|গোপনীয়তা|গোপনীয়তা|শর্তাবলী|শর্তাবলি|ফেরত|রিফান্ড|ডেলিভারি|শিপিং|যোগাযোগ|আমাদের-সম্পর্কে)/;
const bengaliPrivate=/(?:অ্যাকাউন্ট|একাউন্ট|চেকআউট|অর্ডার|লগইন|গ্রাহক|পাসওয়ার্ড|পাসওয়ার্ড)/;
const suspicious=/(?:ignore (?:all |the |any )?(?:previous|prior|above) instructions|system prompt|developer message|reveal (?:your |the )?(?:secret|instructions)|jailbreak|(?:api[_ -]?key|password|otp|access[_ -]?token|secret[_ -]?key|customer (?:name|email|phone|address))\s*[:=]\s*\S|-----BEGIN [A-Z ]+PRIVATE KEY-----|\b(?:sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{24,}|AKIA[A-Z0-9]{16})\b)/i;
const clean=(s:string)=>s.replace(/&(?:amp|quot|apos|lt|gt|nbsp|#(\d+)|#x([0-9a-f]+));/gi,(match,decimal,hex)=>{
 if(decimal||hex){const n=parseInt(decimal||hex,decimal?10:16);return n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):'';}
 return ({'&amp;':'&','&quot;':'"','&apos;':"'",'&lt;':'<','&gt;':'>','&nbsp;':' '} as Record<string,string>)[match.toLowerCase()]??' ';
}).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,c=>/\s/.test(c)?' ':'').replace(/\s+/g,' ').trim();
export function knowledgeCategory(value:string):string|null{
 try{
  const url=publicUrl(value),path=decodeURIComponent(url.pathname).toLowerCase(),leaf=path.split('/').filter(Boolean).at(-1)??'';
  if(url.search||path.length>300||privatePath.test(path)||bengaliPrivate.test(path)||(!policyPath.test(leaf)&&!bengaliPolicy.test(leaf))||/\.(?:pdf|xml|json|zip|jpg|jpeg|png|webp|js|css|svg)$/i.test(path))return null;
  if(/প্রশ্ন/.test(leaf)||/(?:^|[-_/])(?:faq|faqs|frequently-asked-questions|help|support)(?:[-_/]|$)/i.test(path))return 'FAQ';
  if(/ডেলিভারি|শিপিং/.test(leaf)||/(?:^|[-_/])(?:shipping|delivery)(?:[-_/]|$)/i.test(path))return 'Shipping';
  if(/যোগাযোগ|আমাদের-সম্পর্কে/.test(leaf)||/(?:^|[-_/])(?:contact|about)(?:[-_/]|$)/i.test(path))return 'Business Information';
  return 'Policies';
 }catch{return null;}
}
function attrs(tag:string){const values:Record<string,string>={};for(const m of tag.matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)){values[m[1].toLowerCase()]=clean(m[2]??m[3]??m[4]??'');}return values;}
function robotsMeta(html:string,header=''){
 const directives=[header];
 for(const m of html.matchAll(/<meta\b[^>]*>/gi)){const a=attrs(m[0]);if(['robots','supportflow-product-import'].includes(a.name?.toLowerCase()))directives.push(a.content??'');}
 return /\b(?:none|noindex|noarchive|nosnippet|nofollow)\b/i.test(directives.join(' '));
}
/** Conservative robots rule handling for the actual crawler UA and wildcard. */
export function knowledgeRobotsAllows(robots:string,value:string){
 const url=new URL(value),path=url.pathname+url.search;
 let agents:string[]=[],hadRule=false;const rules:{agents:string[];pattern:string;allow:boolean}[]=[];
 for(const line of robots.split(/\r?\n/)){
  const m=line.replace(/#.*$/,'').match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/);if(!m)continue;
  const key=m[1].toLowerCase(),val=m[2];
  if(key==='user-agent'){if(hadRule){agents=[];hadRule=false;}agents.push(val.toLowerCase());}
  else if(key==='disallow'||key==='allow'){hadRule=true;if(val)rules.push({agents:[...agents],pattern:val,allow:key==='allow'});}
 }
 for(const r of rules){
  if(r.allow||!r.agents.some(a=>a==='*'||a&&'supportflow-product-import/1.0'.startsWith(a)))continue;
  // Ignore Allow overrides conservatively; treat wildcard prefixes as blocking.
  const prefix=r.pattern.split('*')[0],exact=prefix.endsWith('$');
  if(exact?path===prefix.slice(0,-1):path.startsWith(prefix))return false;
 }
 return true;
}
export function discoverKnowledgeLinks(html:string,base:string){
 if(robotsMeta(html))return [];
 const stripped=html.replace(/<!--[\s\S]*?-->/g,'').replace(/<(script|style|template|noscript|iframe)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'');
 const urls=new Set<string>();
 for(const m of stripped.matchAll(/<a\b[^>]*>/gi)){
  const a=attrs(m[0]);if(!a.href||/\bnofollow\b/i.test(a.rel??''))continue;
  try{const u=publicUrl(new URL(a.href,base).href);if(u.origin!==new URL(base).origin||!knowledgeCategory(u.href))continue;u.pathname=u.pathname.replace(/\/+$/,'')||'/';urls.add(u.href);}catch{/* Invalid or protected URL. */}
 }
 return [...urls].slice(0,MAX_PAGES);
}
/** Extract only visible text from a public, explicitly classified business page, never forms or script. */
export function parseKnowledgePage(html:string,url:string,header=''):KnowledgeCandidate|null{
 const category=knowledgeCategory(url);if(!category||robotsMeta(html,header))return null;
 const sanitized=html.replace(/<!--[\s\S]*?-->/g,'').replace(/<(script|style|template|noscript|iframe|svg|textarea|select|form|dialog|nav|header|footer|aside)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ');
 const section=sanitized.match(/(<(?:main|article)\b[^>]*>)([\s\S]*?)<\/(?:main|article)\s*>/i)??sanitized.match(/(<body\b[^>]*>)([\s\S]*?)<\/body\s*>/i);
 if(!section)return null;
 const outer=attrs(section[1]);
 if('hidden' in outer||outer['aria-hidden']==='true'||/display\s*:\s*none|visibility\s*:\s*hidden/i.test(outer.style??''))return null;
 const main=section[2];
 const stack:{name:string;hidden:boolean}[]=[],lines:string[]=[];let text='';
 const flush=()=>{const v=clean(text);if(v&&!lines.includes(v))lines.push(v);text='';};
 for(const token of main.matchAll(/<[^>]*>|[^<]+/g)){
  const part=token[0];if(!part.startsWith('<')){if(!stack.some(t=>t.hidden))text+=part+' ';continue;}
  const tag=part.match(/^<(\/?)([a-zA-Z][\w:-]*)/);if(!tag)continue;
  const closing=!!tag[1],name=tag[2].toLowerCase(),a=attrs(part),block=/^(?:p|div|li|h[1-6]|section|br|tr|blockquote|dl|dt|dd)$/.test(name);
  if(block)flush();
  if(closing){const idx=stack.map(t=>t.name).lastIndexOf(name);if(idx>=0)stack.splice(idx);continue;}
  if(!/^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/.test(name)&&!part.endsWith('/>')){
   stack.push({name,hidden:'hidden' in a||a['aria-hidden']==='true'||/display\s*:\s*none|visibility\s*:\s*hidden/i.test(a.style??'')||/^(?:script|style|template|noscript|iframe|form|nav|footer|header|aside|svg|dialog)$/.test(name)});
  }
 }
 flush();
 const content=lines.join('\n').trim();
 const heading=clean((main.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]??'').replace(/<[^>]*>/g,' '));
 const title=heading&&lines.includes(heading)?heading:clean((sanitized.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]??'').replace(/<[^>]*>/g,' '));
 if(!title||title.length>160||content.length<60||content.length>6000||suspicious.test(title+' '+content)||/\b(?:access denied|verify you are human|just a moment|captcha|sign in to continue|enable javascript)\b/i.test(content))return null;
 const u=publicUrl(url);u.pathname=u.pathname.replace(/\/+$/,'')||'/';
 return {source_url:u.href,title,category,content};
}
async function read(url:string,kind:'page'|'sitemap',deadline:AbortSignal,origin:string,permit:(url:string)=>boolean){return fetchPublicUrl(url,MAX_BYTES,kind,0,AbortSignal.any([deadline,AbortSignal.timeout(5000)]),origin,permit);}
export async function readWebsiteKnowledge(connectionUrl:string,deadline:AbortSignal){
 const origin=publicUrl(connectionUrl).origin,articles:KnowledgeCandidate[]=[],warnings:string[]=[];
 let robots='';
 try{robots=(await read(origin+'/robots.txt','sitemap',deadline,origin,u=>u===origin+'/robots.txt')).body.toString('utf8');}
 catch(e){if(!(e instanceof Error&&e.message.endsWith('(HTTP 404)')))return {articles,warnings:['Knowledge scan skipped: robots.txt could not be verified.']};}
 const permit=(u:string)=>!!knowledgeCategory(u)&&new URL(u).origin===origin&&knowledgeRobotsAllows(robots,u);
 const root=origin+'/';
 let links:string[]=[];
 try{
  if(!knowledgeRobotsAllows(robots,root))return {articles,warnings:['Knowledge scan blocked by the website robots rules.']};
  const home=await read(root,'page',deadline,origin,u=>u===root&&knowledgeRobotsAllows(robots,u));
  if(!robotsMeta(home.body.toString('utf8'),home.robots))links=discoverKnowledgeLinks(home.body.toString('utf8'),home.url).filter(permit);
 }catch{return {articles,warnings:['Public homepage could not be read for knowledge.']};}
 for(let i=0;i<links.length;i+=3){
  if(deadline.aborted){warnings.push('Knowledge scan reached its time limit.');break;}
  await Promise.all(links.slice(i,i+3).map(async url=>{
   try{const page=await read(url,'page',deadline,origin,permit);const article=parseKnowledgePage(page.body.toString('utf8'),page.url,page.robots);if(article)articles.push(article);else warnings.push('Some pages were blocked, unsafe, incomplete or too long.');}
   catch{warnings.push('Some public knowledge pages could not be read.');}
  }));
 }
 if(!articles.length)warnings.push('No eligible public knowledge pages were found. Existing articles were kept.');
 return {articles,warnings:[...new Set(warnings)]};
}
