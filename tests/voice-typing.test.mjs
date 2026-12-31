import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const m={exports:{}};
const source=readFileSync(new URL('../lib/voice-typing.ts',import.meta.url),'utf8');
new Function('exports','module',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m.exports,m);
const {appendVoiceText,createVoiceSession,recognitionConstructor}=m.exports;
class MockRecognition{
 static last;
 constructor(){MockRecognition.last=this}
 start(){this.started=true;this.onstart?.()}
 stop(){this.stopped=true}
 abort(){this.aborted=true}
 emit(resultIndex,results){this.onresult?.({resultIndex,results:results.map(([text,isFinal])=>Object.assign([{transcript:text}],{isFinal}))})}
}
test('supports standard and prefixed browser recognition, not an AI API',()=>{
 assert.equal(recognitionConstructor({SpeechRecognition:MockRecognition}),MockRecognition);
 assert.equal(recognitionConstructor({webkitSpeechRecognition:MockRecognition}),MockRecognition);
 assert.equal(recognitionConstructor({}),undefined);
});
test('append preserves manual draft, enforces textarea limit, and never splits surrogate pairs',()=>{
 assert.deepEqual(appendVoiceText('Hello',' world ',20),{value:'Hello world',truncated:false});
 assert.deepEqual(appendVoiceText('অর্ডার','কনফার্ম হয়েছে',100),{value:'অর্ডার কনফার্ম হয়েছে',truncated:false});
 assert.deepEqual(appendVoiceText('Hello\n','world',20),{value:'Hello\nworld',truncated:false});
 assert.deepEqual(appendVoiceText('abcdef','hi',6),{value:'abcdef',truncated:true});
 assert.deepEqual(appendVoiceText('a','🙂',3),{value:'a',truncated:true});
});
test('final recognition chunks are appended once, interim and late results ignored',()=>{
 const accepted=[],events=[];
 const s=createVoiceSession(MockRecognition,'bn-BD',{onStart:()=>events.push('start'),onText:v=>accepted.push(v),onEnd:()=>events.push('end'),onError:e=>events.push(e)});
 const r=MockRecognition.last;assert.equal(r.lang,'bn-BD');assert.equal(r.continuous,true);s.start();
 r.emit(0,[['নমস্কার',false]]);r.emit(0,[['নমস্কার',true]]);r.emit(0,[['নমস্কার',true],['ধন্যবাদ',true]]);
 assert.deepEqual(accepted,['নমস্কার','ধন্যবাদ']);s.stop();assert.ok(r.stopped);
 const late=r.onresult;r.onend();late({resultIndex:2,results:[Object.assign([{transcript:'late'}],{isFinal:true})]});
 assert.deepEqual(accepted,['নমস্কার','ধন্যবাদ']);assert.deepEqual(events,['start','end']);
});
test('cancel aborts capture and rejects buffered callbacks; browser error is reported once',()=>{
 const accepted=[],errors=[];
 const handler={onStart:()=>{},onText:v=>accepted.push(v),onEnd:()=>errors.push('end'),onError:e=>errors.push(e)};
 const s=createVoiceSession(MockRecognition,'en-US',handler);const r=MockRecognition.last;s.start();const late=r.onresult;s.cancel();assert.ok(r.aborted);
 late({resultIndex:0,results:[Object.assign([{transcript:'wrong chat'}],{isFinal:true})]});assert.deepEqual(accepted,[]);
 const next=createVoiceSession(MockRecognition,'en-US',handler),r2=MockRecognition.last;next.start();const end=r2.onend;r2.onerror({error:'not-allowed'});end();assert.deepEqual(errors,['not-allowed']);
});
test('both composers use the browser dictation hook; sending is separately guarded',()=>{
 const inbox=readFileSync(new URL('../components/unified-inbox.tsx',import.meta.url),'utf8');
 const copilot=readFileSync(new URL('../components/admin-copilot.tsx',import.meta.url),'utf8');
 const control=readFileSync(new URL('../components/voice-typing.tsx',import.meta.url),'utf8');
 assert.match(inbox,/useVoiceTyping\(/);assert.match(inbox,/voice\.isActive\(\)/);assert.match(inbox,/VoiceTypingControl/);
 assert.match(copilot,/useVoiceTyping\(/);assert.match(copilot,/voice\.isActive\(\)/);assert.match(copilot,/voice\.cancel\(\)/);assert.match(copilot,/VoiceTypingControl/);
 assert.doesNotMatch(control,/fetch\(|requestSubmit\(|getUserMedia\(/);
});
