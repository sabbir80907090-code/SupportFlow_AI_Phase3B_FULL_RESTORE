import type {SupabaseClient} from '@supabase/supabase-js';
import {fetchPublicUrl} from '@/lib/public-url-fetch';

export const WEBSITE_PHOTO_MAX_BYTES=1024*1024;
export const WEBSITE_PHOTO_RUN_LIMIT=5;
type Lease={p_business_id:string;p_connection_id:string;p_run_id:string};
type Candidate={id:string;imageUrl:string};
const bucket='business-product-images';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function imageFormat(type:string,body:Buffer){
 if(type==='image/jpeg'&&body[0]===255&&body[1]===216&&body[2]===255)return 'jpg';
 if(type==='image/png'&&body.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'png';
 if(type==='image/webp'&&body.toString('ascii',0,4)==='RIFF'&&body.toString('ascii',8,12)==='WEBP')return 'webp';
 return null;
}
/** Best-effort import of a small public photo for a product created by this lease.
 * Never replaces a product photo, never uses unsanitized filenames or exposes source URL. */
export async function copyWebsiteProductPhoto(db:SupabaseClient,lease:Lease,candidate:Candidate,deadline:AbortSignal,fetchImage:typeof fetchPublicUrl=fetchPublicUrl):Promise<'copied'|'skipped'>{
 if(deadline.aborted||![lease.p_business_id,lease.p_connection_id,lease.p_run_id,candidate.id].every(x=>uuid.test(x))||typeof candidate.imageUrl!=='string'||candidate.imageUrl.length>2048)return 'skipped';
 let path:string|null=null;
 try{
  const url=new URL(candidate.imageUrl);
  if(url.protocol!=='https:'||url.username||url.password||url.port)return 'skipped';
  const args={...lease,p_product_id:candidate.id};
  const initial=await db.rpc('can_copy_website_product_photo',{...args,p_bytes:1});
  if(initial.error||initial.data!==true||deadline.aborted)return 'skipped';
  // Product images may use a public CDN. Existing fetch validates the DNS/HTTPS
  // target and every redirect, never passes cookies/credentials, and caps bytes.
  const fetched=await fetchImage(url.href,WEBSITE_PHOTO_MAX_BYTES,'image',0,AbortSignal.any([deadline,AbortSignal.timeout(4000)]));
  const extension=imageFormat(fetched.type,fetched.body);
  if(!extension||!fetched.body.length||fetched.body.length>WEBSITE_PHOTO_MAX_BYTES||deadline.aborted)return 'skipped';
  const allowed=await db.rpc('can_copy_website_product_photo',{...args,p_bytes:fetched.body.length});
  if(allowed.error||allowed.data!==true||deadline.aborted)return 'skipped';
  path=lease.p_business_id+'/'+crypto.randomUUID()+'.'+extension;
  const uploaded=await db.storage.from(bucket).upload(path,new Uint8Array(fetched.body),{contentType:fetched.type,upsert:false});
  if(!uploaded.error){
   const attached=await db.rpc('attach_website_product_photo',{...args,p_path:path,p_bytes:fetched.body.length,p_mime:fetched.type});
   if(!attached.error&&attached.data===true)return 'copied';
  }
 }catch{/* A missing or unsupported image never invalidates the product sync. */}
 // A unique path may have been committed even if an attach response was lost.
 // Remove only when the database confirms nobody in this workspace references it.
 if(path){
  try{
   const {count,error}=await db.from('business_products').select('id',{count:'exact',head:true}).eq('business_id',lease.p_business_id).eq('image_path',path);
   if(!error&&count===0)await db.storage.from(bucket).remove([path]);
   if(!error&&count===1)return 'copied';
  }catch{/* Don't delete on an uncertain read. */}
 }
 return 'skipped';
}
