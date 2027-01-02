import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const m={exports:{}};
new Function('exports','module',ts.transpileModule(readFileSync(new URL('../lib/copilot-chat-ui.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m.exports,m);
const {groupThreads,shouldSendOnEnter}=m.exports;
test('history grouped by local calendar day, newest first, search filters loaded titles',()=>{
 const items=[{id:'x',title:'Older sales',updated_at:'2026-12-27T00:00:00Z'},{id:'a',title:'আজকের অর্ডার',updated_at:'2026-12-30T05:00:00Z'},{id:'b',title:'Sales yesterday',updated_at:'2026-12-29T03:00:00Z'}];
 assert.deepEqual(groupThreads(items,'',new Date('2026-12-30T06:00:00Z'),'Asia/Dhaka').map(g=>[g.key,g.threads.map(t=>t.id)]),[['today',['a']],['yesterday',['b']],['earlier',['x']]]);
 assert.deepEqual(groupThreads(items,' SALES ',new Date('2026-12-30T06:00:00Z'),'Asia/Dhaka').flatMap(g=>g.threads.map(t=>t.id)),['b','x']);
 assert.deepEqual(groupThreads(items,'missing'),[]);
});
test('desktop Enter only submits when no modifier or IME composition, mobile keeps newline',()=>{
 const e={key:'Enter',shiftKey:false,ctrlKey:false,metaKey:false,altKey:false,isComposing:false};
 assert.equal(shouldSendOnEnter(e,true),true);
 for(const k of ['shiftKey','ctrlKey','altKey','metaKey','isComposing'])assert.equal(shouldSendOnEnter({...e,[k]:true},true),false,k);
 assert.equal(shouldSendOnEnter(e,false),false);
 assert.equal(shouldSendOnEnter({...e,key:'a'},true),false);
});
test('chat layout retains keyboard and explicit confirmation paths, compact history and tools',()=>{
 const ui=readFileSync(new URL('../components/admin-copilot.tsx',import.meta.url),'utf8');
 assert.match(ui,/copilot-history-rail/);assert.match(ui,/aria-controls="copilot-history"/);
 assert.match(ui,/shouldSendOnEnter/);assert.match(ui,/copilot-tools-panel/);
 assert.match(ui,/ask\(\{action:'approve',tokens\}\)/);
 assert.match(ui,/ask\(\{action:'business-approve',token:approval.token\}\)/);
});
test('model and API key picker lives beside the plus menu in the message composer, not in the header',()=>{
 const ui=readFileSync(new URL('../components/admin-copilot.tsx',import.meta.url),'utf8');
 const header=ui.slice(ui.indexOf('<header className="copilot-chat-header">'),ui.indexOf('</header>',ui.indexOf('<header className="copilot-chat-header">')));
 const toolbar=ui.slice(ui.indexOf('className="copilot-composer-toolbar"'),ui.indexOf('className="copilot-send-button"'));
 assert.doesNotMatch(header,/<CopilotModelPicker/);
 assert.match(toolbar,/className="copilot-attachment-trigger"[\s\S]*?<CopilotModelPicker/);
 assert.equal((ui.match(/<CopilotModelPicker\b/g)||[]).length,1);
 assert.match(toolbar,/value=\{modelChoice\}.*onChange=\{setModelChoice\}/);
});
test('history is a closed-by-default non-modal pane inside Copilot, never over the main navigation',()=>{
 const ui=readFileSync(new URL('../components/admin-copilot.tsx',import.meta.url),'utf8');
 const css=readFileSync(new URL('../app/globals.css',import.meta.url),'utf8');
 const layout=ui.indexOf('<div className="copilot-chat-layout">');
 const pane=ui.indexOf('<aside id="copilot-history"');
 const conversation=ui.indexOf('<div className="copilot-conversation">');
 assert.ok(layout>=0&&layout<pane&&pane<conversation);
 assert.match(ui,/\[historyOpen,setHistoryOpen\]=useState\(false\)/);
 assert.match(ui,/historyOpen&&<aside id="copilot-history"/);
 assert.match(ui,/aria-expanded=\{historyOpen\}[^>]*aria-controls="copilot-history"/);
 assert.match(ui,/if\(!older\)\{clearConversation\(\);if\(window\.matchMedia/);
 assert.doesNotMatch(ui,/<dialog id="copilot-history"/);
 assert.match(css,/\.copilot-history-pane\s*\{[^}]*flex:/);
 assert.match(css,/\.copilot-chat-layout\s*\{[^}]*flex-direction:row/);
 assert.doesNotMatch(css,/\.copilot-history-pane[^{}]*\{[^}]*position:fixed/);
});
test('ten minutes of inactivity starts a new chat, while activity and unfinished work keep the conversation',()=>{
 const {COPILOT_IDLE_MS,shouldStartNewCopilotChat,initialCopilotThread,parseCopilotSession}=m.exports;
 assert.equal(COPILOT_IDLE_MS,600000);
 const now=Date.parse('2026-12-30T09:00:00Z');
 const active={now,lastActivityAt:now-599999,hasChat:true,protectedWork:false};
 assert.equal(shouldStartNewCopilotChat(active),false);
 assert.equal(shouldStartNewCopilotChat({...active,lastActivityAt:now-600000}),true);
 assert.equal(shouldStartNewCopilotChat({...active,lastActivityAt:now-600000,protectedWork:true}),false);
 assert.equal(shouldStartNewCopilotChat({...active,lastActivityAt:now-600000,hasChat:false}),false);
 assert.equal(shouldStartNewCopilotChat({...active,lastActivityAt:now+1000}),false);
 const threads=[{id:'recent',title:'Recent',updated_at:new Date(now-599999).toISOString()}];
 const old=[{...threads[0],updated_at:new Date(now-600000).toISOString()}];
 assert.equal(initialCopilotThread(threads,null,now),'recent');
 assert.equal(initialCopilotThread(old,null,now),null);
 assert.equal(initialCopilotThread(threads,{threadId:null,lastActivityAt:now-1000},now),null);
 assert.equal(initialCopilotThread(threads,{threadId:'older-selected',lastActivityAt:now-1000},now),'older-selected');
 assert.equal(initialCopilotThread(threads,{threadId:'older-selected',lastActivityAt:now-600000},now),null);
 assert.deepEqual(parseCopilotSession(JSON.stringify({threadId:'selected',lastActivityAt:now})),{threadId:'selected',lastActivityAt:now});
 for(const raw of ['broken','{}','{"threadId":123,"lastActivityAt":5}','{"threadId":null,"lastActivityAt":-1}'])assert.equal(parseCopilotSession(raw),null);
});
test('automatic idle reset preserves stored history, protected drafts and approval paths',()=>{
 const ui=readFileSync(new URL('../components/admin-copilot.tsx',import.meta.url),'utf8');
 assert.match(ui,/initialCopilotThread\(data\.threads,/);
 assert.match(ui,/shouldStartNewCopilotChat\(/);
 assert.match(ui,/onPointerDownCapture=\{markActivity\}/);
 assert.match(ui,/onInputCapture=\{markActivity\}/);
 assert.match(ui,/document\.addEventListener\('visibilitychange',checkIdle\)/);
 assert.match(ui,/protectedWork[\s\S]*?command\.trim\(\)[\s\S]*?approvalUncertain/);
 assert.match(ui,/clearConversation\(false\);setThreadId\(null\)/);
 assert.doesNotMatch(ui,/action:'history-delete'/);
});

test('long AI answers open at the latest question instead of jumping past it',()=>{
 const {latestExchangeScrollTop}=m.exports;
 assert.equal(latestExchangeScrollTop({scrollHeight:1800,clientHeight:500,questionTop:900,preferQuestion:true}),900);
 assert.equal(latestExchangeScrollTop({scrollHeight:1200,clientHeight:500,questionTop:850,preferQuestion:true}),700);
 assert.equal(latestExchangeScrollTop({scrollHeight:300,clientHeight:500,questionTop:0,preferQuestion:true}),0);
 assert.equal(latestExchangeScrollTop({scrollHeight:1800,clientHeight:500,questionTop:900,preferQuestion:false}),1300);
 assert.equal(latestExchangeScrollTop({scrollHeight:1800,clientHeight:500,questionTop:null,preferQuestion:true}),1300);
});
test('chat turns use distinct left and right lanes, and answer data uses a compact responsive layout',()=>{
 const ui=readFileSync(new URL('../components/admin-copilot.tsx',import.meta.url),'utf8');
 const css=readFileSync(new URL('../app/globals.css',import.meta.url),'utf8');
 const data=readFileSync(new URL('../components/copilot-business-tools.tsx',import.meta.url),'utf8');
 assert.match(ui,/latestExchangeScrollTop\(/);
 assert.match(ui,/data-chat-role=\{t.role\}/);
 assert.match(css,/\.copilot-message-row\.is-user\s*\{[^}]*justify-content:flex-end/);
 assert.match(css,/\.copilot-message-row\.is-assistant\s*\{[^}]*justify-content:flex-start/);
 assert.match(ui,/<BusinessItems items=\{t.preview.items!\} compact\/>/);
 assert.match(data,/copilot-answer-grid/);
 assert.match(css,/\.copilot-answer-grid\s*\{[^}]*display:grid/);
});
test('tools menu is beside the composer, not prepended to conversation history',()=>{
 const ui=readFileSync(new URL('../components/admin-copilot.tsx',import.meta.url),'utf8');
 const css=readFileSync(new URL('../app/globals.css',import.meta.url),'utf8');
 assert.ok(ui.indexOf('id="copilot-tools-panel"')>ui.indexOf('className="copilot-composer"'));
 assert.doesNotMatch(ui,/toolsOpen&&!guided\)scrollArea\.current\?\.scrollTo/);
 assert.match(ui,/className="copilot-tool-description"\>\{detail\}/);
 assert.match(css,/\.copilot-tools-panel\s*\{[^}]*position:absolute/);
});
test('compact composer grows from one row and uses a centered reading column',()=>{
 const ui=readFileSync(new URL('../components/admin-copilot.tsx',import.meta.url),'utf8');
 const css=readFileSync(new URL('../app/globals.css',import.meta.url),'utf8');
 assert.match(ui,/id="copilot-command"[^>]*rows=\{1\}/);
 assert.match(ui,/Math\.max\(44,el\.scrollHeight\)/);
 assert.match(css,/\.copilot-thread-content\s*\{[^}]*max-width:48rem/);
 assert.match(css,/@container copilot-compose \(min-width: 560px\)/);
 assert.match(css,/\.copilot-composer-inner\s*\{[^}]*display:grid/);
});

test('composer keeps Plus and Model together on the left, with the microphone adjacent to Send on the right',()=>{
 const ui=readFileSync(new URL('../components/admin-copilot.tsx',import.meta.url),'utf8');
 const css=readFileSync(new URL('../app/globals.css',import.meta.url),'utf8');
 const toolbar=ui.slice(ui.indexOf('className="copilot-composer-toolbar"'),ui.indexOf('className="copilot-send-button"'));
 assert.match(toolbar,/<CopilotModelPicker[\s\S]*?\/>[\s\S]*?<\/div>\s*<VoiceTypingControl/);
 assert.match(css,/\.copilot-composer-inner \.copilot-attachment-trigger\{grid-row:2;grid-column:1/);
 assert.match(css,/\.copilot-composer-inner \.copilot-model-anchor\{grid-row:2;grid-column:2/);
 assert.match(css,/\.copilot-composer-input\{grid-row:2;grid-column:3/);
 assert.match(css,/\.copilot-composer-inner \.voice-typing-control\{grid-row:2;grid-column:4/);
 assert.match(css,/\.copilot-composer-inner \.copilot-send-button\{grid-row:2;grid-column:5/);
 assert.match(css,/\.copilot-model-anchor\{[^}]*margin-left:0/);
 assert.match(css,/\.copilot-model-menu\{[^}]*left:0;right:auto/);
});

test('single plus menu exposes camera, photos, files and tools without a separate Tools trigger',()=>{
 const ui=readFileSync(new URL('../components/admin-copilot.tsx',import.meta.url),'utf8');
 const toolbar=ui.slice(ui.indexOf('className="copilot-composer-toolbar"'),ui.indexOf('className="copilot-send-button"'));
 assert.doesNotMatch(toolbar,/className="copilot-tools-button"/);
 assert.match(ui,/id="copilot-attachment-menu"[^>]*role="menu"/);
 for(const label of ['Camera','Photos','Files','Tools'])assert.ok(ui.includes("tr('"+label+"',"));
 assert.match(ui,/ref=\{cameraInput\}[^>]*capture="environment"/);
 assert.match(ui,/ref=\{photoInput\}[^>]*accept=\{INBOX_MEDIA_ACCEPT\}[^>]*className="hidden"/);
 assert.doesNotMatch(ui,/ref=\{photoInput\}[^>]*multiple/);
 assert.match(ui,/ref=\{fileInput\}[^>]*multiple/);
 assert.match(ui,/setAttachmentMenuOpen\(false\);setToolsOpen\(true\)/);
 assert.match(ui,/aria-haspopup="menu"/);
});
