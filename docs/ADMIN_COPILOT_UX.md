# AI Copilot — usability improvement

Base: verified production main bfcc906a30413ad91ea71c7345f890a5857fc234.
Scope: owner/admin Copilot only; other dashboard tabs are unchanged.

- English-first UI with optional Bengali switch, larger touch controls, clear quick tasks,
  a dedicated composer and scrollable chat with mobile keyboard/short-height fallback, and a fresh-chat action.
  Stock-notice message language is independently selectable; Bangla remains the
  existing default for notices, irrespective of interface language.
- Stock scans report actual checked order, verified conversation, missing-link
  and unknown-stock counts. These are bounded results, not delivery status.
  A stock notice action always rescans current data before issuing approvals.
- Guided single-customer message accepts an existing explicit phone, order
  number, sender ID or conversation UUID and exact text, without an AI model.
  It runs the same tenant-scoped lookup/role check and signed preview flow.
  A targeted draft can be edited by creating a new signed preview.
- Review recipient list, blocked-assignment explanation, available-recipient
  bulk selection, preview expiry, in-app confirmation, and truthful queued /
  delivery review status. Inbox remains the way to verify actual delivery.
- Existing signed approval and authenticated outbox RPC are unchanged.
  No automatic messages, database migrations, dependencies, provider settings,
  or deployment config changes. Draft/chat state is still session-only.
  Stock and membership are rechecked at approval (not transactionally locked).

Testing: typecheck, all repository tests, production build and isolated mock
API/browser QA. Real provider delivery and authenticated production behavior
are not part of this local test. Require separate approval for push, merge and
production release; do not activate staging.

## Local verification
- TypeScript: PASS; complete repo test suite: 123/123 PASS; production build: PASS.
- Isolated mock: 7 new API checks plus prior 19 API/security/delivery checks PASS.
- Chromium: English-default and optional Bangla, recipient edit/re-sign, select/clear,
  assigned-contact blocking, confirmation cancel/approve, queue status, expiry,
  agent/admin roles and six responsive viewports (320, 360, 390, 768, 1024, 1440)
  PASS. The 320/390 portrait composer remains within the viewport.
- No real AI provider or customer was contacted. Production is unchanged.
