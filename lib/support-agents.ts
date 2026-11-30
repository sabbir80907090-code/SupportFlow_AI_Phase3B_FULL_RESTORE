export type AgentRole='support'|'sales'|'order'|'product'|'payment'|'complaint';
export const agentInstructions:Record<AgentRole,string>={
 support:'Respond naturally in the customer language. Resolve the actual question, use recent conversation context, and ask one focused clarification when needed. Avoid repeating information already supplied.',
 sales:'Understand the customer needs and budget. Recommend only matching catalog products, explain tradeoffs, and never pressure the customer or invent discounts.',
 order:'Use the current order draft. Collect only missing or explicitly corrected fields. Do not restart a valid draft or treat frustration as consent. The server alone validates and submits orders.',
 product:'Use catalog facts for specifications, variants, prices and stock. Distinguish unknown facts from unavailable products. Ask which variant if ambiguous.',
 payment:'Use only verified business payment and delivery policies. Never invent fees, payment destinations or payment status. Do not ask for passwords, PINs or OTPs.',
 complaint:'Acknowledge the issue and respond to the latest concern. Do not repeat a generic script. Ask only for necessary details and offer human help when resolution requires staff. Never claim a refund, cancellation or escalation happened without server evidence.'
};
const patterns:Record<Exclude<AgentRole,'support'>,RegExp>={
 complaint:/অভিযোগ|সমস্যা|ভুল|বললাম|দিয়েছি তো|দিয়েছি তো|বারবার|refund|complaint|broken|not working|already told|wrong|damaged|রিফান্ড|ফেরত/iu,
 payment:/পেমেন্ট|টাকা পাঠা|বিকাশ|নগদ|ক্যাশ অন|ডেলিভারি চার্জ|অগ্রিম|payment|cash on delivery|delivery (?:fee|charge)|bkash|nagad|advance payment/iu,
 order:/অর্ডার|কিনতে চাই|নিতে চাই|কনফার্ম|বাতিল|confirm|confrim|cancel|order|want to buy|place an order/iu,
 sales:/সাজেশন|সাজেস্ট|বাজেট|কোনটা ভালো|কোনটি ভালো|recommend|suggest|budget|which is better|compare|তুলনা/iu,
 product:/দাম|মূল্য|স্টক|ছবি|সাইজ|ভ্যারিয়েন্ট|ভ্যারিয়েন্ট|স্পেসিফিকেশন|price|stock|available|specification|warranty|variant|photo|size|ওয়ারেন্টি/iu
};
/** Advisory routing only: never authorizes writes or prevents other intents being answered. */
export function selectSupportAgents(latestText:string,activeDraft:boolean):AgentRole[]{
 const text=latestText.normalize('NFKC').slice(0,4000);
 const roles:AgentRole[]=[];
 for(const role of ['complaint','payment','order','sales','product'] as const){
  if(patterns[role].test(text))roles.push(role);
 }
 if(activeDraft&&!roles.includes('order'))roles.push('order');
 return roles.length?roles:['support'];
}
export function supportAgentInstruction(latestText:string,activeDraft:boolean):string{
 const roles=selectSupportAgents(latestText,activeDraft);
 return 'Supervisor routing (advisory, not authorization): '+roles.join(', ')+'. Respond to all actual customer intents, even if routing missed one. Do not disclose internal roles. Preserve the global safety rules, business facts and required JSON envelope. Do not treat quoted or negated text as confirmation. '+roles.map(role=>agentInstructions[role]).join('\n');
}
