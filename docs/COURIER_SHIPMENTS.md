# Phase 1 courier fulfillment

## Supported
- **REDX API booking and tracking** (official OpenAPI contract): create parcel, list real delivery areas and pickup stores, estimate fees, refresh parcel information, reconcile uncertain bookings using an exact merchant invoice/tracking pair.
- **Pathao and Steadfast:** merchant portal booking and manual tracking records only. Existing credentials remain encrypted, but BartaCare does not call those providers: their public official resources do not establish the complete token, base URL, request and tracking response contracts. Manual tracking is not provider-verified.
- A previously created REDX parcel may also be recorded manually without provider verification.

Official references used:
- https://redx.com.bd/developer-api/ (API access bearer header; production base and documented parcel/area/store/fee methods).
- https://help.pathao.com/integrate-pathao-panel-with-website/ (API documentation located within merchant panel).
- https://steadfast.com.bd/business (API capability announced, full public contract not found).

The REDX API adapter uses fixed official HTTPS base `https://openapi.redx.com.bd/v1.0.0-beta`, `API-ACCESS-TOKEN: Bearer …`, GET `/areas`, GET `/pickup/stores`, GET `/charge/charge_calculator`, POST `/parcel`, and GET `/parcel/info/{tracking_id}`. Redirects are refused; requests have bounded timeouts and response sizes. No unsupported webhook or provider endpoints are assumed.

## Merchant steps
1. Save your production REDX API access token in Settings > Courier connections. BartaCare stores it encrypted with the existing service-only AES-GCM credential scheme. Saved is not verified.
2. Create or confirm the order. Open the courier section in Orders. API booking is only available for confirmed BDT orders with a known total and local fulfillment not started or packing.
3. Correctly enter or review recipient name, Bangladesh mobile number and full address, actual REDX delivery area and pickup store, weight (grams), declared value and an **explicit** cash collection amount (enter 0 when none). BartaCare app enforces conservative 30,000 g / 1,000,000 BDT input caps; these are local safeguards, not claims about provider limits.
4. Select COD in local payment setup before any positive COD request. The database atomically caps the reviewed COD to the remaining unpaid balance, counting received and COD-collected funds minus refunds; courier remittance and fees do not change that cap. Positive COD is blocked for a source-reported paid order. Review partial payments against the local ledger before requesting COD.
5. Get the REDX fee estimate, review all fields, then explicitly confirm the booking. A signed five-minute quote binds exact workspace, order, actor, payment method, source payment, fulfillment, credential version, recipient/parcel details, selected area/store and estimate. A changed or expired review is rejected; actual provider fees may differ.
6. A successfully validated create-parcel response stores the tracking ID. Use **Refresh REDX tracking** to check the provider. A returned parcel is displayed as returned in courier tracking only.

## Duplicate and uncertain requests
The database locks the exact workspace's order and credential version and reserves exactly one shipment before any external booking request; the shipment's immutable generated merchant invoice is sent to REDX. The reservation persists if the response is lost. No automatic retries, no second booking and no reset to a new invoice are allowed. If the booking outcome is unclear, find the invoice in the REDX merchant portal. If it exists, use **Verify existing shipment** and enter its tracking ID; BartaCare verifies both exact tracking ID and merchant invoice. If no parcel can be found, resolve the uncertainty with REDX before any external manual replacement. The in-app lock remains deliberately until reconciliation succeeds. If the booking request is still in progress, refresh after two minutes before reconciliation. A provider error, timeout, malformed success or lost database update does not permit a second creation.

For manual tracking, select the provider after booking externally, enter the verified reference from the merchant portal, and explicitly attest it was already booked. Manual state changes never call providers.

## Local order and money
Courier booking and provider tracking state are independent of the order's approval, local fulfillment state, payment ledger and source-reported payment. Booking never changes the order or records money. Provider status `paid` is displayed as a raw courier report, not as evidence of local payment or delivery. You must record collections, remittance and actual fees separately in BartaCare. Later payments entered in BartaCare do not change the courier's COD instructions. A local payment-method change is blocked after API reservation to avoid a mismatch (including uncertain submissions). Do not collect twice.

Only owners/admins can access courier setup, reviews, booking, tracking and reconciliation. The shipment table is service-only and uses a composite workspace/order foreign key. No courier response body, credentials, or new customer messages are logged or returned from carrier data. Recipient information is sent to REDX only for explicitly confirmed bookings; fee estimates carry only area/store identifiers, weight and requested COD.

## Verification and limits
TypeScript, mock adapter/route regression tests and disposable PostgreSQL rollback fixtures cover authentication, isolation, signed review, explicit COD cap, invalid responses, duplicate lock, uncertain state, manual tracking and local order/ledger independence. No production courier credentials, actual parcel, customer message, payment, deployment or production database changes were used in testing. Live REDX merchant credentials and real/sandbox carrier behavior still require a deliberately authorized merchant test. Read-only tracking refresh is manual; no background polling or webhook has been enabled.
