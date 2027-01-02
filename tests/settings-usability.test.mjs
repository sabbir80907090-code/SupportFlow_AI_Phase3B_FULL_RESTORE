import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=path=>readFileSync(new URL(path,import.meta.url),'utf8');
test('settings uses a single focused workspace view, with direct device notification controls',()=>{
 const page=source('../app/page.tsx');
 assert.match(page,/<WorkspaceSettings key=\{businessId\+user.id\+\x27:\x27\+settingsEntry.version\}/);
 assert.doesNotMatch(page,/Workspace settings<\/h4><p/);
 const settings=source('../components/workspace-settings.tsx');
 assert.match(settings,/<InboxPhoneAlerts /);
 assert.match(settings,/<TeamInvitations /);
 assert.match(settings,/<CourierConnections /);
 assert.match(settings,/Workspace access/);
});
test('management sections navigate to dedicated Settings pages and retain role restrictions',()=>{
 const team=source('../components/team-invitations.tsx'),couriers=source('../components/courier-connections.tsx');
 const settings=source('../components/workspace-settings.tsx');
 for(const code of [team,couriers]){
  assert.match(code,/if\(onOpen\)return <button/);
  assert.match(code,/onClick=\{onOpen\}/);
  assert.match(code,/<section className="settings-detail-panel"/);
  assert.doesNotMatch(code,/<details className="settings-disclosure/);
 }
 assert.match(settings,/section==='team'&&<TeamInvitations /);
 assert.match(settings,/section==='courier'&&<CourierConnections /);
 assert.match(settings,/onOpen=\{\(\)=>openSection\('team'\)\}/);
 assert.match(settings,/onOpen=\{\(\)=>openSection\('courier'\)\}/);
 assert.match(settings,/Back to Settings/);
 assert.match(team,/role==='owner'&&<form onSubmit=\{invite\}/);
 assert.match(team,/role!=='owner'&&role!=='admin'/);
 assert.match(couriers,/!canManage/);
 assert.match(couriers,/Saved · not verified/);
});
test('courier setup uses accessible focused modal with save error and busy protection',()=>{
 const code=source('../components/courier-connections.tsx');
 assert.match(code,/<FormDialog open=\{!!editing\}/);
 assert.match(code,/busy=\{busy\}/);
 assert.match(code,/if\(!busy\)close\(\)/);
 assert.match(code,/type="password"/);
 assert.match(code,/role="alert"/);
 assert.match(code,/confirm\(`Remove the saved/);
});
test('failed team and courier reads are visible and do not masquerade as empty setup',()=>{
 const team=source('../components/team-invitations.tsx'),couriers=source('../components/courier-connections.tsx');
 assert.match(team,/!loading&&!loadError&&<div role="status"/);
 assert.match(team,/disabled=\{busy\|\|loading\|\|!!loadError\|\|seatsUsed>=5/);
 assert.match(team,/loadError&&<div role="alert"/);
 assert.match(couriers,/!loadError&&<div/);
});

test('header Profile opens Business Profile and Account opens personal Account without signing out',()=>{
 const page=source('../app/page.tsx'),settings=source('../components/workspace-settings.tsx');
 const header=page.slice(page.indexOf('<header className="workspace-header'),page.indexOf('</header>',page.indexOf('<header className="workspace-header')));
 assert.match(header,/<AccountMenu /);
 assert.match(header,/onOpenProfile=\{\(\)=>navigate\('Settings','profile'\)\}/);
 assert.match(header,/onOpenAccount=\{\(\)=>navigate\('Settings','account'\)\}/);
 assert.match(header,/onLogout=\{\(\)=>\{if\(confirmLeave\(\)\)void sb.auth.signOut\(\);\}\}/);
 assert.doesNotMatch(header,/aria-label="Sign out"/);
 assert.match(page,/initialSection=\{settingsEntry.section\}/);
 assert.match(settings,/useState<SettingsSection\|null>\(initialSection\)/);
});
test('account menu is initially closed, shows the selected business and current login, keeps Logout separate',()=>{
 const menu=source('../components/account-menu.tsx');
 assert.match(menu,/useState<[^>]+>\(null\)/);
 assert.match(menu,/aria-label="Profile menu"/);
 assert.match(menu,/aria-expanded=\{!!position\}/);
 assert.match(menu,/position&&createPortal/);
 assert.match(menu,/Signed in as/);
 assert.match(menu,/\{email\|\|'Email unavailable'\}/);
 assert.match(menu,/onClick=\{\(\)=>\{close\(true\);onOpenProfile\(\);\}\}/);
 assert.match(menu,/onClick=\{\(\)=>\{close\(true\);onLogout\(\);\}\}/);
 assert.ok(menu.indexOf('>Profile</')<menu.indexOf('>Logout</'));
 assert.match(menu,/e.key==='Escape'/);
 assert.match(menu,/pointerdown/);
});
test('corner Profile uses the selected business name and private logo, with separate Account and Logout navigation',()=>{
 const page=source('../app/page.tsx'),menu=source('../components/account-menu.tsx'),settings=source('../components/workspace-settings.tsx'),profile=source('../components/business-profile.tsx');
 assert.match(page,/onOpenProfile=\{\(\)=>navigate\('Settings','profile'\)\}/);
 assert.match(page,/onOpenAccount=\{\(\)=>navigate\('Settings','account'\)\}/);
 assert.match(page,/businessName=\{activeBusiness\?\.name/);
 assert.match(menu,/\{businessName\|\|'Business'\}/);
 assert.match(menu,/onClick=\{\(\)=>\{close\(true\);onOpenAccount\(\);\}\}/);
 assert.ok(menu.indexOf('>Profile</')<menu.indexOf('>Account</')&&menu.indexOf('>Account</')<menu.indexOf('>Logout</'));
 assert.match(menu,/readWorkspaceLogo\(sb,businessId\)/);
 assert.match(menu,/URL\.revokeObjectURL/);
 assert.match(profile,/if\(kind==='logo'\)onLogoChanged\(\)/);
 assert.match(settings,/onLogoChanged=\{onBusinessLogoChanged\}/);
});
