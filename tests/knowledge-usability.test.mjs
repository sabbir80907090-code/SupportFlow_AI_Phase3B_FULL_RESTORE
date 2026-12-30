import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('../components/knowledge-base.tsx',import.meta.url),'utf8');
test('new knowledge is an always-visible page form, never a pop-up',()=>{
 assert.doesNotMatch(code,/ResponsiveFormDialog|editorOpen|role="dialog"|createPortal/);
 assert.match(code,/{canEdit&&<form id="knowledge-article-form"/);
 assert.ok(code.indexOf('<form id="knowledge-article-form"')<code.indexOf('aria-label="Articles"'));
 assert.match(code,/Add new knowledge/);
 assert.match(code,/Search articles/);
 assert.match(code,/<button type="submit"/);
});
test('edit uses the same inline form and restores create mode after saving or cancelling',()=>{
 assert.match(code,/editArticle\(a\)/);
 assert.match(code,/scrollIntoView/);
 assert.match(code,/Cancel edit/);
 assert.match(code,/edit\?'Save changes':'Add article'/);
 assert.match(code,/setSearch\(''\);setFilter\('All'\);resetForm\(\)/);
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

test('owner receives the inline form in initial render and agent remains read-only',async()=>{
 const [{default:ts},{createRequire},{createElement},{renderToStaticMarkup}]=await Promise.all([
  import('typescript'),import('node:module'),import('react'),import('react-dom/server')
 ]);
 const require=createRequire(import.meta.url);
 const compiled=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2020}}).outputText;
 const module={exports:{}};
 new Function('require','module','exports',compiled)(specifier=>specifier==='@/lib/supabase'?{getSupabase:()=>null}:require(specifier),module,module.exports);
 const {KnowledgeBase}=module.exports;
 const owner=renderToStaticMarkup(createElement(KnowledgeBase,{businessId:'fixture',role:'owner'}));
 assert.match(owner,/<form id="knowledge-article-form"/);
 assert.match(owner,/Add new knowledge/);
 assert.match(owner,/What should AI know/);
 assert.doesNotMatch(owner,/role="dialog"|aria-modal=/);
 const agent=renderToStaticMarkup(createElement(KnowledgeBase,{businessId:'fixture',role:'agent'}));
 assert.doesNotMatch(agent,/<form id="knowledge-article-form"/);
 assert.match(agent,/Owners and admins can add or edit/);
});
