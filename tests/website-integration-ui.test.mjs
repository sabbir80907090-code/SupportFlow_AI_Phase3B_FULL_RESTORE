import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
const page=readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
const readIf=p=>existsSync(new URL(p,import.meta.url))?readFileSync(new URL(p,import.meta.url),'utf8'):'';
test('Website Integration is a dedicated owner/admin page with a single website link and order setup',()=>{
 const component=readIf('../components/website-integration.tsx');
 assert.match(page,/\|\x27Website Integration\x27/);
 assert.match(page,/canDecide&&<WebsiteIntegration/);
 assert.match(component,/<WebsiteAutoSync[^>]*includeKnowledge/);
 assert.match(component,/<WebsiteOrderIntegration/);
 assert.match(component,/One-way/);
 assert.match(component,/never changes the website/);
});
test('checkout orders use the unified business notification center and preserve website source review',()=>{
 assert.match(page,/<BusinessNotifications/);
 assert.match(page,/onPendingChanged/);
 assert.doesNotMatch(page,/pendingWebsiteOrders/);
 assert.match(page,/openOrders\(\x27pending\x27,\x27website_checkout\x27\)/);
});
test('order list exposes checkout source, external ID and independent payment status',()=>{
 assert.match(page,/external_order_id/);
 assert.match(page,/payment_status/);
 assert.match(page,/website_order_items/);
 assert.match(page,/Source: Website checkout/);
 assert.match(page,/Payment status/);
 assert.match(page,/p_decision:decision/);
 assert.match(page,/only BartaCare/);
});
test('website integration exposes only a collapsed checkout webhook setup; orders remain in Orders',()=>{
 const component=readIf('../components/website-integration.tsx');
 const setup=readIf('../components/website-order-integration.tsx');
 assert.match(component,/<details(?![^>]*\bopen\b)[^>]*>[\s\S]*?<summary[\s\S]*?Order webhook setup[\s\S]*?<\/summary>[\s\S]*?<WebsiteOrderIntegration[\s\S]*?<\/details>/);
 assert.doesNotMatch(component,/2\. Receive checkout orders/);
 assert.match(component,/Orders page/);
 assert.doesNotMatch(setup,/>Website orders<\/h3>/);
 assert.match(setup,/Generate webhook secret/);
 assert.match(page,/Source: Website checkout/);
});
