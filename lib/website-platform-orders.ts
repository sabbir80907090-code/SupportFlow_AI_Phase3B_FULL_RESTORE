import {createHmac,timingSafeEqual} from 'node:crypto';
import {normalizeWebsiteOrder,type WebsiteOrderInput,type WebsiteOrderPaymentStatus} from './website-order-input';

export type NativeWebsitePlatform='woocommerce'|'shopify';
type Fields=Record<string,unknown>;

// WooCommerce REST webhooks and classic Shopify order webhooks both sign the exact body with HMAC-SHA256.
// See https://developer.woocommerce.com/docs/apis/rest-api/v3/webhooks/ and
// https://shopify.dev/docs/apps/build/webhooks/verify-deliveries . The caller chooses the correct signature header.
export function verifyNativeWebsiteSignature(platform:NativeWebsitePlatform,raw:Buffer,header:string|null,secret:string):boolean{
 if((platform!=='woocommerce'&&platform!=='shopify')||!secret||!header||!/^[A-Za-z0-9+/]{43}=$/.test(header))return false;
 const signature=Buffer.from(header,'base64');
 if(signature.length!==32||signature.toString('base64')!==header)return false;
 return timingSafeEqual(createHmac('sha256',secret).update(raw).digest(),signature);
}
function fields(value:unknown,label:string):Fields{
 if(value===null||typeof value!=='object'||Array.isArray(value))throw Error('Invalid '+label);
 return value as Fields;
}
function optionalFields(value:unknown,label:string):Fields{
 return value===undefined||value===null?{}:fields(value,label);
}
function nonempty(...values:unknown[]):string|undefined{
 return values.find((v):v is string=>typeof v==='string'&&Boolean(v.trim()));
}
function personName(person:Fields):string|undefined{
 const full=[nonempty(person.first_name),nonempty(person.last_name)].filter(Boolean).join(' ');
 return nonempty(person.name,full);
}
function contactPhone(...values:unknown[]):string|null{
 for(const value of values){
  if(typeof value!=='string'||value.length>40||/[\u0000-\u001f\u007f]/.test(value))continue;
  const phone=value.trim().replace(/[ ()-]/g,'');
  if(/^\+?\d{7,15}$/.test(phone))return phone;
 }
 return null;
}
function contactEmail(...values:unknown[]):string|null{
 for(const value of values){
  if(typeof value==='string'&&value.length<=254&&!/[\u0000-\u001f\u007f]/.test(value)&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()))return value.trim();
 }
 return null;
}
function address(person:Fields,platform:NativeWebsitePlatform):string|null{
 const parts=platform==='woocommerce'
  ?[person.address_1,person.address_2,person.city,person.state,person.postcode,person.country]
  :[person.address1,person.address2,person.city,person.province,person.zip,nonempty(person.country,person.country_code)];
 // A country alone may be a checkout default, not an address. Never treat that as a delivery address.
 if(!parts.slice(0,-1).some(v=>typeof v==='string'&&v.trim()))return null;
 return parts.map(v=>nonempty(v)).filter(Boolean).join(', ');
}
function externalId(order:Fields,platform:NativeWebsitePlatform):string{
 const raw=order.id;
 const direct=typeof raw==='number'&&Number.isSafeInteger(raw)&&raw>0?String(raw):typeof raw==='string'&&/^[1-9]\d{0,19}$/.test(raw)?raw:null;
 if(platform==='shopify'&&order.admin_graphql_api_id!=null){
  const gid=typeof order.admin_graphql_api_id==='string'?/^gid:\/\/shopify\/Order\/([1-9]\d{0,19})$/.exec(order.admin_graphql_api_id)?.[1]:null;
  if(!gid)throw Error('Invalid Shopify order ID');
  // JS JSON.parse rounds 64-bit REST numeric IDs; the GID preserves the exact ID as text.
  // Reject contradictions, rather than trust a numeric approximation or use a display order number.
  if(raw!=null&&!(direct?direct===gid:typeof raw==='number'&&Number.isInteger(raw)&&raw>0&&raw===Number(gid)))throw Error('Conflicting Shopify order ID');
  return gid;
 }
 if(!direct)throw Error('Invalid external order ID');
 return direct;
}
function amount(value:unknown,label:string):number{
 // Exact decimal amounts only. Allow extra trailing zeroes from store precision settings;
 // never round a nonzero fraction beyond the local numeric(14,2) scale.
 if(typeof value==='string'){
  if(!/^\d{1,12}(?:\.\d{1,2}0*)?$/.test(value)||value.length>32)throw Error('Invalid '+label);
  return Number(value);
 }
 if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>999999999999.99||Number(value.toFixed(2))!==value)throw Error('Invalid '+label);
 return value;
}
function shopAmount(scalar:unknown,moneySet:unknown,currency:string,label:string):number{
 const direct=scalar===undefined||scalar===null?null:amount(scalar,label);
 if(moneySet===undefined||moneySet===null){
  if(direct===null)throw Error('Missing '+label);
  return direct;
 }
 const money=fields(fields(moneySet,label+' set').shop_money,label+' shop currency');
 if(money.currency_code!==currency)throw Error('Conflicting '+label+' currency');
 const inShopCurrency=amount(money.amount,label);
 if(direct!==null&&direct!==inShopCurrency)throw Error('Conflicting '+label);
 return inShopCurrency;
}
function paidDate(value:unknown):boolean{
 return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?$/.test(value)&&Number.isFinite(Date.parse(value));
}
function wooPayment(order:Fields):WebsiteOrderPaymentStatus{
 if(order.status==='refunded')return 'refunded';
 if(order.status==='failed')return 'failed';
 // WooCommerce can auto-populate date_paid when moving to processing, even for COD.
 // COD remains unpaid until collection; completion is not independent evidence of collection.
 // https://woocommerce.com/document/cash-on-delivery/
 if(order.payment_method==='cod'){
  if(order.status==='pending'||order.status==='processing')return 'unpaid';
  if(order.status==='on-hold')return 'pending';
  return 'unknown';
 }
 if(paidDate(order.date_paid)||paidDate(order.date_paid_gmt))return 'paid';
 if(order.date_paid!=null&&order.date_paid!==''||order.date_paid_gmt!=null&&order.date_paid_gmt!=='')return 'unknown';
 if(order.status==='pending')return 'unpaid';
 if(order.status==='on-hold')return 'pending';
 return 'unknown';
}
function shopPayment(status:unknown):WebsiteOrderPaymentStatus{
 switch(status){
  case 'pending':case 'authorized':case 'paid':case 'partially_paid':case 'refunded':case 'partially_refunded':return status;
  default:return 'unknown'; // voided is not a completed payment or a refund; no corresponding local status.
 }
}

/** Normalize only a native new-order JSON snapshot, never an edit or status update. Validate topic and signature before calling. */
export function normalizeNativeWebsiteOrder(platform:NativeWebsitePlatform,payload:unknown):WebsiteOrderInput{
 if(platform!=='woocommerce'&&platform!=='shopify')throw Error('Unsupported website platform');
 const order=fields(payload,'order');
 const shop=platform==='shopify';
 if(!shop&&['checkout-draft','draft','auto-draft','new','trash'].some(status=>status===order.status))throw Error('Order not placed');
 const shipping=optionalFields(shop?order.shipping_address:order.shipping,'shipping address');
 const billing=optionalFields(shop?order.billing_address:order.billing,'billing address');
 const customer=shop?optionalFields(order.customer,'customer'):{};
 const currency=order.currency;
 if(typeof currency!=='string'||!/^[A-Z]{3}$/.test(currency))throw Error('Invalid currency');
 if(!Array.isArray(order.line_items)||order.line_items.length<1||order.line_items.length>20)throw Error('Items must contain 1–20 products');
 // Checkout recipient and delivery address take precedence. Do not substitute a saved customer profile address.
 const person={
  name:nonempty(personName(shipping),personName(billing),personName(customer)),
  phone:contactPhone(shipping.phone,order.phone,billing.phone,customer.phone),
  email:contactEmail(order.email,order.contact_email,billing.email,customer.email),
  address:address(shipping,platform)??address(billing,platform),
 };
 const items=order.line_items.map(entry=>{
  const line=fields(entry,'line item');
  return {name:shop?nonempty(line.name,line.title):line.name,quantity:line.quantity,sku:line.sku??null,
   unitPrice:shop?shopAmount(line.price,line.price_set,currency,'unit price'):amount(line.price,'unit price')};
 });
 // Use the order's independently reported total (including fees/discounts/shipping/taxes).
 // Shopify's original checkout total is intentionally not its later "current" total or presentment money.
 const totalAmount=shop?shopAmount(order.total_price,order.total_price_set,currency,'order total'):amount(order.total,'order total');
 return normalizeWebsiteOrder({externalOrderId:externalId(order,platform),customer:person,items,currency,totalAmount,paymentStatus:shop?shopPayment(order.financial_status):wooPayment(order)});
}
