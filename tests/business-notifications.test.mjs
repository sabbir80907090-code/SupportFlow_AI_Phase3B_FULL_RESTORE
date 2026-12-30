import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const code=readFileSync(new URL('../lib/business-notifications.ts',import.meta.url),'utf8').replace(/export /g,'');
const api=new Function(ts.transpileModule(code,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';return {notificationSnapshot,notificationCategoryCount,notificationItemCount,notificationCountLabel,NOTIFICATION_COUNT_CAP,LOW_STOCK_THRESHOLD,NOTIFICATION_POLL_MS}')();
const sample={pending_orders:3,unanswered_chats:2,message_delivery_checks:0,failed_deliveries:1,low_stock:100,pending_revision:'a'.repeat(64)};
test('snapshot accepts only bounded integer counters and opaque pending revision, strips extra values',()=>{
 const parsed=api.notificationSnapshot({...sample,customer_name:'Not returned to UI'});
 assert.deepEqual(parsed,sample);assert.equal(api.notificationCategoryCount(parsed),4);assert.equal(api.notificationItemCount(parsed),106);
 for(const value of [null,undefined,[],{}, {...sample,low_stock:null},{...sample,pending_orders:-1},{...sample,pending_orders:'3'},{...sample,pending_orders:1.5},{...sample,low_stock:101},{...sample,pending_revision:'raw-order-id'}])assert.equal(api.notificationSnapshot(value),null);
 assert.equal(api.notificationCountLabel(99),'99');assert.equal(api.notificationCountLabel(100),'99+');assert.equal(api.LOW_STOCK_THRESHOLD,5);assert.equal(api.NOTIFICATION_POLL_MS,15000);
});
test('poll is scoped, foreground-only, abortable, and only meaningful pending replacements refresh the order page',()=>{
 const ui=readFileSync(new URL('../components/business-notifications.tsx',import.meta.url),'utf8');
 assert.match(ui,/rpc\('business_notification_snapshot',\{p_business_id:businessId\}\)/);
 assert.match(ui,/document\.visibilityState!=='visible'/);assert.match(ui,/inFlight/);assert.match(ui,/abortSignal\(controller\.signal\)/);
 assert.match(ui,/visibilitychange/);assert.match(ui,/clearInterval\(timer\)/);assert.match(ui,/previousPending!==null&&previousPending!==snapshot\.pending_revision/);
 assert.match(ui,/result\?\.scope===scope/);assert.match(ui,/Showing last known counts/);assert.match(ui,/notificationItemCount/);assert.match(ui,/aria-live="polite"/);assert.match(ui,/onOpenOrders\('pending'\)/);assert.match(ui,/onOpenOrders\('all'\)/);assert.match(ui,/onOpenCourierIssues/);
 assert.doesNotMatch(ui,/Notification\.requestPermission|pushManager|serviceWorker|\.insert\(|\.update\(|\.delete\(/);
});
test('consolidated notification query is membership-scoped, bounded, and leaves opt-in push unchanged',()=>{
 const migration=readFileSync(new URL('../supabase/migrations/202612300010_business_notifications.sql',import.meta.url),'utf8');
 assert.match(migration,/m\.business_id=p_business_id and m\.user_id=v_uid/);assert.match(migration,/security definer set search_path=''/);assert.match(migration,/security invoker set search_path=''/);
 assert.match(migration,/stock_quantity between 0 and 5/);assert.match(migration,/c\.assigned_to is null or c\.assigned_to=v_uid/);assert.match(migration,/q\.status='needs_review'/);
 assert.match(migration,/booking_state='submitting'.*interval '2 minutes'/);assert.match(migration,/sha256/);assert.match(migration,/cardinality\(supportflow_private\.business_courier_attention_ids/);
 assert.doesNotMatch(migration,/inbox_push_(?:devices|queue)|enqueue_inbox_push|cron\.schedule|net\.http/);
 for(const part of ['pending','waiting','uncertain','deliveries','low'])assert.match(migration,new RegExp('limit 100\\) '+part));
});
