import {adminDb} from '@/lib/telegram-server';
import {discoverPublicStoreUrls,readPublicProductPage} from '@/lib/product-site-import';
import {canonicalProductSource,productIdentity,type ImportedProduct} from '@/lib/product-url-import';
import {productIssue} from '@/lib/product-batch-import';
import {readWebsiteKnowledge} from '@/lib/website-knowledge-sync';
import {copyWebsiteProductPhoto,WEBSITE_PHOTO_RUN_LIMIT} from '@/lib/website-product-photo';

const BATCH=6;
type Db=ReturnType<typeof adminDb>;
type Connection={id:string;business_id:string;website_url:string;frequency_minutes:number;status:string};
type Claimed=Connection&{run_id:string;sync_knowledge?:boolean;knowledge_last_sync_at?:string|null};
type Candidate=ImportedProduct&{direct:boolean;allow_shared_url:boolean;source_url:string};

/** Keep valid variants separate, but don't alternate between conflicting facts for the same identity. */
export function websitePageProducts(products:ImportedProduct[],pageUrl:string,origin:string){
 const page=canonicalProductSource(pageUrl),groups=new Map<string,ImportedProduct[]>();
 let review=0;
 for(const p of products){
  const source=canonicalProductSource(p.sourceUrl||pageUrl);
  if(!source||new URL(source).origin!==origin||productIssue(p)){review++;continue;}
  const normalized={...p,sourceUrl:source,currency:p.currency.trim().toUpperCase()};
  const key=productIdentity(normalized);
  const list=groups.get(key)??[];list.push(normalized);groups.set(key,list);
 }
 const counts=new Map<string,number>();
 for(const group of groups.values())counts.set(group[0].sourceUrl,(counts.get(group[0].sourceUrl)??0)+1);
 const candidates:Candidate[]=[];
 for(const group of groups.values()){
  const prices=new Set(group.map(p=>Number(p.price)));
  const stocks=new Set(group.filter(p=>p.stock_quantity.trim()!=='').map(p=>Number(p.stock_quantity)));
  const names=new Set(group.map(p=>p.name.trim().replace(/\s+/g,' ').toLowerCase()));
  if(prices.size>1||stocks.size>1||names.size>1){review++;continue;}
  // Prefer the most complete observation, never fabricate a value from non-product text.
  const p=group.reduce((a,b)=>[b.description,b.category,b.stock_quantity,b.imageUrl].filter(Boolean).length>
   [a.description,a.category,a.stock_quantity,a.imageUrl].filter(Boolean).length?b:a);
  candidates.push({...p,stock_quantity:p.stock_quantity||group.find(x=>x.stock_quantity!=='')?.stock_quantity||'',source_url:p.sourceUrl,
   direct:p.sourceUrl===page,allow_shared_url:(counts.get(p.sourceUrl)??0)>1});
 }
 return {candidates:candidates.slice(0,100),review};
}
async function fenced(db:Db,name:string,args:Record<string,unknown>){
 const {data,error}=await db.rpc(name,args);
 if(error)throw Error('Website sync database operation failed');
 return data;
}
export async function processWebsiteSync(db:Db,requested?:Connection){
 const {data,error}=await db.rpc('claim_website_sync_run',{
  p_business_id:requested?.business_id??null,p_connection_id:requested?.id??null,p_force:!!requested,
 });
 if(error)throw Error('Could not claim website sync');
 if(!data)return {status:requested?'busy':'idle',discovered:0,processed:0,created:0,updated:0,remaining:0};
 const connection=data as Claimed, ids={p_business_id:connection.business_id,p_connection_id:connection.id,p_run_id:connection.run_id};
 const deadline=AbortSignal.timeout(42000),origin=new URL(connection.website_url).origin;
 let processed=0,created=0,updated=0,review=0,seen=0,failure=false,photoAttempts=0,photoSkipped=0;
 const warnings:string[]=[];
 try{
  // Knowledge uses the same lease and scheduler, but a separate small interval
  // budget so large product queues do not delay public policy updates.
  if(connection.sync_knowledge&&(requested||!connection.knowledge_last_sync_at||
    Date.now()-Date.parse(connection.knowledge_last_sync_at)>=connection.frequency_minutes*60_000)){
   const found=await readWebsiteKnowledge(connection.website_url,AbortSignal.any([deadline,AbortSignal.timeout(14000)])).catch(()=>({articles:[],warnings:['Public knowledge scan could not complete. Existing articles were kept.']}));
   const knowledge=await fenced(db,'sync_website_knowledge',{...ids,p_articles:found.articles,p_warning:found.warnings.join(' ').slice(0,500)});
   if(knowledge?.status==='stopped')throw Error('Website sync stopped');
  }
  const {count:pending,error:pendingError}=await db.from('website_sync_pages').select('id',{count:'exact',head:true}).eq('connection_id',connection.id).eq('status','pending');
  if(pendingError)throw Error('Could not load website page queue');
  if((pending??0)===0){
   const discovery=await discoverPublicStoreUrls(connection.website_url,AbortSignal.any([deadline,AbortSignal.timeout(18000)]));
   warnings.push(...discovery.warnings);
   if(!await fenced(db,'prepare_website_sync_pages',{...ids,p_urls:discovery.urls}))throw Error('Website sync stopped or discovery unavailable');
  }
  const {data:pages,error:pageError}=await db.from('website_sync_pages').select('id,page_url').eq('connection_id',connection.id).eq('status','pending').order('created_at').limit(BATCH);
  if(pageError)throw Error('Could not load website page queue');
  for(const page of pages??[]){
   if(deadline.aborted)break;
   try{
    // Fetch only the connected public origin, under a run-wide deadline.
    const result=await readPublicProductPage(page.page_url,deadline,origin);
    const prepared=websitePageProducts(result.products,result.url,origin);
    review+=prepared.review;seen+=prepared.candidates.length;
    if(prepared.candidates.length){
     const result=await fenced(db,'sync_catalogue_products',{...ids,p_products:prepared.candidates});
     created+=Number(result?.created??0);updated+=Number(result?.updated??0);review+=Number(result?.review??0);
     for(const candidate of Array.isArray(result?.photos)?result.photos:[]){
      if(photoAttempts>=WEBSITE_PHOTO_RUN_LIMIT||deadline.aborted){photoSkipped++;continue;}
      photoAttempts++;
      if(await copyWebsiteProductPhoto(db,ids,candidate,deadline)!=='copied')photoSkipped++;
     }
    }
    const marked=await fenced(db,'mark_website_sync_page',{...ids,p_page_id:page.id,p_success:true,p_error:null});
    if(!marked)throw Error('Website sync stopped');
    processed++;
   }catch{
    // A deadline is safe to continue in the next batch, not a page failure.
    if(deadline.aborted)break;
    const marked=await fenced(db,'mark_website_sync_page',{...ids,p_page_id:page.id,p_success:false,p_error:'Page could not be read or synced'});
    if(!marked)throw Error('Website sync stopped');
   }
  }
  if(photoSkipped)warnings.push(`${photoSkipped} new product photo(s) could not be copied; add them manually if needed.`);
  if(review)warnings.push(`${review} item(s) need review (ambiguous or missing product facts); existing products were kept.`);
  if(processed>0&&seen===0)warnings.push('No products with verified price and currency were found in this batch.');
 }catch(e){
  failure=true;warnings.push(e instanceof Error?e.message:'Website sync failed');
 }
 const result=await fenced(db,'finish_website_sync_run',{...ids,p_processed:processed,p_created:created,p_updated:updated,p_warning:warnings.join(' ').slice(0,500),p_failed:failure});
 return {connectionId:connection.id,...result};
}
export async function processDueWebsiteSync(db:Db){
 const result=await processWebsiteSync(db);
 return result.status==='idle'?[]:[result];
}
