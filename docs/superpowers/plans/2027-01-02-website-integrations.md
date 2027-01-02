# Universal website order integration implementation plan

> **For agentic workers:** Use superpowers:executing-plans or superpowers:subagent-driven-development.

**Goal:** Let every business select a store platform and receive checkout orders in its existing Orders page.
**Architecture:** Keep public Product/Knowledge sync unchanged. A per-connection, authenticated configuration selects either native signed JSON delivery (WooCommerce/Shopify) or the existing normalized bearer contract (Magento/OpenCart bridge and custom). All paths use the same transaction-fenced intake RPC.
**Tech Stack:** Next.js, Node crypto, Supabase PostgreSQL, existing credential encryption.

## Constraints
- Existing normalized bearer tokens, order identities, workflow and tenant isolation are preserved.
- Native HMAC keys encrypted per business/connection/platform, never retrieved by clients. WooCommerce generates a unique secret; Shopify admin supplies its store signing key. An independent random internal hash fences rotations/disconnects.
- No outbound store mutation, refunds, or customer messaging. New orders remain pending. Do not infer absent payment/customer information.
- Bounded raw body, exact HMAC before decoding, order-created topic only. WooCommerce initial connection ping never creates an order.
- Magento/OpenCart need separate store-side bridges; custom developer integration uses documented normalized JSON. No live credentials or real test orders.

## Tasks
- [x] Native normalized adapters + HMAC fixtures; run focused tests.
- [x] Configuration metadata migration, service-only RPC, setup endpoint and native receiver; test role, tenant scope, credential secrecy, rotation, failed signatures and malformed payloads.
- [x] Store-side bridge packages and documentation; test fixture mapping and reliable delivery.
- [x] Platform-aware web UI, setup steps, copy URLs/keys, downloadable bridge; preserve generic compatibility.
- [x] Full automated test suite, typecheck, production build, disposable migration/SQL validation and mobile/desktop smoke. Review sensitive data paths. Commit locally and request release approval.

## Review focus
- Signing key from one business cannot authorize another connection; rotate/disconnect invalidates in-flight credential hash.
- No activation ping or unsupported topic creates an order.
- Native signatures validate original bytes, not reconstructed JSON.
- Existing bearer keys remain valid after migration; old settings clients can rotate/disable safely.
- Missing or malformed facts rejected without creating fabricated orders; duplicate exact retries never change local approval state.
