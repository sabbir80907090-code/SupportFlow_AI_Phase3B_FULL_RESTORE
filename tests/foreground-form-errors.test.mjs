import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url);
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
function load(path){
 const code=ts.transpileModule(read(path),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 const mod={exports:{}};new Function('exports','module','require',code)(mod.exports,mod,require);return mod.exports;
}
test('foreground alert has accessible role, wraps errors, and renders messages as escaped text',()=>{
 const {ForegroundFormError}=load('../components/foreground-form-error.tsx');
 const message='Could not save <unsafe> — check credits';
 const html=renderToStaticMarkup(createElement(ForegroundFormError,{error:message}));
 assert.match(html,/role="alert"/);assert.match(html,/Could not save &lt;unsafe&gt;/);assert.match(html,/break-words/);assert.doesNotMatch(html,/<unsafe>/);
 assert.equal(renderToStaticMarkup(createElement(ForegroundFormError,{error:''})),'');
});
test('shared dialog renders its error outside the scrolling content and all active callers use it',()=>{
 const modal=read('../components/form-dialog.tsx');
 assert.match(modal,/overflow-y-auto[^>]*>\{children\}<\/div>\s*<ForegroundFormError\s+error=\{error\}/);
 const ai=read('../components/gemini-key-manager.tsx');
 assert.match(ai,/<FormDialog[^>]*error=\{error\|\|suggestError\}/);
 assert.match(ai,/\{!adding&&error&&/);
 assert.match(read('../components/courier-connections.tsx'),/<FormDialog[^>]*error=\{error\}/);
 assert.match(read('../components/team-invitations.tsx'),/<FormDialog[^>]*error=\{error\}/);
});
test('channel disconnect errors appear inside their existing confirmation dialog, not behind it',()=>{
 const telegram=read('../components/channels.tsx'),messenger=read('../components/messenger-channel.tsx');
 assert.match(telegram,/role="alertdialog"[\s\S]*?<ForegroundFormError error=\{error\}/);
 assert.match(messenger,/role="alertdialog"[\s\S]*?<ForegroundFormError error=\{error\}/);
 assert.match(telegram,/!showDeleteDialog&&error/);assert.match(messenger,/!confirm&&error/);
});
