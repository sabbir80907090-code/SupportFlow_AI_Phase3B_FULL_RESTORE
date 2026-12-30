# BartaCare AI Copilot — smart reads and follow-ups

This branch upgrades the Dashboard Copilot without changing the customer-facing
AI worker, any database schema, credentials, member roles, or write approvals.

## Examples

- আজকের কনফার্ম অর্ডার কয়টা? / How many confirmed orders today?
- গত ৭ দিনের সেলস রিপোর্ট / Last 7 days sales report
- ব্যবসার অবস্থা কেমন? / Business overview
- কয়টা প্রোডাক্ট স্টকে আছে? / How many products are in stock?
- After a verified order question: “গতকাল?”, “এর মধ্যে পেন্ডিং কয়টা?”,
  or “আর সেলস রিপোর্ট?”.
- After a verified product count: “স্টক শেষ কয়টা?” or “active?”.

Relative order dates use Asia/Dhaka civil days, with a start-inclusive and
end-exclusive timestamp range. Last 7/30 days include today; this week starts
Monday. The date label is displayed. Existing explicit YYYY-MM-DD date range
tools retain UTC behavior. Unsupported or ambiguous qualifiers are not dropped.
The business overview gives verified workspace counts, zero-stock active
products and a confirmation share; neither confirmed order value nor status
shares are proof of payment, revenue or delivery.

## Security and limits

The UI only receives a 20-minute, HMAC-signed read continuation bound to the
current authenticated actor and workspace; it contains no previous result text,
customer identifiers or credentials. Only order-count, report and product-count
parameters can be continued, and every follow-up re-queries the authenticated
RLS-scoped client. No continuation can approve a write or message. The UI clears
it on reset, new non-read activity or error; workspace/user key changes remount
the panel. Other questions still use the configured guarded provider selection.

This is bounded conversational read context, not unrestricted retained chat
memory, arbitrary SQL, an automatic business agent, or unrestricted natural
language mutation. Existing signed previews and approval RPCs remain untouched.

## Release

No migration required. Run npm ci, npm run typecheck,
node --test tests/*.test.mjs, and npm run build. Deploy only after review,
confirmed staging/production release approval and actual authenticated UI QA.
