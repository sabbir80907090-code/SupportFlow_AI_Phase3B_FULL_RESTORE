# BartaCare Magento / Adobe Commerce order bridge

**Supported design:** Magento Open Source 2.4.x and Adobe Commerce 2.4.x self-hosted / PaaS with the standard REST Orders service and OAuth 1.0a integration credentials. Not Adobe Commerce as a Cloud Service (SaaS/IMS), Magento 1, or stores whose plugins alter the order schema. Test your actual patched store version in a staging workspace before using production. This is a **scheduled server-side connector**, not a native webhook or an automatic Magento plugin.

The bridge reads placed orders from Magento using GET only; it never creates, edits, cancels, confirms, refunds, emails, or ships an order in Magento. Magento checkout stays independent. BartaCare receives a new Pending order in the normal Orders screen. Website Product/Knowledge sync is configured separately.

## 1. Create the BartaCare connection

In BartaCare, select the correct business, open Website Integration, connect the public store URL, then open Order integration and select **Magento**. Generate the order webhook URL and its private bearer key. Keep them in the business's private server configuration. The key is shown only when issued; never embed it in a storefront, browser script, or public file.

## 2. Create Magento integration credentials

In Magento Admin, go to **System > Extensions > Integrations > Add New Integration**. Create a dedicated integration for this store. In its API resources, use Custom permissions; select only the Sales / Orders **View** resource (`Magento_Sales::actions_view`), not All or order actions such as Create, Cancel, Refund, Ship. Activate it and obtain the four integration credentials: Consumer Key, Consumer Secret, Access Token and Access Token Secret. If your version requires an integration authorization/token exchange, have your store administrator complete that flow using Magento's official instructions. Do not send these credentials to BartaCare or chat.

The script signs GET requests with OAuth 1.0a HMAC-SHA256. Do not weaken Magento's standalone bearer token security setting. The store must have a working HTTPS REST URL accessible from the connector. Use one connector/state file per website storefront; specify the numeric Magento store ID and store-view code, not a business/workspace ID.

Official references:
- [Magento/Adobe Commerce OAuth authentication](https://developer.adobe.com/commerce/webapi/get-started/authentication/gs-authentication-oauth/)
- [REST Orders filtering and sorting](https://developer.adobe.com/commerce/webapi/rest/use-rest/performing-searches/)
- [Orders GET permission, Magento 2.4.8 source](https://github.com/magento/magento2/blob/2.4.8/app/code/Magento/Sales/etc/webapi.xml#L9-L19)
- [REST API platform differences](https://developer.adobe.com/commerce/webapi/rest/)

## 3. Install and configure (store administrator)

Use a dedicated Linux service user and private directory outside every web/document root, with Node.js 22+ and cron. Download [bartacare-store-bridge.mjs](./bartacare-store-bridge.mjs) into this directory. No npm dependencies. Example private directory paths below: adjust for your host.

Example file `/srv/private/bartacare-magento/config.json`:

```json
{
  "platform": "magento",
  "storeUrl": "https://your-magento-store.example",
  "storeCode": "default",
  "storeId": 1,
  "consumerKey": "REPLACE_PRIVATELY",
  "consumerSecret": "REPLACE_PRIVATELY",
  "accessToken": "REPLACE_PRIVATELY",
  "accessTokenSecret": "REPLACE_PRIVATELY",
  "since": "2027-01-02 12:00:00",
  "webhookUrl": "https://YOUR-BARTACARE-HOST/api/website/orders/webhook/YOUR-CONNECTION-UUID",
  "webhookToken": "REPLACE_WITH_BARTACARE_BEARER_KEY",
  "stateFile": "/srv/private/bartacare-magento/state.json",
  "maxPages": 3
}
```

Set `since` to the actual desired start time in Magento's database time (normally UTC), for example the current timestamp when connecting. Orders created on or after it may be imported. A past date imports historical orders too, so do not choose it accidentally. The query is scoped to `storeId`; `storeCode` determines the REST store view. If Magento is under a path such as `https://example.com/shop`, keep that path in `storeUrl` with no trailing REST path, query, or fragment.

Make directory permissions 700 and config permissions 600. Run commands as the same dedicated service user. Example:

```sh
chmod 700 /srv/private/bartacare-magento
chmod 600 /srv/private/bartacare-magento/config.json
node /srv/private/bartacare-magento/bartacare-store-bridge.mjs /srv/private/bartacare-magento/config.json --dry-run
```

Dry run reads bounded pages from your store, validates the mapped orders, and prints counts only. It does not send any order, save payloads or change the source. Test with a synthetic checkout order on a staging store first; check the result for `previewed:1` (or more) and `invalid:0`. Then omit `--dry-run` to submit those orders to the selected staging BartaCare connection. Verify the new Pending order, compare original amount/contact details, and run the bridge again to verify no duplicate.

After successful staging verification, configure the production source and a separate private state file, then install a per-minute cron job (replace the node path with the result of `command -v node`):

```cron
* * * * * /usr/bin/node /srv/private/bartacare-magento/bartacare-store-bridge.mjs /srv/private/bartacare-magento/config.json >> /srv/private/bartacare-magento/bridge.log 2>&1
```

Use an existing private log rotation policy. One run is bounded by a page limit (default 3 pages of 50 orders, configurable to 1–20) and per-request timeouts; a large import/store may take multiple cycles. A lock prevents concurrent processes. If killed abruptly and a lock remains, confirm the job has stopped before removing the `state.json.lock` file manually. Never delete or reuse the state when changing webhook/store/start time. Rotate a BartaCare bearer key by editing only the private token in the existing config.

## Notes and limitations

- BartaCare records the stable Magento internal order entity ID as `magento:<id>`, not the invoice/increment number. Top-level items are imported once; a dynamically priced bundle is represented as a single line with component row totals divided by bundle quantity. Unit prices exclude tax/discount adjustments, and the separate grand total reflects the store total. Contact fields not present remain empty. Payment state is based on explicit paid/refunded amounts, not order workflow status.
- One-way, create-only snapshots: later edits, cancellations, shipment status or payment changes are not synchronized; do not treat a snapshot as current fulfillment or settlement information. New source orders that were canceled before polling may still appear as Pending for local review.
- BartaCare supports 1–20 products per order, at most 10,000 units per line, prices up to two decimals, and standard email/phone/name fields. Unsupported orders (e.g. multiple shipping addresses, unsupported field lengths or fractional quantity) are counted as invalid and can be addressed by the store administrator or handled manually. No silent partial import.
- The polling bridge keeps delivered IDs and pending exact retry payloads in an owner-only state file. Pending payloads contain customer contact details; keep the state directory off the web, access restricted, and apply your business's retention/security policy. No API keys or contact values are logged. Failed/invalid internal IDs appear in local logs for troubleshooting. On HTTP 401/403, update the token. Exact retries are safe; changed duplicate orders are not overwritten and remain pending for manual review. Never discard a pending payload after a timed-out POST without checking BartaCare first.
- The bridge periodically rescans the configured date range in ID order to catch late orders; very high-volume stores should use a custom queued event integration. A connected public website by itself does not provide order access.
- To stop, remove the cron job, disable the website order credential in BartaCare, and revoke the Magento integration. Existing imported BartaCare orders are not deleted.
