# Website order platform integration

## Owner setup

1. Open **Website Integration** and connect the public storefront URL. Public product and knowledge scanning remains independent of order intake.
2. Open **Order webhook setup**, select the connected website and its platform.
3. Follow the platform-specific steps and save credentials. Enabled means credentials are saved, not that the shop has delivered a verified order.
4. Configure a staging storefront and test checkout there first; check the Pending order in the normal Orders page. No real merchant accounts were used in development.

| Platform | Order connection |
| --- | --- |
| WooCommerce | REST API v3 Order created webhook, native JSON + HMAC-SHA256 signature. Copy BartaCare's generated signing secret to the WooCommerce webhook. |
| Shopify | Classic JSON Order creation webhook + HMAC-SHA256. Enter the store's signing key from Settings → Notifications → Webhooks. Other Shopify signature or event formats need an adapter. |
| Magento / Adobe Commerce | Downloadable Node 22+ scheduled connector for Magento Open Source / Adobe Commerce 2.4.x REST Orders. Requires a read-only integration and cron; not SaaS/IMS. |
| OpenCart | Downloadable Node 22+ scheduled connector for standard OpenCart 3.0.3.8 and 4.0.2.3. Requires a host-side MySQL CLI and limited SELECT permission, plus cron. |
| Other / Custom | Existing normalized bearer JSON contract; integrate your own checkout server, plugin or automation. |

Bridge and setup guides are available inside Website Integration and in `public/integrations/`. A public URL alone cannot convey private checkout orders: a store administrator must configure delivery or a read-only connector. The bridge guides include staging and dry-run instructions. Customizations and new platform versions require compatibility testing.

## Behavior and security

- Website → BartaCare only. The store keeps its own checkout, payment and inventory. BartaCare creates a **Pending** order even if reported paid; Confirm/Reject is local. No checkout change, fulfillment, refund, or customer message is performed on the source website.
- Native deliveries use `POST /api/website/orders/webhook/{connectionId}/native`. Only WooCommerce `order.created` and Shopify `orders/create` are supported. The raw JSON body is bounded at 256 KiB and verified against the corresponding HMAC header before decoding. WooCommerce's unsigned form activation ping is an empty connectivity acknowledgment, never order intake.
- The normalized contract remains `POST /api/website/orders/webhook/{connectionId}`, with the existing `Authorization: Bearer bcwo_…`. Native signing keys are separately encrypted per workspace, connection and platform; a distinct random internal hash is never returned and is rechecked by the intake transaction. Switching/rotation/disable/revoke invalidates old credentials and does not change existing orders.
- Only owners/admins can configure. The caller cannot assert the receiving workspace or approval state. Credentials are service-only; GET metadata excludes hashes and ciphertext. The signing key is shown once for WooCommerce and never echoed for Shopify.
- Current order schema supports 1–20 line items, integer quantities, 2-decimal money, ISO-style 3-letter currency and a real customer name. Optional absent phone/email/address remain null; payment may remain unknown. Invalid/unsupported payloads are rejected without fabricated records. Native success is HTTP 200, normalized success is HTTP 201/new or 200/duplicate. Changed retries return 409, not overwrite.
- Native platforms may retry errors or disable webhook delivery after repeated failures. Review store delivery logs and use staging tests. A connectivity ping does not prove authentication or checkout delivery. Bridge polling is scheduled, not instantaneous; each bridge has private durable retry state.

Official references:
- https://developer.woocommerce.com/docs/apis/rest-api/v3/webhooks/
- https://woocommerce.com/document/webhooks/
- https://help.shopify.com/en/manual/fulfillment/setup/notifications/webhooks
- https://shopify.dev/docs/apps/build/webhooks/verify-deliveries
