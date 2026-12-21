# Admin Copilot — business tools expansion

## Status
Local feature branch `feature/admin-copilot-business-tools`. Based on verified production main tree `30ba55ed4a8c55117b7eb88a3d81e9e60a9291d5` (main commit `e840736b17abb29a66789efd8f3ee028ce03b384`). No GitHub push, merge, Supabase migration application, or production deployment authorized/performed for this expansion.

## Capabilities
- Exact workspace Customer/Product totals (all products, including inactive).
- Order totals by status and creation date (inclusive calendar dates, UTC); confirmed order value per currency, **not collected revenue**. Up to 5,000 confirmed orders; narrow dates if over limit. Missing amounts are counted rather than treated as zero.
- Chat history by exact conversation ID, sender/phone, or #order number. Verified single linked conversation; all visible, non-deleted messages up to 5,000, paginated, topic mention counts and direction/date range. No transcript leaves the workspace for analysis. This is keyword-based, not semantic AI summarization.
- Manual pending order creation, confirm pending orders, cancel pending/confirmed orders; no stock reservation, refund, delivery changes, or automatic message.
- Existing product price/stock update (non-negative validated values), preserving prior order totals.
- Knowledge list, create, edit, delete with exact article preview (list first 100).
- AI Auto Reply preference and business system instructions. No provider key, billing, channel credential, member-role or unrelated settings changes.

Business Tools provides guided forms and conservative Bangla/English command grammar. Unsupported/unrecognized instructions go to clarification; external models do not generate business-write arguments. Chained instructions and bulk mutation are not supported.

## Security
New actions reuse Owner/Admin authorization and authenticated Supabase client, explicitly filtered to selected workspace, with existing RLS. Signed 10-minute approval tickets bind exact target, before/after values, user, and workspace. Rechecks membership and stored values; optimistic version checks for mutable records and idempotent order creation. No new service-role writes. UI must explicitly approve each write. No real customer/provider interaction during QA.

## Database prerequisite (NOT APPLIED)
`supabase/migrations/202612210001_admin_copilot_business_writes.sql`:
- Private security-definer functions / public security-invoker wrappers for admin cancellation and idempotent manual pending order creation.
- Cancellation validates expected pending/confirmed status and workspace. Order insertion checks role, same-workspace customer, parameters, stable UUID and conflict.
- Narrow `UPDATE(category)` grant for `knowledge_articles`; existing RLS already limits update to owner/admin. Existing direct order INSERT grants remain unchanged.
- Live read-only metadata review confirmed orders permit cancelled status but existing decide_order only confirms/rejects pending orders; authenticated direct INSERT cannot supply order ID; knowledge category update grant missing. No payment ledger table identified.
- Migration was prepared manually because local Supabase CLI/PostgreSQL server were unavailable. SQL definition is code-reviewed and statically tested, **not executed against a live PostgreSQL database**. Requires separate database approval and verification before deployment. No staging activation.

## Verification
- Typecheck and repository regression suite.
- Isolated mock API QA: exact counts, reports, chat analysis, role/tenant isolation, preview-only behavior, tamper/cross-user rejection, idempotency, all supported write paths, no customer delivery.
- Chromium 390 × 844 and 1440 × 900: guided business tasks, read, stock preview/approval and viewport.
- Existing Copilot order-count, guided message, stock-out, and mocked delivery regression scenarios passed.
- Production/database migration, provider delivery, actual customer data write tests remain unverified and must not be claimed.

## Release gate
1. Separate approval to push feature branch and open PR.
2. CI review, inspect migration; obtain separate Supabase migration approval (no staging activation).
3. Separate GitHub merge approval, then separate production deployment approval and verify.
