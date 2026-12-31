import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const m={exports:{}};
new Function('exports','module',ts.transpileModule(readFileSync(new URL('../lib/business-profile.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m.exports,m);
const {normalizeProfileLink,profileReference,profileLinkReply,emptyBusinessProfile,validateBusinessProfile}=m.exports;
test('only customer-facing HTTPS profile URLs are stored or returned',()=>{
 assert.equal(normalizeProfileLink('facebook','facebook.com/my-store'),'https://facebook.com/my-store');
 assert.equal(normalizeProfileLink('website','https://example.com/shop'),'https://example.com/shop');
 for(const unsafe of ['javascript:alert(1)','http://facebook.com/shop','https://facebook.com.evil.test','https://evil.test@facebook.com','https://facebook.com\\evil.test','https://example.com','https://facebook.com/a b'])assert.throws(()=>normalizeProfileLink('facebook',unsafe));
 assert.equal(normalizeProfileLink('instagram',''), '');
});
test('verified exact social link questions use saved URL without other personal data',()=>{
 const p={...emptyBusinessProfile('Shop'),facebook:'https://facebook.com/shop',instagram:'https://instagram.com/shop',email:'public@example.test'};
 assert.match(profileLinkReply('আপনাদের ফেসবুক পেজের লিংক দেন',p),/https:\/\/facebook\.com\/shop$/);
 assert.match(profileLinkReply('instagram link please',p),/https:\/\/instagram\.com\/shop$/);
 assert.equal(profileLinkReply('facebook link and order status',p),null);
 assert.equal(profileLinkReply('facebook link', {...p,facebook:'https://evil.test'}),null);
 assert.equal(profileLinkReply('LinkedIn link',p),null);
 assert.equal(profileLinkReply('facebook link instagram link',p),null);
 const facts=profileReference({...p,facebook:'https://evil.test',id:'internal',logo_path:'private/path',user_email:'private@example.test'});
 assert.match(facts,/instagram\.com\/shop/);assert.doesNotMatch(facts,/evil\.test|internal|private\/path|private@example/);
});
test('profile validation limits lengths and never includes workspace credentials',()=>{
 const p=validateBusinessProfile({...emptyBusinessProfile(' Shop '),website:'example.com',email:'contact@example.test',api_key:'secret'});
 assert.equal(p.display_name,'Shop');assert.equal(p.website,'https://example.com/');
 assert.ok(!('api_key' in p));
 assert.throws(()=>validateBusinessProfile({...p,bio:'x'.repeat(1001)}));
 assert.throws(()=>validateBusinessProfile({...p,email:'bad'}));
});
test('Business Profile is a Settings subpage, never a standalone dashboard navigation item',()=>{
 const page=readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
 const settings=readFileSync(new URL('../components/workspace-settings.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(page,/\['Business Profile',/);
 assert.doesNotMatch(page,/tab==='Business Profile'/);
 assert.doesNotMatch(page,/<BusinessProfile\b/);
 assert.match(settings,/Business Profile/);
 assert.match(settings,/Back to Settings/);
 assert.match(settings,/<BusinessProfile[\s\S]*?businessId=\{businessId\}[\s\S]*?canEdit=\{canManage\}/);
});
