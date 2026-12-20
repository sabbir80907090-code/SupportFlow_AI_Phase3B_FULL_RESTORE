# BartaCare AI Copilot — Phase 1 local implementation

Base: main commit 15706c19eb3d6e799fa8b0bd62aea7ab14fd6a0f (verified 2026-12-20).
Production Vercel deployment was READY on the same commit. Supabase production table
structure, relevant RLS policies and current queue_support_reply definition were
inspected read-only. No remote Git changes, database migrations, real provider
messages or deployments were performed.

## Scope
- Owner/admin only sidebar and authenticated server endpoint; agents cannot open it.
- Bangla/English command interpretation through existing enabled workspace AI keys.
- Exact explicit order number (#...), phone, numeric sender ID, or conversation UUID;
  tenant-scoped lookup through existing orders, customers and conversations.
- Find currently zero-stock products for confirmed orders with retained verified
  support_order_drafts product ID and matching sender/channel. A new scan is required
  before previewing notices; maximum latest 200 confirmed orders and 20 recipients.
  Historical orders with missing draft links, unknown stock, ambiguous links or
  manual orders without a linked conversation are excluded. Confirmed is not proof
  of undelivered fulfillment. Review before sending.
- Explicit recipient selection, preview of exact text, final confirmation, 10-minute
  HMAC-signed approval bound to workspace, user, conversation, text and request ID.
- Existing authenticated queue_support_reply RPC respects assigned teammate ownership,
  pauses AI/assigns unclaimed chat as normal manual reply, and deduplicates the same
  approval request ID. Copilot never directly calls a channel provider.
- Queue acceptance is not proof of delivery. Check Inbox/outbox. Never automatically
  retry a new instruction after uncertain delivery.

## Environment and limitations
No new env variable or database migration required for Phase 1. Existing app
Supabase service key stays server-side; approval signature is domain-separated.
Admin command text is sent to configured AI provider; no customer database rows
are sent. Copilot usage is not yet added to support_ai_usage because this schema
requires an existing AI job ID. Rate limiting, durable Copilot conversation/action
history, complete historical order-product identity, full bulk paging, and
read-only order/report skills are future work. Existing Inbox/outbox preserves
queued messages. Existing customer chat remains separate.
Stock is rechecked before calling the queue RPC; it is not an atomic stock lock.
For stricter guarantees, a separately approved transactional migration is needed.
Role is checked on the API and again before mutation; existing RPC enforces
membership and claim ownership (not Copilot-specific atomic owner/admin role).
No automatic stock/customer/order mutations.

## Validation
Node v24: node --experimental-strip-types --test tests/admin-copilot.test.mjs
10/10 local unit/static tests passed. Source baseline fetched from GitHub; no
full checkout/dependencies available, npm ci --offline returned ENOTCACHED.
Therefore full TypeScript/build, end-to-end provider delivery, and mobile
browser QA are NOT verified. No real customer should be contacted in tests.

## Safe application (PowerShell)
From a clean local repository at the exact base above:
    git status --short
    git switch main
    git pull --ff-only
    git rev-parse HEAD
    git switch -c feature/admin-ai-copilot
    git apply --check BartaCare_AI_Copilot_Phase1.patch
    git apply BartaCare_AI_Copilot_Phase1.patch
    npm ci
    node --experimental-strip-types --test tests/admin-copilot.test.mjs
    npm run typecheck
    npm run build

If the base differs, review/rebase the patch rather than force applying. Before
push/merge/deploy obtain separate permission. Do not enable automatic Vercel
previews or change production configuration. Validate with a controlled test
workspace and your own test Telegram/Messenger/website account, including agent
403, other workspace isolation, ambiguous recipient, stock change after preview,
teammate-assigned conversation, discarded preview, 10-minute expiry, replay,
uncertain delivery, RTL/Bangla text, narrow mobile and dark/light themes.
