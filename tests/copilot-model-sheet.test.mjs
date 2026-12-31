import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const module={exports:{}};
new Function('exports','module',ts.transpileModule(readFileSync(new URL('../lib/copilot-model-display.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(module.exports,module);
const {modelDisplay}=module.exports;
test('friendly names and short purpose hints derive from actual IDs, preserving version and snapshot distinctions',()=>{
 assert.deepEqual(modelDisplay('anthropic','claude-sonnet-5-6','en'),{name:'Sonnet 5.6',hint:'For balanced, everyday work'});
 assert.deepEqual(modelDisplay('anthropic','claude-3-5-haiku-20241022','en'),{name:'Haiku 3.5 · 20241022',hint:'For quick, lightweight requests'});
 assert.equal(modelDisplay('openai','gpt-5.2-pro','en').name,'GPT-5.2 Pro');
 assert.equal(modelDisplay('gemini','gemini-2.5-flash-lite','en').name,'Gemini 2.5 Flash Lite');
 assert.equal(modelDisplay('gemini','gemini-2.5-flash-lite','bn').hint,'দ্রুত, হালকা কাজের জন্য');
 assert.deepEqual(modelDisplay('anthropic','claude-new-family','en'),{name:'Claude New Family',hint:'Available through this API key'});
});
test('reference-inspired sheet keeps API-bound options, one grouped list and selected tick',()=>{
 const ui=readFileSync(new URL('../components/copilot-model-picker.tsx',import.meta.url),'utf8');
 assert.match(ui,/copilot-model-group/);
 assert.match(ui,/modelDisplay\(choice\.provider,choice\.model,language\)/);
 assert.match(ui,/choices\.slice\(0,4\)/);
 assert.match(ui,/aria-pressed=\{selected\}/);
 assert.match(ui,/onClick=\{\(\)=>choose\(choice\)\}/);
 assert.match(ui,/request\(\{action:'models-discover',keyId:id\}\)/);
 assert.doesNotMatch(ui,/Pro, Max, or Ultra|More models|Effort/);
});
test('model selection is a non-modal menu attached to the composer, with escape and selected state',()=>{
 const ui=readFileSync(new URL('../components/copilot-model-picker.tsx',import.meta.url),'utf8');
 const css=readFileSync(new URL('../app/globals.css',import.meta.url),'utf8');
 assert.doesNotMatch(ui,/showModal\(|<dialog\b/);
 assert.match(ui,/aria-expanded=\{open\}/);
 assert.match(ui,/aria-controls="copilot-model-menu"/);
 assert.match(ui,/event\.key==='Escape'/);
 assert.match(css,/\.copilot-model-menu\s*\{[^}]*position:absolute/);
});
