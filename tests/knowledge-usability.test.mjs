import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('../components/knowledge-base.tsx',import.meta.url),'utf8');
test('knowledge library is the default view with focused create and edit dialog',()=>{
 assert.match(code,/<ResponsiveFormDialog open=\{editorOpen\}/);
 assert.match(code,/openEditor\(\)/);
 assert.match(code,/openEditor\(a\)/);
 assert.match(code,/New article/);
 assert.match(code,/Search articles/);
 assert.match(code,/form="knowledge-article-form"/);
});
test('loading failure is distinct from an empty or filtered library',()=>{
 assert.match(code,/loadError&&/);
 assert.match(code,/!loading&&!loadError&&/);
 assert.match(code,/No matching articles/);
 assert.match(code,/Clear filters/);
});
test('editing and removal remain restricted and business scoped',()=>{
 assert.match(code,/role==='owner'\|\|role==='admin'/);
 assert.match(code,/!canEdit\|\|busy/);
 assert.match(code,/\.eq\('business_id',businessId\)\.eq\('id',/);
 assert.match(code,/business_id:businessId/);
});
test('text import has explicit limits, source metadata and review before save',()=>{
 assert.match(code,/1048576/);
 assert.match(code,/12000/);
 assert.match(code,/setSourceFile\(file\.name\)/);
 assert.match(code,/Review imported text/);
 assert.match(code,/source_filename:sourceFile/);
});
