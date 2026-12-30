# Catalogue duplicate prevention and automatic website sync

## What changes

- One-time imports persist a normalized public HTTPS source URL and an atomic
  variant-aware identity. Repeated source imports and retrying the same request
  do not create a duplicate or download another photo.
- The identity retains the case-sensitive path, meaningful query parameters
  (including variant IDs), fragment, currency, and SKU (or normalized product
  name when there is no SKU). Only well-known tracking parameters and redundant
  trailing slashes are removed. Existing business-wide SKU uniqueness remains.
- A matching manual product or prior one-time import is retained unchanged.
  A missing-SKU name match with a different price, currency/SKU conflict, or
  ambiguous source is reported for review rather than silently merged or
  copied. Distinct explicit SKU/URL variants are kept distinct.
- Sync updates **only products created by that website connection**, never
  adopts manual or one-time imported records. Verified fields can be updated
  when the existing value still equals the prior website value. Manual changes
  (including local order/stock changes, cleared values, and previously unknown
  fields supplied by staff) stay protected. Missing site fields never clear
  existing values or invent a currency/stock value. No products are deleted
  because a page is unavailable or absent from discovery.
- Contradictory facts for the same source within one page are skipped for
  review. Across pages/batches in a cycle, another listing cannot overwrite an
  already observed conflicting value; direct product detail can supersede a
  listing and a previously verified detail cannot be overwritten by a list.
- A database guard serializes identity-changing manual writes, one-time imports,
  and auto-sync writes by workspace. Stock/order decrement, price-only, photo
  and nonidentity updates do not require the duplicate guard, so historical
  rows remain usable. The new source-identity unique index and existing SKU
  index also enforce strong constraints. Existing catalogue data is not
  rewritten, deduplicated, deleted, or merged by the migration.

## Automatic worker

One due connection is leased per invocation for two minutes. A manual Sync now
uses the same service-only claim. It may run a paused connection once without
resuming it; pause/disconnect invalidates the active run so stale batches can't
write products or finish over a newer run. Timed-out claims are safely marked
failed and continued after lease expiration. Discovery is deadline-bounded,
same public HTTPS origin only, with DNS-pinned/rechecked public-IP fetching and
no authentication/challenge bypass.

The worker processes up to six queued pages within a 42-second deadline.
Up to 100 verified product candidates on a page are saved atomically through
one bounded array RPC. Incomplete queues continue automatically, with failed
pages retried at most three times in a cycle. The scheduler only invokes the
worker if an active connection is due and has no unexpired lease.

## Release checklist

1. Review and verify `supabase/migrations/202612300004_product_sync_identity.sql`
   on a disposable PostgreSQL environment. `tests/product-sync-identity.sql` is
   synthetic rollback-only SQL; don't run on live catalogue data as a test.
2. Merge the verified application and migration change, then apply the migration
   with the appropriate database owner. It adds nullable source identity/
   snapshot/observation fields and lease/cycle fields. It replaces the existing
   URL-only source index with a variant-aware unique index for new source
   identities; historical rows remain in place.
3. Verify the authenticated manual/product import RPC and service-only claim/
   batch/control/finish RPC grants, and the internal worker's authorization.
4. After deployment, verify existing website connections and confirm that any
   active connections are intended to be scanned. Apply
   `database/website_product_sync_scheduler.sql` to production only, after
   verifying the existing Vault `supportflow_worker_cron_secret` matches
   Vercel's `CRON_SECRET`. For staging use its own approved URL and secret.
5. The per-minute job sends no HTTP request when no connection is due. A new
   connection made explicitly by an authorized workspace owner/admin will
   schedule an initial scan. No production website needs to be connected
   merely for testing.

If automation must stop, unschedule the website-worker cron job. Pause
individual connections in the UI; products remain. A Refresh status button
reloads the status and catalogue without initiating a website scan.
