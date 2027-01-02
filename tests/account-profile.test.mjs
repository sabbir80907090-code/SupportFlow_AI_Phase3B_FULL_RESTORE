import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import ts from 'typescript';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
function load(){const f=new URL('../lib/account-profile.ts',import.meta.url);assert.ok(existsSync(f),'account profile helper exists');const m={exports:{}};new Function('exports','module',ts.transpileModule(readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m.exports,m);return m.exports;}
test('account name accepts trimmed Bengali and English names, rejects blank, oversized or control characters',()=>{
 const {validateAccountName,accountName}=load();
 assert.equal(validateAccountName('  মোহাম্মদ হাসান  '),'মোহাম্মদ হাসান');
 for(const value of ['', '   ', 'a'.repeat(121), 'John\nDoe', null])assert.equal(validateAccountName(value),null);
 assert.equal(accountName({full_name:'লিপি'}),'লিপি');
 assert.equal(accountName({name:'Legacy name'}),'Legacy name');
 assert.equal(accountName({role:'owner'}),'');
});
test('only own authenticated account can update name, not role or business details',async()=>{
 const {saveOwnAccountName}=load();
 const calls=[];const auth={getUser:async()=>({data:{user:{id:'self'}},error:null}),updateUser:async args=>{calls.push(args);return {data:{user:{id:'self',user_metadata:args.data}},error:null}}};
 assert.equal(await saveOwnAccountName(auth,'other','New Name'),false);
 assert.equal(await saveOwnAccountName(auth,'self','   '),false);
 assert.deepEqual(calls,[]);
 assert.equal(await saveOwnAccountName(auth,'self','  New Name '),true);
 assert.deepEqual(calls,[{data:{full_name:'New Name'}}]);
 assert.equal(await saveOwnAccountName({...auth,updateUser:async()=>({data:{user:null},error:{message:'failed'}})},'self','Another Name'),false);
});
test('account exposes separate name and password views and shows name in header',()=>{
 const ui=read('components/account-settings.tsx'),header=read('components/account-menu.tsx');
 assert.match(ui,/view==='name'/);assert.match(ui,/view==='password'/);assert.match(ui,/Back to Account/);
 assert.match(ui,/saveOwnAccountName/);assert.match(ui,/\/api\/account\/password/);
 assert.match(header,/\{name\}/);
});
test('Name opens read-only current name, then Change name opens its own editor; return to name details on save or back',()=>{
 const ui=read('components/account-settings.tsx');
 assert.match(ui,/view==='name'&&<section[^>]*aria-label="Current name"/);
 assert.match(ui,/<p[^>]*>\{name\|\|'Not set'\}<\/p>/);
 assert.match(ui,/onClick=\{\(\)=>open\('name-edit'\)\}/);
 assert.match(ui,/view==='name-edit'&&<form/);
 assert.match(ui,/if\(target==='name-edit'\)setDraft\(name\)/);
 assert.match(ui,/view==='name-edit'\?'name'/);
 assert.match(ui,/setDraft\(''\);setView\('name'\);setNotice\('Your name has been updated\.'\)/);
});
test('Account home shows sign-in email once in the account card, not a redundant email row',()=>{
 const ui=read('components/account-settings.tsx');
 const home=ui.slice(ui.indexOf("{view==='home'&&<>"),ui.indexOf("{view==='name'&&<section"));
 assert.doesNotMatch(home,/>Sign-in email</);
 assert.equal((home.match(/\{email\|\|'Email unavailable'\}/g)||[]).length,1);
 assert.match(home,/aria-label="Personal account"/);
});
