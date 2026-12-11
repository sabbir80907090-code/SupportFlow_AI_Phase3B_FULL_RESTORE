import {isOrderConfirmation,normalizeOrderText} from '@/lib/support-order-intake';

const approval = /অনুমোদন|কনফার্ম|নিশ্চিত|\b(?:approv\w*|confirm\w*|accept\w*)\b/iu;
const payment = /পেমেন্ট|টাকা|পরিশোধ|\b(?:payment|paid)\b/iu;
const delivery = /ডেলিভারি|পাঠানো|পাঠিয়েছে|পাঠিয়েছে|\b(?:delivery|shipp\w*|dispatch\w*|tracking)\b/iu;
const order = /অর্ডার|\border\b/iu;
const submitted = /জমা|তৈরি|\b(?:submitted|placed|created)\b/iu;
const status = /স্ট্যাটাস|অবস্থা|\bstatus\b/iu;
const shop = /দোকান|\b(?:shop|seller|merchant)\b/iu;
const followUp = /^(?:করেছে|হয়েছে|হয়েছে|জি|জ্বি|না|yes|no|it did|they did|done)[.!?।\s]*$/iu;
const orderNumber = /#\s*(\d{1,30})(?!\d)|(?:অর্ডার|\border\b)\s*(?:(?:নম্বর|নাম্বার|number|no\.?)\s*)?(\d{1,30})(?!\d)/iu;

function reference(text:string) {
 const match = normalizeOrderText(text).match(orderNumber);
 return match?.[1] ?? match?.[2];
}

function topics(text:string) {
 const refersToOrder = order.test(text) || Boolean(reference(text));
 return {
  approval: (refersToOrder || shop.test(text)) && approval.test(text),
  payment: payment.test(text),
  delivery: delivery.test(text),
  status: (refersToOrder || /^(?:স্ট্যাটাস|অবস্থা|status)[?!.।\s]*$/iu.test(text)) && (status.test(text) || submitted.test(text)),
 };
}

export function orderStatusIntent(
 messages: {direction:string;text:string;event_id?:string}[],
 draft: {order_id?:string|null;summary_outbox_id?:string|null}|null,
) {
 const latest = messages[0]?.text.trim() ?? '';
 const previous = messages.slice(1).find(message => {
  const text = message.text.trim();
  return text && !followUp.test(text) && !isOrderConfirmation(text);
 });
 const prior = previous?.text ?? '';
 const confirming = isOrderConfirmation(latest);
 if (confirming && draft && !draft.order_id && draft.summary_outbox_id &&
     previous?.direction === 'outbound' && previous.event_id === 'outbox:'+draft.summary_outbox_id) return null;

 const short = confirming || followUp.test(latest);
 const current = short ? topics(prior) : topics(latest);
 const explicitNumber = reference(latest);
 const priorNumber = short ? reference(prior) : undefined;
 const paymentOrDelivery = current.payment || current.delivery;
 const statusQuestion = /[?]|কি|কবে|কোথায়|কোথায়|কখন|হয়েছে|হয়েছে|করেছে|\b(?:is|has|where|when|was)\b/iu;
 const explicitOrder = Boolean(explicitNumber && (order.test(latest) || /^#\s*\d+[.!?\s]*$/u.test(normalizeOrderText(latest))));
 const isStatus = current.approval || current.status || explicitOrder ||
   (paymentOrDelivery && (short ? Boolean(draft?.order_id || priorNumber || order.test(prior)) : statusQuestion.test(latest)));
 if (!isStatus && !(confirming && (draft?.order_id || draft?.summary_outbox_id)) &&
     !(short && !previous && !draft)) return null;
 // Acknowledgements after an unrelated turn should not revive an old order topic.
 const unclear = !isStatus && !(confirming && draft?.order_id && (!previous || order.test(prior)));
 const reportedApproval = current.approval && (followUp.test(latest) && /করেছে|হয়েছে|হয়েছে|it did|they did/iu.test(latest) ||
   !short && /করেছে|হয়েছে|হয়েছে|\b(?:approved|confirmed|accepted)\b/iu.test(latest) &&
   !/[?]|\b(?:has|was|did|is)\b.*\?/iu.test(latest) && !/কি\s/u.test(latest));
 return {
  number: explicitNumber ?? priorNumber,
  payment: current.payment,
  delivery: current.delivery,
  reportedApproval,
  unclear,
  bengali: /[ঀ-৿]/u.test(latest) || (!/[a-z]/iu.test(latest) || short) &&
    messages.slice(1).some(message => message.direction === 'inbound' && /[ঀ-৿]/u.test(message.text)),
 };
}

export function orderStatusReply(
 intent: NonNullable<ReturnType<typeof orderStatusIntent>>,
 result: {order_number:string;status:string}|'ambiguous'|null,
) {
 const bn = intent.bengali;
 if (intent.unclear) return bn ? 'আপনি কি অর্ডারের স্ট্যাটাস জানতে চাচ্ছেন? হলে অর্ডার নম্বরটি বলবেন?' : 'Are you asking about an order? If so, what is the order number?';
 const help = bn ? 'চাইলে দোকানের কর্মীর সাহায্য নিতে পারেন।' : 'You can ask shop staff to check.';
 if (result === 'ambiguous') return bn ? 'কোন অর্ডারটির কথা বলছেন? অর্ডার নম্বরটি বলবেন?' : 'Which order do you mean? Please share its order number.';
 if (!result) return bn ? 'অর্ডারের বর্তমান স্ট্যাটাস যাচাই করতে পারছি না। '+help : 'I couldn’t verify the current order status. '+help;
 const states: Record<string,[string,string]> = {
  pending: ['দোকানের অনুমোদন এখনো বাকি।','Shop approval is still pending.'],
  confirmed: ['দোকান অর্ডারটি অনুমোদন করেছে।','The shop has approved the order.'],
  rejected: ['দোকান অর্ডারটি প্রত্যাখ্যান করেছে।','The shop declined the order.'],
  cancelled: ['অর্ডারটি বাতিল হয়েছে।','The order was cancelled.'],
 };
 const reply = [bn ? `আপনার অর্ডার #${result.order_number} জমা হয়েছে।` : `Order #${result.order_number} was placed.`];
 if (intent.reportedApproval && result.status !== 'confirmed') reply.push(bn ? 'আপনি দোকানের অনুমোদনের কথা জানিয়েছেন।' : 'You mentioned that the shop approved it.');
 reply.push(states[result.status]?.[bn ? 0 : 1] ?? (bn ? 'দোকানের অনুমোদনের অবস্থা যাচাই করতে পারছি না।' : 'I couldn’t verify shop approval.'));
 if (intent.payment) reply.push(bn ? 'পেমেন্ট নিশ্চিত হয়েছে কি না যাচাই করতে পারছি না।' : 'I couldn’t verify whether payment was confirmed.');
 if (intent.delivery) reply.push(bn ? 'ডেলিভারির বর্তমান অবস্থা যাচাই করতে পারছি না।' : 'I couldn’t verify the current delivery status.');
 if (!['confirmed','rejected','cancelled'].includes(result.status) || intent.payment || intent.delivery) reply.push(help);
 return reply.join(' ');
}
