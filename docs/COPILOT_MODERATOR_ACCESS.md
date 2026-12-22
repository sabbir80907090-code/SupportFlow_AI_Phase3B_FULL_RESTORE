# Moderator access to Dashboard AI Copilot

This change supersedes the earlier Owner/Admin-only Copilot notes. It targets
GitHub main at 4b4f6879f97bb5faee767df1f3b616742fa7955a. The affected source and
test files were matched against that revision before editing.

All existing and future business_members with role agent (Moderator) get the
same Copilot tools as Admin in their own workspace. No membership row changes.
An agent can approve the displayed change personally, including cancellations,
article deletion and AI behaviour changes. The same preview, expiration,
assignment and workspace restrictions apply to all roles. Admin-only Dashboard
permissions outside Copilot stay in place.

Reads still use the existing scope. Messages use queue_support_reply with
the caller session. Owner and Admin retain their existing write paths.
Only the server can call copilot_moderator_apply after validating a signed
preview and rechecking membership. This RPC uses the existing server client,
locks the actor's membership, accepts a fixed set of actions and leaves general
table grants and RLS unchanged. The result is verified through the user's client.
Do not expose the service key or grant this RPC to authenticated clients.

## Checks before release

Run from the repository root in PowerShell with the pinned dependencies.
If applying the standalone patch, run git apply --check and git apply first.

```powershell
npm ci
npm run typecheck
node --test tests/*.test.mjs
npm run build
```

Local checks use mocks for Supabase and message delivery. The migration still
needs a PostgreSQL integration test in an approved isolated environment. Verify
direct anon/authenticated RPC denial, revoked membership, changed records,
different workspaces, all ten writes, order attribution, message assignment and
a repeated approval using disposable fixtures. Confirm that general Dashboard
permissions are unchanged.

Obtain separate authorization for a GitHub push, database migration, merge and
production deployment. Apply and verify the migration before releasing the UI.
Merging main may trigger Vercel production automatically. Roll back the app
first if needed. Removing the RPC requires separate database approval.
