# Receive website checkout orders in BartaCare

Use this integration for a **one-way, new-order webhook**: website server → BartaCare. Public product synchronization does not detect checkout orders. BartaCare does not call the website or modify its orders. A webhook response only acknowledges an authorized delivery and reports the local order number and status.

## Setup

1. In BartaCare, connect your public website once under the website setup section.
2. Open **Website orders**, select that connected website and **Generate webhook secret**.
3. Copy the webhook URL and secret. The key is displayed once; BartaCare stores its SHA-256 hash only.
4. Store the URL and token as private **server-side** environment variables on your website. Never embed the token in frontend code, a URL, a browser checkout page, application logs, or a public repository.
5. Have the website's backend send a JSON HTTPS POST after it commits a new order. Use a server-side outbox or retry queue if supported. A website developer must transform the platform payload to the JSON contract below; this is not a native Shopify/WooCommerce installation.

A minimal Node.js server-side adapter (example only; do not run against production with fixture data):

```js
// Build orderPayload from your server's committed order record, not the browser.
const result = await fetch(process.env.BARTACARE_ORDER_WEBHOOK_URL, {
  method: 'POST',
  headers: {
    'Authorization': 'Bearer ' + process.env.BARTACARE_ORDER_WEBHOOK_SECRET,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify(orderPayload),
});
if (result.status === 201 || result.status === 200) {
  // Mark the website's own local delivery job complete.
} else if (result.status === 503 || result.status === 429) {
  // Retry later using the same externalOrderId and identical normalized data.
} else {
  // Stop retrying automatically; ask the website administrator to fix the setup or payload.
}
```

## JSON contract

```json
{
  "externalOrderId": "ORDER-123",
  "customer": {
    "name": "Example Customer",
    "phone": null,
    "email": null,
    "address": null
  },
  "items": [
    {"name":"Example Product","quantity":2,"unitPrice":250,"sku":"EXAMPLE-1"}
  ],
  "currency": "BDT",
  "totalAmount": 500,
  "paymentStatus": "unpaid"
}
```

Required: stable external order ID (1–200 characters), customer name, 1–20 item rows (name, integer quantity 1–10000, nonnegative unit price with at most two decimals), uppercase 3-letter currency and site-reported order total (numeric, nonnegative, two decimals). Prices and totals are in the same currency; total can differ from the product sum because of shipping, tax or discounts. Optional phone, email, address and item SKU can be omitted or null. Missing values are not made up. Payment status defaults to `unknown`; acceptable values: `unpaid`, `pending`, `authorized`, `paid`, `partially_paid`, `failed`, `refunded`, `partially_refunded`, `unknown`. This is source-reported information, not verified payment processing.

Do not send payment method credentials, card data, provider tokens, arbitrary extra fields, business/workspace IDs or order approval status. Only the URL's connection identifier and matching server token determine the destination workspace.

## Delivery and approvals

- HTTP 201: new order, locally **pending**. Existing order event trigger records it for the normal Orders workflow.
- HTTP 200: exact retry; same local order number, no duplicate customer or event, current local status returned.
- HTTP 409: external ID already used on that same website with different data. The original is not changed. This endpoint handles new orders only, not payment updates or order updates.
- HTTP 401: missing/incorrect/disabled webhook key or disconnected website.
- HTTP 400/413/415: unsupported payload, excessive request size (32 KB), or incorrect content type.
- HTTP 503: temporary service failure, retry identical payload.

BartaCare's owner/admin can confirm or reject pending orders. This only changes BartaCare's status. It does not update the source order, reserve stock on the website, refund a payment, or send a customer message. Payment status remains independent. Disabled intake does not delete existing orders. Disconnecting a website revokes its order secret; reconnect and generate a new secret to restore intake. Pausing catalogue polling does not disable order intake.

The webhook adapter must run on a server with secret storage. Do not send any production or real customer test order until the merchant has deliberately configured the connector and approved the test.
