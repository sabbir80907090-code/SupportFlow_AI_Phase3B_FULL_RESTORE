# Copilot: direct product and Knowledge source answers

Base: main 6e3bce90d92749d9be57f0e796bc524ce02bcccc.

Root cause: the free-text provider intentionally clarifies unsupported management
commands and cannot access business databases. The existing bounded command
router did not recognize common Bangla/mixed product-list and source-file
questions. A product-list action was also absent from the existing read tools.

This change adds two read-only tasks before any provider call:

- Product list: up to 100 stored products with real name, SKU, price/currency,
  stock (unknown is separate from zero) and active status. A truncated list is
  labeled.
- Knowledge source files: group articles by their stored source_filename,
  include a separate count of articles without source filenames, scan at most
  5,000 articles and display up to 100 distinct names. It reports saved source
  metadata, not the existence of original file objects in Storage.

Both use the authenticated user client with RLS and an explicit business_id
filter; there is no database migration or service-role read, no AI-model
call, and no change to signed write approvals, other permissions or delivery.
Unsupported filters and compound commands are not silently treated as lists.

## Validation

Exact repro prompts:

- বর্তমানে প্রোডাক্ট কি কি আছে
- তুমি knowledge base বর্তমানে কি কি file save আছে

Additional tests cover English/Bangla variations, cross-workspace isolation,
empty lists, null stock, source-name grouping, pagination, limits, and API
routing under owner/admin/agent roles. Run from the full repo:

```powershell
npm ci
npm run typecheck
node --test tests/*.test.mjs
npm run build
```

A real authenticated browser session on a disposable workspace is still needed
to verify deployed UI and actual stored results. Release only after CI passes
and separate main merge/production deployment approval.
