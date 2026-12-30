# Copilot intelligence upgrade (approved scope)

The existing Copilot safely selects fixed read capabilities and requires signed
previews and explicit approval for writes. Keep all those boundaries. Build in
feature/copilot-smart-context-20261230 off main 46e7652, no production deploy,
no database or provider-credential changes.

## Implementation
1. New bounded Bangla/English/mixed-language read parser for "today", "yesterday",
   last 7/30 days, this/last month/week and exact order count/report requests.
   Bangladesh local midnight boundaries (explicit original date-range UI stays
   UTC). Reject unsupported qualifiers; no model is needed for these reads.
2. Introduce a server-signed, short-lived read-only context token containing only
   the last verified order report/count or product count parameters. Bind token to
   authenticated user and business, not browser text or raw query results.
   Recognize bounded follow-ups (e.g. "গতকাল?", "এর মধ্যে confirmed?", "স্টক শেষ কয়টা?")
   and requery actual workspace data. Never use context for writes or recipients.
3. Add grounded workspace overview, status percentages and more useful bilingual
   greetings/help. Never infer paid revenue from confirmed orders.
4. Return context only after successful verified read; clear on other results,
   workspace change, reset and errors. The UI shows sample suggested commands.
5. Test date edges, read scope, token tampering/expiry/tenant isolation, unsupported
   filters, actual mocked authenticated POST route, no provider calls for local
   reads and unchanged signed approval. Run existing tests, typecheck and build
   if dependencies install. Record limitations; ship a reviewable patch/branch,
   not a main merge.
