import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Account has no personal name editor but retains its password and recovery views',()=>{
 const ui=read('components/account-settings.tsx'),header=read('components/account-menu.tsx'),settings=read('components/workspace-settings.tsx');
 assert.doesNotMatch(ui,/open\('name(?:-edit)?'\)|Change name|Save name|saveOwnAccountName|Add your name/);
 assert.match(ui,/view==='password'/);assert.match(ui,/view==='recovery'/);assert.match(ui,/Back to Account/);
 assert.match(ui,/\/api\/account\/password/);
 assert.match(header,/\{email\|\|'Email unavailable'\}/);
 assert.match(settings,/id="settings-profile"/);
 assert.match(read('components/business-profile.tsx'),/Business name/);
 assert.equal(existsSync(new URL('../lib/account-profile.ts',import.meta.url)),false);
});
test('Account home shows sign-in email once in the account card, not a redundant email row',()=>{
 const ui=read('components/account-settings.tsx');
 const home=ui.slice(ui.indexOf("{view==='home'&&<>"),ui.indexOf("{view==='password'&&<section"));
 assert.doesNotMatch(home,/>Sign-in email</);
 assert.equal((home.match(/\{email\|\|'Email unavailable'\}/g)||[]).length,1);
 assert.match(home,/aria-label="Account identity"/);
});
test('Account has login identity and corner menu shows business name, never personal display name',()=>{
 const ui=read('components/account-settings.tsx'),menu=read('components/account-menu.tsx'),page=read('app/page.tsx');
 assert.doesNotMatch(ui,/\{name\|\|/);
 assert.doesNotMatch(menu,/\{name\}/);
 assert.doesNotMatch(page,/accountName\(user\.user_metadata\)/);
 assert.match(menu,/\{email\|\|'Email unavailable'\}/);
});
