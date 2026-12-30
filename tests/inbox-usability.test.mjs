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
test('conversation rows show recent-message or unsent-draft snippets backed by a bounded tenant-scoped preview query',()=>{
 assert.match(inbox,/select\('id,support_messages\(text,direction\)'\)/);
 assert.match(inbox,/eq\('business_id',businessId\)\.in\('id',ids\)/);
 assert.match(inbox,/is\('support_messages.deleted_at',null\)/);
 assert.match(inbox,/limit\(1,\{referencedTable:'support_messages'\}\)/);
 assert.match(inbox,/className="inbox-row-preview/);
 assert.match(inbox,/Draft:/);
 assert.match(inbox,/Latest reply:/);
});
test('list controls expose filters, a newest-first option, and an explicit refresh recovery',()=>{
 assert.match(inbox,/aria-label="Channel and AI filters"/);
 assert.match(inbox,/Filters<\/span>/);
 assert.match(inbox,/Newest first/);
 assert.match(inbox,/Refresh conversations/);
 assert.match(inbox,/Could not refresh conversations/);
});
test('thread exposes delivery and reply mode in everyday language, with a labeled send action and queue feedback',()=>{
 assert.match(inbox,/AI paused/);
 assert.match(inbox,/Reply queued/);
 assert.match(inbox,/aria-live="polite"/);
 assert.match(inbox,/inbox-send-button[^>]*>.*Send/);
 assert.match(inbox,/Copy reply/);
});
