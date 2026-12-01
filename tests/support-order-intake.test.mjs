import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const source=readFileSync(new URL('../lib/support-order-intake.ts',import.meta.url),'utf8').replace(/^import .*;\n/gm,'');
const module={exports:{}};new Function('exports','module',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(module.exports,module);
const {parseOrderAnswer,isOrderControl}=module.exports;
const product={id:'product-1'};
test('extracts only supplied contacts and a known catalog product; handles Bengali phone digits',()=>{
 const result=parseOrderAnswer(JSON.stringify({reply:'Details please',order:{product_id:'product-1',quantity:2,name:'Sabbir',address:'Road 12, Dhaka',phone:'+88'+'০১৭০০০০০০০০',variant:'42'}}),[product],['Sabbir, Road 12, Dhaka, ০১৭০০০০০০০০, size 42, 2 pairs']);
 assert.deepEqual(result.patch,{product_id:'product-1',quantity:2,name:'Sabbir',address:'Road 12, Dhaka',variant:'42',phone:'01700000000'});
});
test('rejects invented contacts, foreign product, invalid quantity and malformed output',()=>{
 const result=parseOrderAnswer(JSON.stringify({reply:'Please provide details',order:{product_id:'foreign',quantity:999,name:'Invented Person',phone:'01700000000',address:'Made up address'}}),[product],['I want shoes']);
 assert.equal(result.patch,null);assert.throws(()=>parseOrderAnswer('Order confirmed!',[],[]));
});
test('confirmation is explicit, never inferred from buying intent or negation',()=>{
 for(const s of ['CONFIRM','হ্যাঁ','অর্ডার কনফার্ম','CANCEL','নতুন অর্ডার'])assert.equal(isOrderControl(s),true);
 for(const s of ['I want to buy','আমি অর্ডার করতে চাই','do not confirm','কনফার্ম করবেন না','yes but change address'])assert.equal(isOrderControl(s),false);
});

test('email must be valid and explicitly supplied by the customer',()=>{
 assert.equal(parseOrderAnswer(JSON.stringify({reply:'OK',order:{email:'User@gmail.com'}}),[],['user@gmail.com']).patch.email,'user@gmail.com');
 for(const email of ['invented@gmail.com','not-an-email'])assert.equal(parseOrderAnswer(JSON.stringify({reply:'Email please',order:{email}}),[],['hello']).patch,null);
});

test('a provider cannot issue the reported Bengali receipt or an English equivalent',()=>{
 for(const reply of ['আপনার অর্ডারটি পর্যালোচনার জন্য জমা দেওয়া হয়েছে।','Your order has been submitted for review.']){
  const result=parseOrderAnswer(JSON.stringify({reply,order:null}),[],[]);
  assert.notEqual(result.reply,reply);assert.match(result.reply,/CONFIRM/);assert.equal(result.patch,null);
 }
});

test('extracts mixed Bengali English multiline contact block without model fields',()=>{
 const {extractOrderContacts}=module.exports;
 assert.deepEqual(extractOrderContacts('Name Rahim\nজিমেইল rahim@example.com\n০১৭১২৩৪৫৬৭৮\nচাঁদপুর বাস স্টেশন'),{name:'Rahim',email:'rahim@example.com',phone:'01712345678',address:'চাঁদপুর বাস স্টেশন'});
});
test('extracts explicit partial contacts, rejects invalid phone and does not guess address from unrelated text',()=>{
 const {extractOrderContacts}=module.exports;
 assert.deepEqual(extractOrderContacts('নাম: রহিম\nফোন: +8801712345678\nঠিকানা: ঢাকা মিরপুর ১০'),{name:'রহিম',phone:'01712345678',address:'ঢাকা মিরপুর ১০'});
 assert.deepEqual(extractOrderContacts('017123\nএই পণ্যটি নিতে চাই'),{});
 assert.deepEqual(extractOrderContacts('Name Rahim\nrahim@example.com\n01712345678\nঅর্ডার কনফার্ম'),{name:'Rahim',email:'rahim@example.com',phone:'01712345678'});
});

test('AI can extract arbitrary Bengali labels and multiline address with grounded evidence',()=>{
 const result=parseOrderAnswer(JSON.stringify({reply:'ধন্যবাদ',order:{name:'Rahim',phone:'01712345678',email:'rahim@example.com',address:'চাঁদপুর বাস স্টেশন'}}),[],['Name: Rahim\nজিমেইল: rahim@example.com\nনাম্বার: 01712345678\nএড্রেস: চাঁদপুর\nবাস স্টেশন']);
 assert.deepEqual(result.patch,{name:'Rahim',address:'চাঁদপুর বাস স্টেশন',email:'rahim@example.com',phone:'01712345678'});
});

test('recovers exact reported Bengali label spelling when AI omits contact fields',()=>{
 const {extractOrderContacts}=module.exports;
 const message='Name : Rahim\nজিমেইল :\nrahim@example.com\nনাম্বার : 01712345678\nএড্ড্রেস : চাঁদপুর বাস স্টেশন';
 assert.deepEqual(extractOrderContacts(message),{name:'Rahim',email:'rahim@example.com',phone:'01712345678',address:'চাঁদপুর বাস স্টেশন'});
 assert.deepEqual(extractOrderContacts('নাম্বার : 123\nএড্ড্রেস : ঢাকা'),{});
});
