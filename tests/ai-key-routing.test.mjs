import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const mod={};new Function('exports',ts.transpileModule(readFileSync(new URL('../lib/ai-key-routing.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(mod);
const {routedKeys,healthCooldown,httpHealth,isKeyPurpose}=mod;
const now=Date.parse('2026-12-22T12:00:00Z');
const key=(id,purpose,priority=1,extra={})=>({id,purpose,priority,enabled:true,cooldown_until:null,...extra});
test('dedicated keys before shared before backup, with no cross-role key use',()=>{
 const rows=[key('backup','backup',1),key('shared','shared',1),key('chat2','customer_chatbot',50),key('chat1','customer_chatbot',1),key('copilot','admin_copilot'),key('disabled','customer_chatbot',0,{enabled:false}),key('bad','invalid')];
 assert.deepEqual(routedKeys(rows,'customer_chatbot',now).map(k=>k.id),['chat1','chat2','shared','backup']);
 assert.deepEqual(routedKeys(rows,'admin_copilot',now).map(k=>k.id),['copilot','shared','backup']);
 assert.equal(rows[0].id,'backup','does not mutate input');
});
test('cooldown and malformed values fail closed; expired cooldown is eligible',()=>{
 const rows=[key('future','shared',1,{cooldown_until:new Date(now+1000).toISOString()}),key('bad-date','shared',1,{cooldown_until:'invalid'}),key('expired','shared',1,{cooldown_until:new Date(now).toISOString()})];
 assert.deepEqual(routedKeys(rows,'admin_copilot',now).map(k=>k.id),['expired']);
 assert.deepEqual(routedKeys(rows,'admin_copilot',now+1000).map(k=>k.id),['expired','future']);
});
test('health status and Retry-After parsing preserve cooldown bounds',()=>{
 assert.equal(httpHealth(429),'rate_limited');
 assert.equal(httpHealth(403),'auth_error');
 assert.equal(httpHealth(503),'unavailable');
 assert.equal(httpHealth(400),'http_error');
 assert.equal(Date.parse(healthCooldown('rate_limited','120',now)),now+120000);
 assert.equal(Date.parse(healthCooldown('rate_limited','Thu, 22 Dec 2026 12:03:00 GMT',now)),now+180000);
 assert.equal(Date.parse(healthCooldown('rate_limited','bad',now)),now+60000);
 assert.equal(Date.parse(healthCooldown('rate_limited','99999999',now)),now+86400000);
 assert.equal(healthCooldown('ready',null,now),null);
 assert.equal(isKeyPurpose('customer_chatbot'),true);assert.equal(isKeyPurpose('anything'),false);
});
