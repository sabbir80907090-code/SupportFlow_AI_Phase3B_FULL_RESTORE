# Dedicated AI provider routing — rollout gate

Base: GitHub main 46e7652f6b3a3ca94f2883191ce78eef18026b2f.

The owner assigns each encrypted key in AI Setup → API Key Management:
* Customer Chatbot / Inbox: only customer provider calls.
* Admin AI Copilot: only admin command interpreter calls.
* Shared: eligible in both paths, for legacy compatibility.
* Backup: eligible in both paths after dedicated and shared keys.

Within each purpose, existing priority and deterministic ID ordering apply.
Disabled and cooling-down keys are skipped. A provider HTTP 429 respects the
Retry-After header (minimum 60 seconds, capped at 24 hours); auth failures
cool down for 5 minutes and transient failures for 30 seconds. Failover uses
eligible keys during the same request; Copilot attempts at most three keys.
The next request can recheck a key when cooldown expires. This is not an
independent periodic probe, provider quota monitor, or guaranteed job retry
after all keys fail. Gemini project quota is shared by keys in that project.
The owner should assign separate provider projects if workload isolation is needed.
The existing worker's delivery, approval, ordering and outbox logic is unchanged.

The key table remains service-role-only and owner management retains the
existing authorization. Key health exposes only sanitized state/time, not
commands, responses, secret values or cipher text. Usage logging is best-effort;
provider-reported token counts only. Copilot uses a null job ID; no fake job
is created, and deterministic database-only reads create no provider usage.
Pricing uses existing per-model defaults or workspace rates; no price is guessed.

## Deployment order — do not merge or deploy before migration

1. Review database/bartacare_ai_provider_routing.sql. This is a review script,
   not an applied migration. Supabase CLI was unavailable locally; create the
   migration history entry via the approved Supabase migration workflow.
2. Staging inspection found the baseline support_ai_api_keys and support_ai_jobs
   tables absent, although the usage ledger exists. Restore/verify the isolated
   staging baseline separately before applying this script. Do NOT point preview
   or tests at production or create replacement tables blindly.
3. After explicit approval, apply the reviewed migration on isolated staging.
   Verify existing keys default to shared, legacy usage defaults to chatbot,
   no credentials are exposed, service-role and RLS permissions remain intact,
   and the summary returns routes and preserves defaults/override prices.
4. Run isolated E2E for both routes: dedicated success, 429 fallback, disabled
   key, wrong route, cooldown expiry, owner-only purpose changes and separate
   usage. Confirm no real customer delivery during QA.
5. With separate approval, apply production migration BEFORE merging app code.
   Old app remains compatible with the additive columns and default values.
   Never remove these columns while new app is live. For rollback, revert app
   first; retain new ledger/metadata and do not destroy records.
6. Merge and verify the production deployment only with separate approvals.
   Existing keys are NOT automatically reassigned. Owner then explicitly assigns
   chatbot, Copilot and Backup (verify independent provider project quota).
