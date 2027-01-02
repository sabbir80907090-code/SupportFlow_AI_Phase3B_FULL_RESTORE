#!/usr/bin/env node
// BartaCare scheduled order bridge. Runs on the store's server, never on checkout.
// Node 22+, no npm dependencies. OpenCart also requires the mysql CLI.
// See magento-bridge.md / opencart-bridge.md. Do not place credentials in webroot.
import {createHash,createHmac,randomBytes} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {lstat,readFile,rename,open,unlink} from 'node:fs/promises';
import {isAbsolute,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const PAGE=50,MAX_PENDING=500,MAX_STATE=32*1024*1024,MAX_AMOUNT=999999999999.99;
const has=(object,key)=>Object.hasOwn(object,key);
const positiveId=(value,label='order ID')=>{
 const n=Number(value);
 if(value===null||value===''||!Number.isSafeInteger(n)||n<1)throw Error('Invalid '+label);
 return n;
};
const nonnegativeId=(value,label)=>{
 if(value===undefined||value===null||value===''||typeof value==='boolean')throw Error('Invalid '+label);
 const n=Number(value);if(!Number.isSafeInteger(n)||n<0)throw Error('Invalid '+label);return n;
};
function str(value,max,label,optional=false){
 if(value===undefined||value===null||typeof value==='string'&&!value.trim()){
  if(optional)return null;throw Error('Missing '+label);
 }
 if(typeof value!=='string'||value.length>max||/[\u0000-\u001f\u007f]/.test(value))throw Error('Invalid '+label);
 return value.trim();
}
const join=(values,separator=', ')=>values.flat(Infinity).filter(v=>typeof v==='string'&&v.trim()).map(v=>v.trim().replace(/[\r\n]+/g,' ')).join(separator);
const fullName=(first,last)=>join([first,last],' ');
function number(value,label){
 if(value===null||value===undefined||value===''||typeof value==='boolean'||(typeof value!=='number'&&typeof value!=='string'))throw Error('Invalid '+label);
 const n=Number(value);if(!Number.isFinite(n)||n<0)throw Error('Invalid '+label);return n;
}
function amount(value,label,rate=1){
 const n=number(value,label)*rate;
 const rounded=Math.round((n+Number.EPSILON)*100)/100;
 if(!Number.isFinite(rounded)||rounded>MAX_AMOUNT)throw Error('Invalid '+label);
 return rounded;
}
function quantity(value){
 const n=positiveId(value,'quantity');if(n>10000)throw Error('Invalid quantity');return n;
}
function item(name,count,price,sku){
 const cleanSku=str(sku,80,'SKU',true);
 return {name:str(name,100,'item name'),quantity:quantity(count),unitPrice:price,...(cleanSku?{sku:cleanSku}:{})};
}
function validatePayload(p){
 if(!p||typeof p!=='object')throw Error('Invalid order');
 const externalOrderId=str(p.externalOrderId,200,'external order ID');
 const person=p.customer??{};
 const name=str(person.name,160,'customer name');
 const phone=str(person.phone,40,'phone',true)?.replace(/[ ()-]/g,'')??null;
 if(phone&&!/^\+?\d{7,15}$/.test(phone))throw Error('Invalid phone');
 const email=str(person.email,254,'email',true);
 if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error('Invalid email');
 const address=str(person.address,1000,'delivery address',true);
 if(!Array.isArray(p.items)||p.items.length<1||p.items.length>20)throw Error('Invalid items; requires 1–20 products');
 const items=p.items.map(i=>item(i.name,i.quantity,amount(i.unitPrice,'unit price'),i.sku));
 const currency=str(p.currency,3,'currency').toUpperCase();
 if(!/^[A-Z]{3}$/.test(currency))throw Error('Invalid currency');
 const paymentStatus=p.paymentStatus??'unknown';
 if(!['unknown','unpaid','pending','authorized','paid','partially_paid','failed','refunded','partially_refunded'].includes(paymentStatus))throw Error('Invalid payment status');
 return {externalOrderId,customer:{name,phone,email,address},items,currency,totalAmount:amount(p.totalAmount,'order total'),paymentStatus};
}
function magentoPayment(order){
 const total=number(order.grand_total,'order total');
 if(order.total_paid===null||order.total_paid===undefined)return 'unknown';
 const paid=amount(order.total_paid,'paid amount'),refunded=order.total_refunded==null?0:amount(order.total_refunded,'refund amount');
 if(paid>0&&refunded>=paid)return 'refunded';
 if(refunded>0)return 'partially_refunded';
 if(total>0&&paid>=amount(total,'order total'))return 'paid';
 if(paid>0)return 'partially_paid';
 return 'unknown';
}
export function mapMagentoOrder(order){
 const id=positiveId(order.entity_id);
 const shippingAddresses=(order.extension_attributes?.shipping_assignments??[]).map(a=>a?.shipping?.address).filter(Boolean);
 if(shippingAddresses.length>1)throw Error('Multiple shipping addresses require manual order import');
 const ship=shippingAddresses[0]??{},bill=order.billing_address??{};
 if(!Array.isArray(order.items))throw Error('Invalid items');
 const top=order.items.filter(i=>!i.parent_item_id||Number(i.parent_item_id)===0);
 const items=top.map(i=>{
  const count=quantity(i.qty_ordered);
  let price=number(i.price,'unit price');
  if(price===0){
   const children=order.items.filter(c=>c.parent_item_id!=null&&String(c.parent_item_id)===String(i.item_id));
   if(children.length){
    price=children.reduce((sum,c)=>sum+number(c.row_total,'bundle row total'),0)/count;
   }
  }
  return item(i.name,count,amount(price,'unit price'),i.sku);
 });
 return validatePayload({externalOrderId:'magento:'+id,customer:{
  name:fullName(ship.firstname,ship.lastname)||fullName(order.customer_firstname,order.customer_lastname)||fullName(bill.firstname,bill.lastname),
  phone:ship.telephone||bill.telephone||null,email:order.customer_email||bill.email||null,
  address:join([ship.street,ship.city,ship.region,ship.postcode,ship.country_id])||null
 },items,currency:order.order_currency_code,totalAmount:order.grand_total,paymentStatus:magentoPayment(order)});
}
export function mapOpenCartOrder(order,products){
 const id=positiveId(order.order_id);
 if(!Number.isInteger(Number(order.order_status_id))||Number(order.order_status_id)<1)throw Error('Incomplete checkout');
 const rate=number(order.currency_value,'currency rate');if(rate<=0)throw Error('Invalid currency rate');
 if(!Array.isArray(products))throw Error('Invalid items');
 const items=products.map(p=>{
  if(positiveId(p.order_id)!==id)throw Error('Mismatched order products');
  // OpenCart stores order values in base currency and the conversion rate at checkout.
  // Its "model" field is not necessarily a SKU, so do not invent one.
  return item(p.name,p.quantity,amount(p.price,'unit price',rate));
 });
 return validatePayload({externalOrderId:'opencart:'+id,customer:{
  name:fullName(order.shipping_firstname,order.shipping_lastname)||fullName(order.firstname,order.lastname),
  phone:order.telephone||null,email:order.email||null,address:join([order.shipping_address_1,order.shipping_address_2,order.shipping_city,order.shipping_zone,order.shipping_postcode,order.shipping_country])||null
 },items,currency:order.currency_code,totalAmount:amount(order.total,'order total',rate),paymentStatus:'unknown'});
}
function httpsUrl(value,label){
 let url;try{url=new URL(value);}catch{throw Error(label+' must be HTTPS');}
 if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw Error(label+' must be HTTPS without credentials, query or fragment');
 return url;
}
function sinceDate(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value))throw Error('Invalid since; use YYYY-MM-DD HH:mm:ss');
 const d=new Date(value.replace(' ','T')+'Z');
 if(Number.isNaN(+d)||d.toISOString().slice(0,19).replace('T',' ')!==value)throw Error('Invalid since date');
 return value;
}
const prefix=value=>{if(typeof value!=='string'||!/^[A-Za-z0-9_]{0,40}$/.test(value))throw Error('Invalid tablePrefix');return value;};
const storeCode=value=>{if(typeof value!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(value))throw Error('Invalid storeCode');return value;};
export function validateConfig(c){
 if(!c||!['magento','opencart'].includes(c.platform))throw Error('Invalid platform');
 const webhook=httpsUrl(c.webhookUrl,'webhookUrl');
 if(!/^\/api\/website\/orders\/webhook\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(webhook.pathname))throw Error('Invalid BartaCare webhook path');
 if(typeof c.webhookToken!=='string'||!/^bcwo_[A-Za-z0-9_-]{43}$/.test(c.webhookToken))throw Error('Invalid webhookToken');
 if(typeof c.stateFile!=='string'||!isAbsolute(c.stateFile))throw Error('stateFile must be an absolute private path');
 const clean={platform:c.platform,webhookUrl:webhook.href,webhookToken:c.webhookToken,stateFile:resolve(c.stateFile),since:sinceDate(c.since),storeId:nonnegativeId(c.storeId,'storeId')};
 const maxPages=Number(c.maxPages??3);
 if(!Number.isInteger(maxPages)||maxPages<1||maxPages>20)throw Error('maxPages must be 1–20');
 clean.maxPages=maxPages;
 if(c.platform==='magento'){
  clean.storeUrl=httpsUrl(c.storeUrl,'storeUrl').href.replace(/\/+$/,'');clean.storeCode=storeCode(c.storeCode);
  for(const k of ['consumerKey','consumerSecret','accessToken','accessTokenSecret'])clean[k]=str(c[k],512,k);
 }else{
  clean.tablePrefix=prefix(c.tablePrefix);
  if(typeof c.mysqlOptionFile!=='string'||!isAbsolute(c.mysqlOptionFile))throw Error('mysqlOptionFile must be an absolute private path');
  clean.mysqlOptionFile=resolve(c.mysqlOptionFile);
  if(clean.mysqlOptionFile===clean.stateFile)throw Error('State and MySQL option file must differ');
 }
 return clean;
}
const oauthEncode=value=>encodeURIComponent(value).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
export function oauthAuthorization(url,c,{nonce=randomBytes(18).toString('hex'),timestamp=Math.floor(Date.now()/1000)}={}){
 const oauth={oauth_consumer_key:c.consumerKey,oauth_nonce:nonce,oauth_signature_method:'HMAC-SHA256',oauth_timestamp:String(timestamp),oauth_token:c.accessToken,oauth_version:'1.0'};
 const pairs=[...url.searchParams.entries(),...Object.entries(oauth)].map(([k,v])=>[oauthEncode(k),oauthEncode(v)]);
 pairs.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:a[1]<b[1]?-1:a[1]>b[1]?1:0);
 const combined=pairs.map(([k,v])=>k+'='+v).join('&');
 const base=['GET',url.origin+url.pathname,combined].map(oauthEncode).join('&');
 const key=oauthEncode(c.consumerSecret)+'&'+oauthEncode(c.accessTokenSecret);
 oauth.oauth_signature=createHmac('sha256',key).update(base).digest('base64');
 return 'OAuth '+Object.entries(oauth).map(([k,v])=>k+'="'+oauthEncode(v)+'"').join(', ');
}
const magentoFields='items[entity_id,store_id,customer_firstname,customer_lastname,customer_email,order_currency_code,grand_total,total_paid,total_refunded,billing_address[firstname,lastname,telephone,email],extension_attributes[shipping_assignments[shipping[address[firstname,lastname,telephone,street,city,region,postcode,country_id]]]],items[item_id,parent_item_id,name,sku,qty_ordered,price,row_total]],total_count';
export function magentoOrdersUrl(c,after){
 const url=new URL(httpsUrl(c.storeUrl,'storeUrl').href.replace(/\/+$/,'')+'/rest/'+storeCode(c.storeCode)+'/V1/orders');
 const filters=[['store_id',nonnegativeId(c.storeId,'storeId'),'eq'],['created_at',sinceDate(c.since),'gteq'],['entity_id',nonnegativeId(after,'cursor'),'gt']];
 filters.forEach(([field,value,condition],index)=>{
  const root='searchCriteria[filter_groups]['+index+'][filters][0]';
  url.searchParams.set(root+'[field]',field);url.searchParams.set(root+'[value]',String(value));url.searchParams.set(root+'[condition_type]',condition);
 });
 url.searchParams.set('searchCriteria[sortOrders][0][field]','entity_id');
 url.searchParams.set('searchCriteria[sortOrders][0][direction]','ASC');
 url.searchParams.set('searchCriteria[pageSize]',String(PAGE));
 url.searchParams.set('searchCriteria[currentPage]','1');
 url.searchParams.set('fields',magentoFields);
 return url;
}
function jsonSelect(fields){return 'SELECT JSON_OBJECT('+fields.map(f=>"'"+f+"', "+f).join(', ')+')';}
const ocOrderFields=['order_id','store_id','order_status_id','firstname','lastname','email','telephone','shipping_firstname','shipping_lastname','shipping_address_1','shipping_address_2','shipping_city','shipping_zone','shipping_postcode','shipping_country','currency_code','currency_value','total'];
export function openCartOrderSql(c,after){
 return jsonSelect(ocOrderFields)+' FROM `'+prefix(c.tablePrefix)+'order` WHERE store_id = '+nonnegativeId(c.storeId,'storeId')+" AND date_added >= '"+sinceDate(c.since)+"' AND order_status_id > 0 AND order_id > "+nonnegativeId(after,'cursor')+' ORDER BY order_id ASC LIMIT '+PAGE;
}
export function openCartProductSql(c,ids){
 if(!Array.isArray(ids)||!ids.length||ids.length>PAGE)throw Error('Invalid order IDs');
 return jsonSelect(['order_product_id','order_id','name','quantity','price'])+' FROM `'+prefix(c.tablePrefix)+'order_product` WHERE order_id IN ('+ids.map(x=>positiveId(x)).join(',')+') ORDER BY order_id, order_product_id';
}
async function boundedJson(response,max){
 const reader=response.body?.getReader();
 if(!reader)throw Error('Missing response body');
 try{
  let size=0;const chunks=[];
  while(true){
   const {done,value}=await reader.read();if(done)break;
   size+=value.byteLength;if(size>max){await reader.cancel();throw Error('Response too large');}
   chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
 }finally{reader.releaseLock();}
}
async function magentoPage(c,after){
 const url=magentoOrdersUrl(c,after);
 const response=await fetch(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(15_000),headers:{Authorization:oauthAuthorization(url,c),Accept:'application/json'}});
 if(!response.ok){await response.body?.cancel();throw Error('Magento Orders GET failed (HTTP '+response.status+')');}
 const result=await boundedJson(response,8*1024*1024);
 if(!Array.isArray(result.items)||result.items.length>PAGE)throw Error('Invalid Magento order page');
 return result.items.map(raw=>{
  if(Number(raw.store_id)!==c.storeId)throw Error('Magento returned another store');
  return {id:positiveId(raw.entity_id),raw};
 });
}
const execFileAsync=promisify(execFile);
async function mysqlRows(c,sql){
 // No shell, no password arguments or raw errors/logs. Use an owner-only option file.
 let stdout;
 try{
  ({stdout}=await execFileAsync('mysql',['--defaults-file='+c.mysqlOptionFile,'--batch','--raw','--skip-column-names','--connect-timeout=10','--default-character-set=utf8mb4','--execute='+sql],{timeout:20_000,maxBuffer:8*1024*1024,encoding:'utf8'}));
 }catch{throw Error('OpenCart read-only database query failed');}
 return stdout.trim()?stdout.trim().split(/\r?\n/).map(s=>JSON.parse(s)):[];
}
async function openCartPage(c,after){
 const orders=await mysqlRows(c,openCartOrderSql(c,after));
 if(orders.length>PAGE)throw Error('Invalid OpenCart order page');
 if(!orders.length)return [];
 const products=await mysqlRows(c,openCartProductSql(c,orders.map(o=>positiveId(o.order_id))));
 const grouped=new Map();
 for(const product of products){
  const id=positiveId(product.order_id);
  if(!grouped.has(id))grouped.set(id,[]);
  grouped.get(id).push(product);
 }
 return orders.map(raw=>{
  if(Number(raw.store_id)!==c.storeId)throw Error('OpenCart returned another store');
  const id=positiveId(raw.order_id);
  return {id,raw,products:grouped.get(id)??[]};
 });
}
export async function postOrder(c,payload,transport=fetch){
 const body=JSON.stringify(validatePayload(payload));
 if(Buffer.byteLength(body)>32000)throw Error('Webhook payload too large');
 const response=await transport(c.webhookUrl,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15_000),headers:{Authorization:'Bearer '+c.webhookToken,'Content-Type':'application/json'},body});
 if(![200,201].includes(response.status)){
  await response.body?.cancel();
  const err=Error('Webhook rejected order (HTTP '+response.status+')');
  err.credentialFailed=[401,403].includes(response.status);
  throw err;
 }
 let result;try{result=await boundedJson(response,16384);}catch{throw Error('Webhook response was invalid');}
 if(!result||!['string','number'].includes(typeof result.orderId)||!String(result.orderId).trim()||typeof result.duplicate!=='boolean')throw Error('Webhook response was invalid');
 return result;
}
export async function runBridge({state,save,page,map,send,maxPages=3,dryRun=false}){
 const result={delivered:0,failed:0,invalid:0,previewed:0,failedOrderIds:[],invalidOrderIds:[],credentialFailed:false};
 const attempted=new Set();let blocked=false;
 // Retry the exact previously persisted payload after timeout or lost response.
 // Do not refresh it from the source, which might have been edited in the meantime.
 async function deliver(id){
  attempted.add(id);
  try{await send(state.pending[id]);}
  catch(e){result.failed++;if(result.failedOrderIds.length<20)result.failedOrderIds.push(id);if(e.credentialFailed){blocked=true;result.credentialFailed=true;}return;}
  state.delivered[id]=true;delete state.pending[id];await save();result.delivered++;
 }
 if(!dryRun){
  for(const id of Object.keys(state.pending).slice(0,PAGE)){
   await deliver(id);if(blocked)return result;
  }
 }
 let after=dryRun?0:state.scanAfterId;
 for(let n=0;n<maxPages;n++){
  const rows=await page(after);
  if(!Array.isArray(rows)||rows.length>PAGE)throw Error('Invalid source page');
  for(const row of rows){
   const id=positiveId(row.id);if(id<=after)throw Error('Unsorted source order page');
   if(!has(state.delivered,id)&&!has(state.pending,id)&&!attempted.has(String(id))){
    let payload;try{payload=validatePayload(await map(row));}
    catch{result.invalid++;if(result.invalidOrderIds.length<20)result.invalidOrderIds.push(String(id));}
    if(payload&&payload.externalOrderId!==('magento:'+id)&&payload.externalOrderId!==('opencart:'+id)){result.invalid++;if(result.invalidOrderIds.length<20)result.invalidOrderIds.push(String(id));payload=null;}
    if(payload){
     if(dryRun){result.previewed++;}else{
      if(Object.keys(state.pending).length>=MAX_PENDING)throw Error('Too many undelivered orders; resolve pending retries');
      // Persist before POST; exact retries then remain safe across crashes.
      state.pending[id]=payload;await save();await deliver(String(id));
      if(blocked)return result;
     }
    }
   }
   after=id;
  }
  if(rows.length<PAGE)after=0;
  if(!dryRun){state.scanAfterId=after;await save();}
  if(after===0)break;
 }
 return result;
}
async function privateFile(path,optional=false){
 let info;
 try{info=await lstat(path);}catch(e){if(optional&&e.code==='ENOENT')return false;throw Error('Private file is unavailable');}
 if(!info.isFile()||(info.mode&0o077)||(typeof process.getuid==='function'&&info.uid!==process.getuid()))throw Error('Private file must be an owner-only regular file (chmod 600)');
 if(info.size>MAX_STATE)throw Error('Private file exceeds size limit');
 return true;
}
function identity(c){
 return createHash('sha256').update(JSON.stringify([c.platform,c.webhookUrl,c.storeUrl??c.mysqlOptionFile,c.storeCode??c.tablePrefix,c.storeId,c.since])).digest('hex');
}
async function loadState(c){
 const source=identity(c);
 if(!await privateFile(c.stateFile,true))return {version:1,source,scanAfterId:0,delivered:{},pending:{}};
 const s=JSON.parse(await readFile(c.stateFile,'utf8'));
 if(s.version!==1||s.source!==source||!Number.isSafeInteger(s.scanAfterId)||s.scanAfterId<0||
  !s.delivered||Array.isArray(s.delivered)||typeof s.delivered!=='object'||
  !s.pending||Array.isArray(s.pending)||typeof s.pending!=='object'||Object.keys(s.pending).length>MAX_PENDING)throw Error('State does not match this connector; do not reuse for another store, starting point or webhook');
 for(const [id,v] of Object.entries(s.delivered))if(!/^\d+$/.test(id)||v!==true)throw Error('Invalid state');
 for(const [id,p] of Object.entries(s.pending)){
  if(!/^\d+$/.test(id)||has(s.delivered,id)||p.externalOrderId!==c.platform+':'+id)throw Error('Invalid pending order');
  validatePayload(p);
 }
 return s;
}
async function saveState(c,s){
 const body=JSON.stringify(s);
 if(Buffer.byteLength(body)>MAX_STATE)throw Error('State size limit reached; contact your store administrator');
 const temp=c.stateFile+'.'+randomBytes(8).toString('hex')+'.tmp';
 // Atomic rename, no shared/public state file. fsync file before advancing.
 const f=await open(temp,'wx',0o600);
 try{await f.writeFile(body,'utf8');await f.sync();await f.close();await rename(temp,c.stateFile);}
 catch(e){await f.close().catch(()=>{});await unlink(temp).catch(()=>{});throw e;}
}
async function main(){
 process.umask(0o077);
 const args=process.argv.slice(2);
 const dryRun=args.includes('--dry-run');
 const files=args.filter(a=>a!=='--dry-run');
 if(files.length!==1||files[0].startsWith('--'))throw Error('Usage: node bartacare-store-bridge.mjs /private/config.json [--dry-run]');
 const configFile=resolve(files[0]);
 await privateFile(configFile);
 const c=validateConfig(JSON.parse(await readFile(configFile,'utf8')));
 if(c.stateFile===configFile||c.mysqlOptionFile===configFile)throw Error('Config, state and database option files must differ');
 if(c.platform==='opencart')await privateFile(c.mysqlOptionFile);
 let lock;
 const lockFile=c.stateFile+'.lock';
 if(!dryRun){
  try{lock=await open(lockFile,'wx',0o600);}
  catch{throw Error('Bridge is already running or previous lock remains; verify before removing it');}
 }
 try{
  const state=await loadState(c);
  const result=await runBridge({state,save:()=>saveState(c,state),
   page:after=>c.platform==='magento'?magentoPage(c,after):openCartPage(c,after),
   map:row=>c.platform==='magento'?mapMagentoOrder(row.raw):mapOpenCartOrder(row.raw,row.products),
   send:payload=>postOrder(c,payload),maxPages:c.maxPages,dryRun});
  // Never print any customer data, credential, source URL, SQL or payload.
  console.log(JSON.stringify({mode:dryRun?'dry-run':'deliver',...result,pending:Object.keys(state.pending).length}));
  if(result.failed||result.invalid)process.exitCode=1;
 }finally{
  if(lock){await lock.close();await unlink(lockFile);}
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 main().catch(()=>{console.error('BartaCare bridge failed. Check private configuration, connectivity, read-only permissions, lock and logs; no customer data or credentials are printed.');process.exitCode=1;});
}
