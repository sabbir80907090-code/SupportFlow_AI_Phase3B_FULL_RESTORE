# AI Copilot — read-only order counts

Base: production main `375a64b6aebc49c1d1a507add140f9934088b1ee`.
User observed that "কয় টা order আছে" returned a clarification rather than the actual count.
The prior Copilot only allowed message drafting and stock-out workflows.

## Supported
- Natural English, Bangla, mixed/Banglish order-count questions: total, pending,
  confirmed, cancelled, rejected. Examples: "কয় টা order আছে", "How many confirmed orders?"
- New **Order count** quick task and **View Orders** navigation.
- UI stays English by default; question language determines the response.
- Explicit workspace filter; existing owner/admin API gate; authenticated Supabase
  RLS client with exact HEAD count. No 200-row dashboard limitation.
- No customer data sent to the model for recognized counts, no AI key needed.
- Unknown qualifiers (dates, product/customer-specific or delivery queries) are
  not silently converted into totals. They require clarification or future tools.
  Confirmed is not necessarily delivered.

Production schema inspected read-only: orders has non-null business_id/status/id
and created_at; status CHECK limits to pending/confirmed/cancelled/rejected;
orders_member_read authenticated membership RLS and SELECT privilege verified.
Existing business_id/created_at index supports scoped counts. No new dependencies,
database migration, order write, change to existing permissions or deployment
configuration. Exact counts may be slower for very large workspaces.

Tests: local unit/TypeScript, build and isolated mock API/browser regression.
Real production authenticated queries remain unverified until separately deployed/tested.

## Local verification
- 128/128 repository tests, TypeScript and Next.js production build PASS.
- 7 new isolated mock API checks PASS: exact screenshot command, each supported
  status, cross-workspace/role denial, no provider use, counts over 200, database
  failure handled without fabricating zero, unsupported filters clarify.
- 2 new Chromium end-to-end viewport checks PASS (390 dark, 1440 light).
- Previous 26 mock API/UX security/delivery checks and six-viewport Chromium
  UX suite PASS. No real provider messages or production order queries performed.
