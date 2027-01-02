import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('../components/product-management.tsx',import.meta.url),'utf8');
test('catalogue is the default view with three distinct inline tools',()=>{
 assert.match(code,/aria-label="Product actions"/);
 assert.match(code,/Add product/);
 assert.match(code,/Import products/);
 assert.match(code,/Auto sync/);
 assert.match(code,/hidden=\{activeTool!==\x27import\x27\}/);
 assert.match(code,/hidden=\{activeTool!==\x27sync\x27\}/);
 assert.match(code,/showForm&&canEdit&&<form/);
 assert.doesNotMatch(code,/ResponsiveFormDialog/);
});
test('selection starts behind the catalogue overflow control and confirmed delete remains guarded',()=>{
 assert.match(code,/aria-label="More product list actions"/);
 assert.match(code,/listMenuOpen&&<div/);
 assert.match(code,/aria-expanded=\{listMenuOpen\}/);
 assert.match(code,/Select all shown/);
 assert.match(code,/Select manually/);
 assert.match(code,/selectionMode&&<div aria-label="Product selection"/);
 assert.match(code,/selectionMode&&<label[^>]*>\s*<input type="checkbox"[^>]*aria-label=\{`Select \${p.name}`\}/);
 assert.match(code,/deleteDialogOpen=canEdit&&deletePending!==null/);
 assert.match(code,/selected.length>0&&<button[^>]*[\s\S]*?Delete selected/);
 assert.match(code,/Cancel selection/);
});
test('stock filters distinguish unknown stock from zero and AI availability',()=>{
 assert.match(code,/status===\x27unknown\x27&&p.stock_quantity===null/);
 assert.match(code,/status===\x27out\x27&&p.stock_quantity===0/);
 assert.match(code,/Stock unknown/);
 assert.match(code,/AI active/);
});
test('product create/edit keep business scope, photo validation and role restrictions',()=>{
 assert.match(code,/role===\x27owner\x27\|\|role===\x27admin\x27/);
 assert.match(code,/\.eq\(\x27business_id\x27,businessId\)/);
 assert.match(code,/business_id:businessId/);
 assert.match(code,/5242880/);
 assert.match(code,/form.stock_quantity.trim\(\)===\x27\x27\?null/);
});
test('initial rendered catalogue shows owner tools, no add form, and read-only agent mode',async()=>{
 const [{default:ts},{createRequire},{createElement},{renderToStaticMarkup}]=await Promise.all([
  import('typescript'),import('node:module'),import('react'),import('react-dom/server')
 ]);
 const require=createRequire(import.meta.url),module={exports:{}};
 const compiled=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2020}}).outputText;
 const adapters={'@/lib/supabase':{getSupabase:()=>null},'@/components/product-url-import':{ProductUrlImport:()=>null},'@/components/website-auto-sync':{WebsiteAutoSync:()=>null}};
 new Function('require','module','exports',compiled)(s=>adapters[s]??require(s),module,module.exports);
 const {ProductManagement}=module.exports;
 const owner=renderToStaticMarkup(createElement(ProductManagement,{businessId:'fixture',role:'owner'}));
 assert.match(owner,/aria-label="Product actions"/);
 assert.match(owner,/Import products/);
 assert.match(owner,/Auto sync/);
 assert.doesNotMatch(owner,/<form aria-label="Add product"/);
 assert.match(owner,/aria-label="More product list actions"/);
 assert.doesNotMatch(owner,/Select all shown|Select manually|Delete selected|aria-label="Product selection"/);
 const admin=renderToStaticMarkup(createElement(ProductManagement,{businessId:'fixture',role:'admin'}));
 assert.match(admin,/Add product/);assert.match(admin,/Auto sync/);assert.doesNotMatch(admin,/Import products/);
 const agent=renderToStaticMarkup(createElement(ProductManagement,{businessId:'fixture',role:'agent'}));
 assert.doesNotMatch(agent,/aria-label="Product actions"/);
 assert.doesNotMatch(agent,/More product list actions|aria-label="Product selection"/);
 assert.match(agent,/Only owners and admins can edit products/);
});
test('search stays visible while advanced filters start collapsed, mobile has compact rows',()=>{
 assert.match(code,/\[filtersOpen,setFiltersOpen\]=useState\(false\)/);
 assert.match(code,/aria-controls="product-advanced-filters"/);
 assert.match(code,/hidden=\{!filtersOpen\}/);
 const page=readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
 assert.match(page,/tab!==\x27Settings\x27&&tab!==\x27Products\x27/);
 const css=readFileSync(new URL('../app/globals.css',import.meta.url),'utf8');
 assert.match(css,/\.responsive-products td\[data-label="Actions"\]\s*\{[^}]*justify-self:end/);
});

test('each editable product exposes an overflow delete action without changing the confirmed, workspace-scoped mutation',()=>{
 assert.match(code,/aria-label=\{`More actions for \${p.name}\x60\}/);
 assert.match(code,/<MoreHorizontal/);
 assert.match(code,/aria-expanded=\{rowMenu\?\.id===p.id\}/);
 assert.match(code,/setDeletePending\(\[menuProduct\]\)/);
 assert.match(code,/onClick=\{\(\)=>void removeProducts\(deletePending\)\}/);
 assert.match(code,/\.delete\(\)\.eq\('business_id',businessId\)\.in\('id',ids\)/);
 assert.match(code,/This action cannot be undone/);
 assert.match(code,/Website-synced products may reappear/);
});
test('select-all only selects the displayed rows, and bulk confirmation snapshots the selected visible products',()=>{
 assert.match(code,/new Set\(visible.map\(p=>p.id\)\)/);
 assert.match(code,/const selected=visible.filter\(p=>selectedIds.has\(p.id\)\)/);
 assert.match(code,/setDeletePending\(\[...selected\]\)/);
 assert.match(code,/latest 500 loaded/);
});

test('the Products workspace keeps catalogue controls outside the vertically scrollable list',()=>{
 const page=readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
 const css=readFileSync(new URL('../app/globals.css',import.meta.url),'utf8');
 assert.match(page,/tab==='Products'\?'products-shell flex h-dvh/);
 assert.match(page,/tab==='Products'\?'workspace-main products-main flex min-h-0/);
 assert.match(page,/tab==='Products'\?'products-content mx-auto flex/);
 assert.match(code,/className="product-catalogue flex/);
 assert.match(code,/className="product-catalogue-controls shrink-0/);
 assert.match(code,/aria-label="Scrollable product list"/);
 assert.match(css,/\.product-catalogue \.product-list\s*\{[^}]*overflow:auto/);
 assert.match(css,/\.product-catalogue \.responsive-products thead th\s*\{[^}]*position:sticky/);
});

test('website import can discard an unsaved preview and return to the catalogue',()=>{
 const importer=readFileSync(new URL('../components/product-url-import.tsx',import.meta.url),'utf8');
 assert.match(importer,/function cancelImport\(\)\{if\(!locked.current\)onCancel\(\);\}/);
 assert.equal((importer.match(/onClick=\{cancelImport\}/g)??[]).length,2);
 assert.match(importer,/disabled=\{busy\}[^>]*onClick=\{cancelImport\}/);
 assert.match(code,/function cancelImport\(\)/);
 assert.match(code,/setActiveTool\(null\);setImportVersion\(version=>version\+1\)/);
 assert.match(code,/<ProductUrlImport key=\{businessId\+':'\+importVersion\} businessId=\{businessId\} onSaved=\{refresh\} onCancel=\{cancelImport\} onFinished=\{finishImport\}/);
 assert.match(importer,/Stop after current product/);
});

test('completed import rows leave the preview, and a catalogue-level status survives closing',()=>{
 const importer=readFileSync(new URL('../components/product-url-import.tsx',import.meta.url),'utf8');
 assert.match(importer,/\{pending.map\(row=>/);
 assert.match(importer,/summarizeImportBatch\(pending.length,results,stop.current\)/);
 assert.match(importer,/onFinished\(summary\)/);
 assert.match(code,/function finishImport\(summary:ImportSummary\)/);
 assert.match(code,/if\(summary.complete\)/);
 assert.match(code,/aria-label="Dismiss import notification"/);
 assert.match(code,/role="status"[^>]*aria-live="polite"/);
});
