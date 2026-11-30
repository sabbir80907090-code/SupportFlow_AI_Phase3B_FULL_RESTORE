import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const source=readFileSync(new URL('../lib/support-agents.ts',import.meta.url),'utf8');
const module={exports:{}};
new Function('exports','module',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(module.exports,module);
const {supportAgentInstruction}=module.exports;
test('all skills are available without keyword routing or extra calls',()=>{
 const prompt=supportAgentInstruction('unusual phrasing SECRET_MARKER',false);
 for(const phrase of ['customer language','budget','order draft','catalog facts','payment','issue'])assert.ok(prompt.includes(phrase));
 assert.match(prompt,/not authorization/);assert.match(prompt,/required JSON/);assert.doesNotMatch(prompt,/SECRET_MARKER/);
});
test('active draft is context rather than keyword routing',()=>{
 assert.match(supportAgentInstruction('anything',true),/An active order draft exists/);
});
