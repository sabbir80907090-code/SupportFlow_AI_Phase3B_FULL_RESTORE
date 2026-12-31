import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=path=>readFileSync(new URL(path,import.meta.url),'utf8');
test('settings uses a single focused workspace view, with direct device notification controls',()=>{
 const page=source('../app/page.tsx');
 assert.match(page,/<WorkspaceSettings key=\{businessId\+user.id\}/);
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
