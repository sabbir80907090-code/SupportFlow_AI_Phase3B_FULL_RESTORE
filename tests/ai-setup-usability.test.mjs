import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const page=readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
const settings=readFileSync(new URL('../components/support-ai-settings.tsx',import.meta.url),'utf8');
const keys=readFileSync(new URL('../components/gemini-key-manager.tsx',import.meta.url),'utf8');
const usage=readFileSync(new URL('../components/ai-usage-dashboard.tsx',import.meta.url),'utf8');

test('AI Setup prioritizes replies and accounts before cost information',()=>{
 const branch=page.slice(page.indexOf("{tab==='API Key Management'&&"),page.indexOf("{tab==='Inbox'&&<UnifiedInbox"));
 assert.ok(branch.indexOf('<SupportAiSettings')<branch.indexOf('<GeminiKeyManager'));
 assert.ok(branch.indexOf('<GeminiKeyManager')<branch.indexOf('view="summary"'));
 assert.match(branch,/isOwner\?<GeminiKeyManager/);
 assert.match(branch,/canDecide&&<AiUsageDashboard/);
 assert.match(branch,/<details[^>]*>[\s\S]*?<summary[^>]*>[\s\S]*?Monthly budget/);
 assert.match(branch,/Advanced model pricing/);
});

test('automatic replies do not present a failed read as disabled and prevent blind edits',()=>{
 assert.match(settings,/loadError\?'Unavailable'/);
 assert.match(settings,/disabled=\{!canEdit\|\|loading\|\|!!loadError\|\|saving\|\|promptSaving\}/);
 assert.match(settings,/Try again/);
 assert.match(settings,/Business instructions/);
 assert.match(settings,/Save instructions/);
});

test('connected accounts expose active count and chosen model without revealing full API keys',()=>{
 assert.match(keys,/Loading AI accounts/);
 assert.match(keys,/activeCount/);
 assert.match(keys,/Key ending ••••\{k.key_hint\}/);
 assert.match(keys,/Model: \{k.model\}/);
 assert.match(keys,/!loading&&!loadError&&!keys.length/);
 assert.match(keys,/type="password"/);
 assert.match(keys,/Permanently delete this API key/);
});

test('summary emphasizes known usage while retaining limitations and budget status',()=>{
 assert.match(usage,/This month/);
 assert.match(usage,/grid grid-cols-1 gap-3 min-\[360px\]:grid-cols-2/);
 assert.match(usage,/Provider balance is unavailable/);
 assert.match(usage,/Workspace budget remaining/);
 assert.match(usage,/Partial estimate: some calls have no pricing or usage/);
 assert.match(usage,/does not stop API calls/);
});
