import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import ts from 'typescript';
const file=new URL('../lib/product-url-import.ts',import.meta.url);
const src=readFileSync(file,'utf8').replace(/export /g,'');
const api=new Function(ts.transpileModule(src,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';return {parseProductPage,canonicalProductSource:typeof canonicalProductSource==="function"?canonicalProductSource:null,productIdentity:typeof productIdentity==="function"?productIdentity:null}')();
const row=(patch={})=>({name:'Phone',sku:'',description:'',category:'',price:'10',currency:'BDT',stock_quantity:'',imageUrl:'',sourceUrl:'https://SHOP.example/Products/Phone/?variant=Blue&utm_source=ads',...patch});
test('identity removes only ordinary tracking and normalizes host/trailing slash without conflating variant, path case, SKU or currency',()=>{
 assert.equal(api.canonicalProductSource(row().sourceUrl),'https://shop.example/Products/Phone?variant=Blue');
 const key=api.productIdentity(row());
 assert.equal(key,api.productIdentity(row({sourceUrl:'https://shop.example/Products/Phone?variant=Blue&fbclid=123',price:'120'})));
 for(const patch of [{sourceUrl:'https://shop.example/products/Phone?variant=Blue'},{sourceUrl:'https://shop.example/Products/Phone?variant=Red'},{sku:'BLUE-1'},{currency:'USD'}])assert.notEqual(key,api.productIdentity(row(patch)));
});
test('parser retains same-name products with distinct variants/currencies and leaves conflicting unlabelled offers for review',()=>{
 const source=value=>'<script type="application/ld+json">'+JSON.stringify(value)+'</script>';
 const products=[{'@type':'Product',name:'Phone',url:'/p?variant=1',offers:{price:'10',priceCurrency:'BDT'}},{'@type':'Product',name:'Phone',url:'/p?variant=2',offers:{price:'10',priceCurrency:'BDT'}},{'@type':'Product',name:'Phone',url:'/p?variant=1',offers:{price:'10',priceCurrency:'USD'}}];
 assert.equal(api.parseProductPage(source(products),'https://shop.example/catalog').length,3);
 const [conflict]=api.parseProductPage(source({'@type':'Product',name:'Phone',offers:[{price:'10',priceCurrency:'BDT'},{price:'99',priceCurrency:'BDT'}]}),'https://shop.example/p');
 assert.equal(conflict.price,'');
});
test('one-time import uses transactional persisted identity and copies photos only after confirmed new record',()=>{
 const ui=readFileSync(new URL('../components/product-url-import.tsx',import.meta.url),'utf8');
 assert.match(ui,/rpc\('import_catalogue_product'/);
 assert.doesNotMatch(ui,/from\('business_products'\)\.insert\(/);
 assert.ok(ui.indexOf("rpc('import_catalogue_product'")<ui.indexOf("storage.from('business-product-images').upload"));
 assert.match(ui,/Skipped|skipped/);
});
test('manual and scheduled sync share a database lease, never force-resume paused connections, and worker uses bounded progress',()=>{
 const worker=readFileSync(new URL('../lib/website-product-sync.ts',import.meta.url),'utf8');
 const route=readFileSync(new URL('../app/api/products/website-sync/route.ts',import.meta.url),'utf8');
 assert.match(worker,/claim_website_sync_run/);
 assert.match(worker,/sync_catalogue_product/);
 assert.match(worker,/finish_website_sync_run/);
 assert.match(route,/control_website_sync_connection/);
 assert.match(worker,/AbortSignal\.timeout/);
 assert.doesNotMatch(worker,/status:'active',last_sync_at/);
 assert.doesNotMatch(worker,/from\('business_products'\)\.insert/);
});
test('migration enforces new identity writes while preserving historic data and scheduler checks due rows',()=>{
 const migration=new URL('../supabase/migrations/202612300004_product_sync_identity.sql',import.meta.url);
 assert.ok(existsSync(migration));
 const sql=readFileSync(migration,'utf8');
 assert.match(sql,/pg_advisory_xact_lock/);
 assert.match(sql,/source_identity/);
 assert.match(sql,/source_snapshot/);
 assert.match(sql,/for update skip locked/i);
 assert.doesNotMatch(sql,/delete from public\.business_products/i);
 const scheduler=readFileSync(new URL('../database/website_product_sync_scheduler.sql',import.meta.url),'utf8');
 assert.match(scheduler,/sync-websites/);
 assert.match(scheduler,/next_sync_at\s*<=\s*now\(\)/);
});

function workerApi(bindings={}){
 const src=readFileSync(new URL('../lib/website-product-sync.ts',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace(/export /g,'');
 const helpers={
  canonicalProductSource:api.canonicalProductSource,productIdentity:api.productIdentity,
  productIssue:p=>!p.name.trim()||!p.price.trim()||!p.currency.trim()?'Missing verified data':'',
  discoverPublicStoreUrls:async()=>({urls:['https://shop.example/Products/Phone'],warnings:[]}),
  readPublicProductPage:async()=>({url:'https://shop.example/Products/Phone',products:[row({sourceUrl:'https://shop.example/Products/Phone'})]}),
  ...bindings
 };
 return new Function(...Object.keys(helpers),ts.transpileModule(src,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';return {websitePageProducts,processWebsiteSync,processDueWebsiteSync}')(...Object.values(helpers));
}
test('worker keeps distinct variants, does not invent currency/stock, and skips conflicting observations',()=>{
 const worker=workerApi();
 const p=row(),blue=row({sourceUrl:'https://shop.example/Products/Phone?variant=Blue',stock_quantity:'0'});
 const result=worker.websitePageProducts([blue,row({sourceUrl:'https://shop.example/Products/Phone?variant=Red'}),row({sourceUrl:'https://shop.example/Products/Other',currency:''}),row({sourceUrl:'https://shop.example/Products/Conflicted',price:'12'}),row({sourceUrl:'https://shop.example/Products/Conflicted',price:'14'}),row({sourceUrl:'https://evil.example/Products/Phone'})],'https://shop.example/Products/Phone','https://shop.example');
 assert.equal(result.candidates.length,2);assert.equal(result.review,3);assert.equal(result.candidates[0].stock_quantity,'0');assert.equal(result.candidates[1].stock_quantity,'');
});
test('scheduled worker claims one due connection, prepares pages and sends one guarded batch per page',async()=>{
 const worker=workerApi(),calls=[];
 const claim={id:'connection',business_id:'business',website_url:'https://shop.example/',status:'active',frequency_minutes:60,run_id:'run'};
 const db={async rpc(name,args){calls.push([name,args]);if(name==='claim_website_sync_run')return {data:claim};if(name==='sync_catalogue_products')return {data:{created:1,updated:0,review:0}};if(name==='finish_website_sync_run')return {data:{status:'completed'}};return {data:true}},from(table){assert.equal(table,'website_sync_pages');const query={head:false,select(_fields,opt){query.head=!!opt?.head;return query},eq(){return query},order(){return query},limit(){return query},then(resolve){return Promise.resolve(query.head?{count:0}:{data:[{id:'page',page_url:'https://shop.example/Products/Phone'}]}).then(resolve)}};return query}};
 const results=await worker.processDueWebsiteSync(db);
 assert.equal(results.length,1);assert.equal(results[0].status,'completed');
 assert.deepEqual(calls.map(x=>x[0]),['claim_website_sync_run','prepare_website_sync_pages','sync_catalogue_products','mark_website_sync_page','finish_website_sync_run']);
 assert.equal(calls[0][1].p_force,false);
 assert.equal(calls[2][1].p_connection_id,'connection');assert.equal(calls[2][1].p_run_id,'run');assert.equal(calls[2][1].p_products.length,1);
});
test('manual overlap returns busy and empty scheduled claim performs no page or product writes',async()=>{
 const worker=workerApi(),calls=[];const db={async rpc(name,args){calls.push([name,args]);return {data:null}},from(){throw Error('No claim must not touch tables')}};
 assert.equal((await worker.processWebsiteSync(db,{id:'chat',business_id:'business'})).status,'busy');
 assert.deepEqual(calls[0][1],{p_business_id:'business',p_connection_id:'chat',p_force:true});
 assert.deepEqual(await worker.processDueWebsiteSync(db),[]);
 assert.equal(calls.length,2);
});
