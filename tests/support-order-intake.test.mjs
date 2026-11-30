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

const contactBundle='Name Demo Buyer\nজিমেইল buyer@example.com\n০১৭০০০০০০০০\nচাঁদপুর বাস স্টেশন';
const emptyAnswer=JSON.stringify({reply:'Please provide details',order:null});
test('mixed-language multiline contact bundle is recovered when model returns null',()=>{
 const result=parseOrderAnswer(emptyAnswer,[product],[contactBundle],{details:{product_id:product.id,quantity:1},texts:[contactBundle]});
 assert.deepEqual(result.patch,{name:'Demo Buyer',phone:'01700000000',email:'buyer@example.com',address:'চাঁদপুর বাস স্টেশন'});
});
test('missing contacts can be recovered after an explicit already-supplied message',()=>{
 const texts=['দিলাম তো',contactBundle];
 const result=parseOrderAnswer(emptyAnswer,[product],texts,{details:{product_id:product.id,name:'Current Buyer'},texts});
 assert.deepEqual(result.patch,{phone:'01700000000',email:'buyer@example.com',address:'চাঁদপুর বাস স্টেশন'});
});
test('ordinary inquiries do not recover historical contacts or override stored contact values',()=>{
 const texts=['What is the delivery fee?',contactBundle];
 const answer=JSON.stringify({reply:'Ask staff',order:{name:'Demo Buyer',email:'buyer@example.com'}});
 assert.equal(parseOrderAnswer(answer,[product],texts,{details:{name:'Current Buyer',email:'current@example.com'},texts}).patch,null);
 assert.equal(parseOrderAnswer(emptyAnswer,[product],texts,{details:{},texts}).patch,null);
 assert.equal(parseOrderAnswer(emptyAnswer,[product],[contactBundle]).patch,null);
});
test('independent contact turns and corrections use only the latest explicit value',()=>{
 const text='Phone: +880 1812-345678';
 const result=parseOrderAnswer(emptyAnswer,[product],[text,contactBundle],{details:{phone:'01700000000'},texts:[text,contactBundle]});
 assert.deepEqual(result.patch,{phone:'01812345678'});
 const email='Email: NEW@example.com';
 assert.deepEqual(parseOrderAnswer(emptyAnswer,[product],[email],{details:{},texts:[email]}).patch,{email:'new@example.com'});
 assert.equal(parseOrderAnswer(emptyAnswer,[product],['Phone: 01200000000'],{details:{},texts:['Phone: 01200000000']}).patch,null);
});
