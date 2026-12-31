import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const read=(path)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const m={exports:{}};
new Function('exports','module',ts.transpileModule(read('lib/copilot-chat-ui.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m.exports,m);

test('Copilot name uses saved business name, then workspace name, never another workspace',()=>{
 const {copilotDisplayName}=m.exports;
 assert.equal(copilotDisplayName('Maxan','Maxan Store'),'Maxan Store AI');
 assert.equal(copilotDisplayName('Maxan','  '),'Maxan AI');
 assert.equal(copilotDisplayName('অন্য দোকান',null),'অন্য দোকান AI');
 assert.equal(copilotDisplayName('',null),'Business AI');
 const page=read('app/page.tsx'),ui=read('components/admin-copilot.tsx');
 assert.match(page,/<AdminCopilot key=\{businessId\+user.id\} businessId=\{businessId\} businessName=\{activeBusiness\?\.name/);
 assert.match(ui,/from\('business_profiles'\)\.select\('display_name'\)\.eq\('business_id',businessId\)\.maybeSingle\(\)/);
 assert.doesNotMatch(ui,/BartaCare Copilot|BartaCare AI/);
 assert.match(ui,/copilotDisplayName\(businessName,profileName\)/);
});
test('compact typography is scoped to the workspace content, keeping navigation and print unaffected',()=>{
 const page=read('app/page.tsx'),css=read('app/globals.css');
 assert.match(page,/<main className=\{[^>]*'workspace-main inbox-workspace-main[^>]*'workspace-main copilot-main[^>]*'workspace-main min-w-0/);
 assert.match(css,/@media screen\s*\{\s*\.workspace-main/);
 assert.match(css,/\.workspace-main\s+:where\(\.text-3xl\)\s*\{font-size:1\.5rem/);
 assert.match(css,/\.workspace-main \.copilot-message-body\s*\{font-size:\.9375rem/);
 assert.match(css,/\.workspace-main \.copilot-empty-state h4\s*\{font-size:clamp\(1\.25rem,2\.5vw,1\.5rem\)/);
 assert.match(css,/@media screen and \(max-width:767px\)[\s\S]*?\.workspace-main :where\(input,textarea,select\)\s*\{font-size:1rem/);
});
