# BartaCare OpenCart order bridge

**Supported design:** standard self-hosted OpenCart 3.0.3.8 and 4.0.2.3 database order schemas, MySQL 5.7+ or MariaDB 10.2+ (with JSON_OBJECT support), on an administrator-controlled host. Other OpenCart 3/4 releases or modified/customized schemas may need adaptation; test with your actual version before enabling production. Managed hosting without scheduled tasks or read-only database access needs a developer or custom order integration. This is a scheduled connector, not a built-in OpenCart webhook or a one-click extension.

The bridge reads completed checkout records (nonzero OpenCart order status) with SELECT queries only. It never writes the OpenCart database, changes order status, processes refunds, sends messages or affects checkout. BartaCare receives new Pending orders in the main Orders page. Product/Knowledge sync is separate.

## 1. Prepare BartaCare

In BartaCare, select the correct business, open Website Integration, connect your public store URL, then open Order integration and select **OpenCart**. Generate the private order webhook URL and bearer key. Keep both only in the private store-side configuration.

## 2. Create a read-only database user

Have your store database administrator create a dedicated local database account with SELECT access to the order and order_product tables for this installation, not the existing privileged OpenCart application account. Names depend on your actual database and table prefix. Example SQL for the administrator, with placeholder account/password to be replaced privately:

```sql
CREATE USER 'bartacare_reader'@'localhost' IDENTIFIED BY 'REPLACE_WITH_A_RANDOM_PASSWORD';
GRANT SELECT (order_id, store_id, order_status_id, date_added, firstname, lastname, email, telephone,
  shipping_firstname, shipping_lastname, shipping_address_1, shipping_address_2, shipping_city,
  shipping_zone, shipping_postcode, shipping_country, currency_code, currency_value, total)
  ON `YOUR_DATABASE`.`oc_order` TO 'bartacare_reader'@'localhost';
GRANT SELECT (order_product_id, order_id, name, quantity, price)
  ON `YOUR_DATABASE`.`oc_order_product` TO 'bartacare_reader'@'localhost';
```

Do not grant INSERT, UPDATE, DELETE, administrative privileges or access to unrelated tables. Restrict connections to the local store host; do not open the database to the internet. A remote database or managed service must have separately approved private TLS connectivity. The script filters records by the configured numeric `storeId` (0 is usually the default store); on multistore databases run a separate connector per storefront. The database account itself may read permitted columns across that database installation, so do not share the credentials with untrusted users.

## 3. Install the read-only connector

Use a dedicated Linux service user, Node.js 22+, the `mysql` CLI client (MySQL or compatible MariaDB client with JSON_OBJECT-capable server), and cron. Create a private directory outside every document root. Download [bartacare-store-bridge.mjs](./bartacare-store-bridge.mjs) into it. No npm dependencies. Do not install under `catalog/`, the public webroot, or the OpenCart storefront files.

Private MySQL option file `/srv/private/bartacare-opencart/mysql.cnf`:

```ini
[client]
host=localhost
user=bartacare_reader
password=REPLACE_WITH_YOUR_PRIVATE_PASSWORD
database=YOUR_DATABASE
```

Use a fresh service account without preexisting MySQL login-path configuration. Check the exact database account and privileges with your administrator. The script will pass the path to the option file, not the password, to the mysql client.

Private config `/srv/private/bartacare-opencart/config.json`:

```json
{
  "platform": "opencart",
  "mysqlOptionFile": "/srv/private/bartacare-opencart/mysql.cnf",
  "tablePrefix": "oc_",
  "storeId": 0,
  "since": "2027-01-02 12:00:00",
  "webhookUrl": "https://YOUR-BARTACARE-HOST/api/website/orders/webhook/YOUR-CONNECTION-UUID",
  "webhookToken": "REPLACE_WITH_BARTACARE_BEARER_KEY",
  "stateFile": "/srv/private/bartacare-opencart/state.json",
  "maxPages": 3
}
```

Set `since` to the actual start date/time in your OpenCart database's time zone, typically the current database time when connecting. Orders placed on or after it are eligible, even if checkout completes later. An old date imports historical orders. Use the exact OpenCart database prefix, not the table name itself; it can be empty. Keep credentials outside the web and chmod 600.

```sh
chmod 700 /srv/private/bartacare-opencart
chmod 600 /srv/private/bartacare-opencart/config.json /srv/private/bartacare-opencart/mysql.cnf
node /srv/private/bartacare-opencart/bartacare-store-bridge.mjs /srv/private/bartacare-opencart/config.json --dry-run
```

Dry run reads bounded pages and validates mapped orders, outputting counts without sending them, saving payloads or modifying the store. Test a synthetic checkout order in a staging store with the correct store ID and start time. Check `previewed` and `invalid`, then run without `--dry-run` to submit to a staging BartaCare workspace. Compare the Pending order details and rerun to confirm no duplicate. Do not run production until this staging check works.

Schedule once per minute (replace node path using `command -v node`):

```cron
* * * * * /usr/bin/node /srv/private/bartacare-opencart/bartacare-store-bridge.mjs /srv/private/bartacare-opencart/config.json >> /srv/private/bartacare-opencart/bridge.log 2>&1
```

Apply private log rotation. A bounded run reads at most configured pages (default 3, each 50 orders) with query/request timeouts. It uses a lock to avoid overlapping jobs; after an abrupt kill, verify the previous process has stopped before manually removing its stale `state.json.lock`. The state file must not be shared with other stores or changes to the start date. For bearer token rotation, only replace the token in the private config.

## Notes and limitations

- OpenCart's incomplete checkout records have status ID 0 and are excluded. The connector includes nonzero status records, even if some are already canceled when first polled, for review in BartaCare; OpenCart statuses and payment statuses are different, so payment status remains Unknown. BartaCare IDs use `opencart:<order_id>`.
- The script uses checkout currency and the stored conversion rate. Unit prices exclude tax, discounts and order-level adjustments; separate total reflects the recorded checkout total. OpenCart's product model number is not presumed to be a SKU. Address and contact fields not supplied remain empty. Custom option descriptions, gift-voucher-only orders, and extensions with different product data may require a custom mapping.
- BartaCare supports 1–20 products and up to 10,000 units per line; two decimal places for prices; standard nonempty names, email and phone format. Invalid records are reported, not silently partially imported. The store administrator can review/fix them or add manually.
- This is **create-only**: edits, changes of stock, order status, payment or fulfillment, cancellations and refunds are not propagated after initial receipt. OpenCart remains responsible for those actions. The bridge does not change the public website.
- A private owner-only state file stores sent order IDs and temporarily keeps the exact pending retry payload, including order contact data; restrict access and follow your retention/security policy. Logs contain counts and up to 20 internal failed/invalid order IDs, not customer details or keys. After HTTP 401/403 update the token. Do not discard pending orders after a timed-out POST until checking BartaCare; unchanged retries are safe and changed duplicates do not overwrite orders.
- The ID scan periodically revisits orders in the configured date range so checkout completion after earlier scans is not missed. Large historical imports or high-volume stores can take multiple cycles; use a purpose-built queued integration for high volume or bespoke checkout.
- Stop by removing the cron task, disabling the BartaCare order credential and revoking the read-only database account. This does not delete imported orders in BartaCare.

Official source references:
- [OpenCart 3.0.3.8 installation table schema](https://github.com/opencart/opencart/blob/3.0.3.8/upload/install/opencart.sql)
- [OpenCart 4.0.2.3 admin order model, checkout status and fields](https://github.com/opencart/opencart/blob/4.0.2.3/upload/admin/model/sale/order.php)
- [OpenCart 4.0.2.3 order display and currency conversion](https://github.com/opencart/opencart/blob/4.0.2.3/upload/admin/controller/sale/order.php)
- [OpenCart Orders administration](https://docs.opencart.com/admin-interface/sales/orders)
