import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import ts from 'typescript';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const file=new URL('../lib/account-password.ts',import.meta.url);
function load(){assert.ok(existsSync(file),'account password helper exists');const m={exports:{}};new Function('exports','module',ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m.exports,m);return m.exports;}
function fixture({authenticated=true,correct=true,sameUser=true,updateError=null}={}){
 const calls=[];const user={id:'owner',email:'owner@example.invalid'};
 return {calls,auth:{
  getUser:async token=>{calls.push(['getUser',token]);return {data:{user:authenticated?user:null},error:authenticated?null:{code:'bad_jwt'}}},
  signInWithPassword:async args=>{calls.push(['verify',args]);return {data:{user:correct?{...user,id:sameUser?'owner':'different'}:null,session:correct?{}:null},error:correct?null:{code:'invalid_credentials'}}},
  updateUser:async args=>{calls.push(['update',args]);return {data:{user},error:updateError}},
  signOut:async args=>{calls.push(['signOut',args]);return {error:null}}
 }};
}
test('account is a focused settings section after Business Profile; login email not on overview',()=>{
 const ui=read('components/workspace-settings.tsx');
 assert.match(ui,/section==='account'&&<AccountSettings/);
 assert.match(ui,/id="settings-account"/);
 assert.ok(ui.indexOf('id="settings-profile"')<ui.indexOf('id="settings-account"'));
 assert.doesNotMatch(ui,/<p[^>]*>Signed in as<\/p>/);
});
test('password validation rejects empty old, matching, weak and excessive byte length',()=>{
 const {validateAccountPassword}=load();
 for(const [a,b] of [['','new-strong-password'],['same-password','same-password'],['old-password','short'],['old-password','অ'.repeat(25)]])assert.notEqual(validateAccountPassword(a,b),null);
 assert.equal(validateAccountPassword('old password',' new-password '),null);
});
test('only authenticated account is verified; wrong password and mismatched identity never update',async()=>{
 const {changeOwnPassword}=load();
 for(const config of [{authenticated:false},{correct:false},{sameUser:false}]){
  const f=fixture(config);
  const result=await changeOwnPassword(f.auth,'bearer','old-password','new-password');
  assert.notEqual(result,'ok');assert.ok(!f.calls.some(c=>c[0]==='update'));
  if(config.sameUser===false)assert.deepEqual(f.calls.at(-1),['signOut',{scope:'local'}]);
 }
});
test('correct password verifies exact signed-in email, updates own fresh session and cleans it up',async()=>{
 const {changeOwnPassword}=load();const f=fixture();
 assert.equal(await changeOwnPassword(f.auth,'bearer','old-password','new-password'),'ok');
 assert.deepEqual(f.calls,[['getUser','bearer'],['verify',{email:'owner@example.invalid',password:'old-password'}],['update',{current_password:'old-password',password:'new-password'}],['signOut',{scope:'local'}]]);
});
test('update errors are not reported as success and temporary session is still signed out',async()=>{
 const {changeOwnPassword}=load();const f=fixture({updateError:{code:'weak_password'}});
 assert.equal(await changeOwnPassword(f.auth,'bearer','old-password','new-password'),'weak_password');assert.deepEqual(f.calls.at(-1),['signOut',{scope:'local'}]);
});
