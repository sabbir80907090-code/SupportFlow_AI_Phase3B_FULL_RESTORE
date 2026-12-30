import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const source=readFileSync(new URL('../lib/website-product-photo.ts',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace(/export /g,'');
const {copyWebsiteProductPhoto,WEBSITE_PHOTO_MAX_BYTES,WEBSITE_PHOTO_RUN_LIMIT}=new Function('fetchPublicUrl',ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';return {copyWebsiteProductPhoto,WEBSITE_PHOTO_MAX_BYTES,WEBSITE_PHOTO_RUN_LIMIT}')(()=>{throw Error('unexpected real fetch')});
const ids={p_business_id:'11111111-1111-4111-8111-111111111111',p_connection_id:'22222222-2222-4222-8222-222222222222',p_run_id:'33333333-3333-4333-8333-333333333333'};
const photo={id:'44444444-4444-4444-8444-444444444444',imageUrl:'https://shop.example/photo.png'};
const png=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]);
function mock({allowed=true,attached=true,lookupError=false}={}){
 const calls=[];let path='';
 const db={
  async rpc(name,args){calls.push({name,args});return {data:name==='can_copy_website_product_photo'?allowed:attached,error:null}},
  storage:{from(bucket){assert.equal(bucket,'business-product-images');return {async upload(p,b,opts){path=p;calls.push({name:'upload',path:p,opts,size:b.length});return {error:null}},async remove(paths){calls.push({name:'remove',paths});return {error:null}}}}},
  from(table){assert.equal(table,'business_products');return {select(){return {eq(){return this},then(r){return Promise.resolve(r({count:0,error:lookupError?{message:'read error'}:null}))}}}}}
 };return {db,calls,getPath:()=>path};
}
test('validated photo uses tenant-scoped random path and no overwrite',async()=>{
 const m=mock();
 const result=await copyWebsiteProductPhoto(m.db,ids,photo,AbortSignal.timeout(3000),async()=>({body:png,type:'image/png',url:photo.imageUrl}));
 assert.equal(result,'copied');assert.equal(WEBSITE_PHOTO_MAX_BYTES,1048576);assert.equal(WEBSITE_PHOTO_RUN_LIMIT,5);
 const up=m.calls.find(x=>x.name==='upload');assert.ok(up.path.startsWith(ids.p_business_id+'/'));assert.equal(up.opts.upsert,false);assert.equal(up.opts.contentType,'image/png');
 const ack=m.calls.find(x=>x.name==='attach_website_product_photo');assert.equal(ack.args.p_product_id,photo.id);assert.equal(ack.args.p_run_id,ids.p_run_id);
});
test('quota rejection or bad bytes never upload a photo',async()=>{
 const a=mock({allowed:false});let fetched=false;
 assert.equal(await copyWebsiteProductPhoto(a.db,ids,photo,AbortSignal.timeout(3000),async()=>{fetched=true;return {body:png,type:'image/png',url:photo.imageUrl}}),'skipped');
 assert.equal(fetched,false);
 const b=mock();
 assert.equal(await copyWebsiteProductPhoto(b.db,ids,photo,AbortSignal.timeout(3000),async()=>({body:Buffer.from('bad'),type:'image/png',url:photo.imageUrl})),'skipped');
 assert.ok(!b.calls.some(x=>x.name==='upload'));
});
test('failed attach cleans only an unreferenced object, not on uncertain read',async()=>{
 const a=mock({attached:false});
 assert.equal(await copyWebsiteProductPhoto(a.db,ids,photo,AbortSignal.timeout(3000),async()=>({body:png,type:'image/png',url:photo.imageUrl})),'skipped');
 assert.deepEqual(a.calls.find(x=>x.name==='remove').paths,[a.getPath()]);
 const b=mock({attached:false,lookupError:true});
 await copyWebsiteProductPhoto(b.db,ids,photo,AbortSignal.timeout(3000),async()=>({body:png,type:'image/png',url:photo.imageUrl}));
 assert.ok(!b.calls.some(x=>x.name==='remove'));
});
