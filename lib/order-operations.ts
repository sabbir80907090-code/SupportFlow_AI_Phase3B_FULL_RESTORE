export type FulfillmentStatus='not_started'|'packing'|'shipped'|'delivered'|'returned'|'cancelled';
export type ApprovalStatus='pending'|'confirmed'|'rejected'|'cancelled';
export type PaymentMethod='unknown'|'prepaid'|'cod';
export type PaymentEvent='received'|'cod_collected'|'cod_remitted'|'cod_fee'|'refund';
export const fulfillmentLabels:Record<FulfillmentStatus,string>={not_started:'Not started',packing:'Packing',shipped:'Shipped',delivered:'Delivered',returned:'Returned',cancelled:'Cancelled'};
export const paymentLabels:Record<PaymentEvent,string>={received:'Payment received by business',cod_collected:'COD collected by courier',cod_remitted:'COD remitted to business',cod_fee:'Courier fee deducted from COD',refund:'Refund already issued'};
const transitions:Record<FulfillmentStatus,FulfillmentStatus[]>={not_started:['packing','cancelled'],packing:['shipped','cancelled'],shipped:['delivered','returned'],delivered:['returned'],returned:[],cancelled:[]};
export function fulfillmentActions(approval:ApprovalStatus,stage:FulfillmentStatus):FulfillmentStatus[]{
 return approval==='confirmed'?[...(transitions[stage]??[])]:[];
}
export function orderDisplayStatus(approval:ApprovalStatus,stage?:FulfillmentStatus|null){
 return approval==='confirmed'&&stage&&stage!=='not_started'?stage:approval;
}
export function parsePaymentAmount(value:string):number|null{
 if(!/^\d{1,12}(?:\.\d{1,2})?$/.test(value.trim()))return null;
 const n=Number(value.trim());return Number.isFinite(n)&&n>0&&n<=999999999999.99?n:null;
}
export function orderLabel(value:string|null|undefined){return value?value.replace(/_/g,' ').replace(/^./,c=>c.toUpperCase()):'Not recorded';}
