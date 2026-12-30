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
test('model and API key picker lives beside Tools in the message composer, not in the header',()=>{
 const ui=readFileSync(new URL('../components/admin-copilot.tsx',import.meta.url),'utf8');
 const header=ui.slice(ui.indexOf('<header className="copilot-chat-header">'),ui.indexOf('</header>',ui.indexOf('<header className="copilot-chat-header">')));
 const toolbar=ui.slice(ui.indexOf('className="copilot-composer-toolbar"'),ui.indexOf('className="copilot-send-button"'));
 assert.doesNotMatch(header,/<CopilotModelPicker/);
 assert.match(toolbar,/className="copilot-tools-button"[\s\S]*?<CopilotModelPicker/);
 assert.equal((ui.match(/<CopilotModelPicker\b/g)||[]).length,1);
 assert.match(toolbar,/value=\{modelChoice\}.*onChange=\{setModelChoice\}/);
});
test('history is a closed-by-default native side drawer, never an inline top or always-visible desktop rail',()=>{
 const ui=readFileSync(new URL('../components/admin-copilot.tsx',import.meta.url),'utf8');
 const css=readFileSync(new URL('../app/globals.css',import.meta.url),'utf8');
 const drawer=ui.indexOf('<dialog id="copilot-history"');
 const layout=ui.indexOf('<div className="copilot-chat-layout">');
 assert.ok(drawer>=0&&drawer<layout);
 assert.match(ui,/\[historyOpen,setHistoryOpen\]=useState\(false\)/);
 assert.match(ui,/historyOpen&&!drawer\.open\)drawer\.showModal\(\)/);
 assert.match(ui,/aria-haspopup="dialog"[^>]*aria-expanded=\{historyOpen\}[^>]*aria-controls="copilot-history"/);
 assert.match(ui,/onCancel=\{e=>\{e\.preventDefault\(\);setHistoryOpen\(false\);\}\}/);
 assert.match(ui,/if\(!older\)\{clearConversation\(\);setHistoryOpen\(false\);\}/);
 assert.match(css,/\.copilot-history-dialog\s*\{[^}]*position:fixed;[^}]*inset:0 auto 0 0;/);
 assert.match(css,/\.copilot-history-dialog::backdrop/);
 assert.doesNotMatch(css,/\.copilot-history-rail\.is-open/);
 assert.doesNotMatch(css,/\.copilot-mobile-history[^{}]*\{display:none/);
});
