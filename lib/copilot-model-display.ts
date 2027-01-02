type Provider='openai'|'anthropic'|'gemini'|'custom';
type Lang='en'|'bn';
const cap=(part:string)=>/^(gpt|ai|api)$/i.test(part)?part.toUpperCase():part.charAt(0).toUpperCase()+part.slice(1);
export function modelDisplay(provider:Provider,model:string,language:Lang){
 const tr=(en:string,bn:string)=>language==='bn'?bn:en;
 if(provider==='custom')return {name:model,hint:tr('Listed by your custom API provider','কাস্টম API প্রদানকারীর তালিকা থেকে')};
 const id=model.toLowerCase();
 let name=model.split('-').map(cap).join(' ');
 if(provider==='anthropic'){
  const newer=model.match(/^claude-(opus|sonnet|haiku|fable)-(\d+)(?:[-.](\d{1,2}))?(.*)$/i);
  const older=model.match(/^claude-(\d+)(?:[-.](\d{1,2}))?-(opus|sonnet|haiku|fable)(.*)$/i);
  if(newer||older){
   const family=newer?newer[1]:older![3],major=newer?newer[2]:older![1],minor=newer?newer[3]:older![2],suffix=(newer?newer[4]:older![4]).replace(/^-/,'');
   name=cap(family)+' '+major+(minor?'.'+minor:'')+(suffix?' · '+suffix:'');
  }
 }else if(provider==='openai'&&/^gpt-/i.test(model)){
  const m=model.match(/^gpt-(\d+(?:\.\d+)?)(.*)$/i);
  if(m)name='GPT-'+m[1]+(m[2]?' '+m[2].replace(/^-/,'').split('-').map(cap).join(' '):'');
 }else if(provider==='gemini'){
  name=model.split('-').map(cap).join(' ');
 }
 // These are family-based use-case hints, never claims about subscription
 // entitlements, exact latency, pricing or measured benchmark performance.
 let hint=tr('Available through this API key','এই API key-তে পাওয়া যাচ্ছে');
 if(/(?:haiku|nano|flash[-.]?lite)/i.test(id))hint=tr('For quick, lightweight requests','দ্রুত, হালকা কাজের জন্য');
 else if(/(?:opus|(?:^|-)pro(?:-|$))/.test(id))hint=tr('For complex, demanding work','জটিল ও গভীর কাজের জন্য');
 else if(/(?:thinking|reasoning|^o[134](?:-|$))/.test(id))hint=tr('For reasoning-intensive questions','যুক্তি ও বিশ্লেষণনির্ভর প্রশ্নের জন্য');
 else if(/(?:mini|flash|sonnet|^gpt-)/.test(id))hint=tr('For balanced, everyday work','দৈনন্দিন কাজের ভারসাম্যপূর্ণ বিকল্প');
 return {name,hint};
}
