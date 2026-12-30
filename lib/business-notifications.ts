export const NOTIFICATION_POLL_MS=15000;
export const NOTIFICATION_COUNT_CAP=100;
export const LOW_STOCK_THRESHOLD=5;
export type BusinessNotificationSnapshot={pending_orders:number;unanswered_chats:number;message_delivery_checks:number;failed_deliveries:number;low_stock:number;pending_revision:string};
const keys=['pending_orders','unanswered_chats','message_delivery_checks','failed_deliveries','low_stock'] as const;
/** Fail closed on malformed or partial data: a failed poll never means zero. */
export function notificationSnapshot(value:unknown):BusinessNotificationSnapshot|null{
 if(!value||typeof value!=='object')return null;
 const row=value as Record<string,unknown>;
 for(const key of keys)if(typeof row[key]!=='number'||!Number.isInteger(row[key])||(row[key] as number)<0||(row[key] as number)>NOTIFICATION_COUNT_CAP)return null;
 if(typeof row.pending_revision!=='string'||!/^[a-f0-9]{64}$/.test(row.pending_revision))return null;
 return {...Object.fromEntries(keys.map(key=>[key,row[key]])),pending_revision:row.pending_revision} as BusinessNotificationSnapshot;
}
export function notificationCategoryCount(snapshot:BusinessNotificationSnapshot){return keys.filter(key=>snapshot[key]>0).length;}
export function notificationItemCount(snapshot:BusinessNotificationSnapshot){return keys.reduce((sum,key)=>sum+snapshot[key],0);}
export function notificationCountLabel(count:number){return count>=NOTIFICATION_COUNT_CAP?'99+':String(count);}
