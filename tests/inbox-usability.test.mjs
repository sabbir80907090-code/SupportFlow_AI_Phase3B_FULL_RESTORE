import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const inbox=readFileSync(new URL('../components/unified-inbox.tsx',import.meta.url),'utf8');
const css=readFileSync(new URL('../app/globals.css',import.meta.url),'utf8');
const page=readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
test('inbox has a single list header, accessible compact filter controls and responsive list/detail',()=>{
 assert.match(inbox,/className="inbox-list-header/);
 assert.match(inbox,/aria-label="Clear search"/);
 assert.match(inbox,/aria-controls="inbox-extra-filters"/);
 assert.match(inbox,/className={.inbox-layout/);
 assert.match(css,/@container inbox \(min-width: 740px\)/);
 assert.doesNotMatch(page,/Workspace role: \{membership\?\.role/);
});
test('thread keeps a touch-sized compact composer, date grouping, and existing safe send and handoff paths',()=>{
 assert.match(inbox,/inbox-date-divider/);
 assert.match(inbox,/inbox-composer-input/);
 assert.match(inbox,/rows=\{1\}/);
 assert.match(inbox,/aria-label="Back to conversations"/);
 assert.match(inbox,/rpc\('queue_support_reply'/);
 assert.match(inbox,/rpc\('set_support_pause'/);
 assert.match(inbox,/rpc\('soft_delete_support_message'/);
 assert.match(css,/\.inbox-composer-input[^}]*font-size:1rem/);
});
