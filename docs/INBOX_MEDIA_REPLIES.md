# Telegram photo and video replies

Inbox now lets a staff member attach one JPG/PNG photo (up to 5 MB) or MP4
video (up to 20 MB) and an optional caption (1,024 characters) to a Telegram
chat they can reply to. A local photo thumbnail, filename, size, remove action,
upload/queue state, and draft retention make the composer usable on phones.
Other channels show that attachments are Telegram-only. A caption is optional.

This release sends actual multipart `sendPhoto` / `sendVideo` requests to the
customer's existing, tenant-specific Telegram bot. The text transcript retains
the attachment type, filename, caption, and delivery status. The original file
is **temporary** and is not retained as a downloadable Inbox attachment after
verified delivery. Telegram retains its own delivered copy.

## Rollout (requires a database owner and deployment access)

1. On a disposable environment verify `tests/inbox-media.sql` (synthetic storage
   metadata and rolled-back SQL; never execute provider sends). Review
   `202612300003_inbox_media_replies.sql` against the deployed schema.
2. Apply that additive migration. It creates a private bucket with **INSERT-only**
   browser access, keeps all existing rows, and defaults media capability OFF.
   The existing generic/channel outbox claims now exclude attachments, so even
   an old client, bridge, or delivery worker cannot send the attachment transcript
   as a text reply. No customer data is modified by this migration.
3. Deploy code with the existing server-only `CRON_SECRET`,
   `SUPABASE_SERVICE_ROLE_KEY`, `SUPPORTFLOW_CREDENTIAL_ENCRYPTION_KEY` and Supabase
   URL. The new delivery route follows existing rollout flags
   `SUPPORTFLOW_NEW_AI_ENABLED=true` and `SUPPORTFLOW_NEW_DELIVERY_ENABLED=true`.
   Verify the media and cleanup worker routes reject unauthenticated access,
   and the connected Telegram account's numeric bot ID matches its credential.
4. Apply `database/inbox_media_scheduler.sql` to **production only**, after
   verifying the existing Vault worker secret and target HTTPS deployment.
   The worker invocation uses the same project and secret as the existing
   scheduler. The two cron jobs are registered before the private capability flag
   is enabled. For staging, configure its own approved URL and secret instead.
5. Verify the media capability for an authorized Telegram chat, confirm the
   private bucket's 20 MB object maximum and MIME allowlist, and check cron job
   status. Do not send a test attachment to a real customer without explicit
   permission. A mock provider/inbox test can verify the workflow safely.

If a legacy deployment is restored, disable new attachment uploads in the
private config first, and leave cleanup scheduled until the temporary objects
are removed. Existing text queues continue normally. If desired, separately
update the old `supportflow-delivery-worker` cron condition to exclude
`media_path is not null` rows, reducing redundant old worker wakes while a
media item is pending; do not replace an unverified production job.

## Security, delivery, and storage behavior

- The authenticated app uploads directly to private Supabase Storage, avoiding
  Vercel's request-body limit. Standard uploads have no paid infrastructure;
  large files on unreliable connections may need a manual retry.
- Storage path is derived from workspace, conversation, signed-in user and a
  unique request UUID. The policy checks all membership and assignment
  constraints and does not permit browser reads, overwrites, or deletion.
  An object cap of eight per workspace and twenty project-wide bounds temporary
  storage to at most 400 MB even at the bucket's largest file size.
- Both browser and worker validate media headers and file size. The queue RPC
  checks server-recorded object MIME/size and conversation ownership under lock.
  The upload path is derived again before the worker downloads the binary.
- Uploaded originals are removed through the Storage API after ACK-confirmed
  delivery. The cleanup worker prunes undelivered orphans after 35 minutes and
  older review items after 1 hour; queued media older than 1 hour and stale
  claimed media after 15 minutes move to Needs review, never automatically
  retrying ambiguous sends. Cleanup runs independently even if new sends stop.
- A failed upload can be retried with the same request ID. An uncertain provider
  send is not automatically resent. Check Telegram before manually re-sending.
  Captions are plain text; filenames never become storage paths.

Sources: [Telegram Bot API sendPhoto](https://core.telegram.org/bots/api#sendphoto),
[sendVideo](https://core.telegram.org/bots/api#sendvideo),
[Supabase Storage access control](https://supabase.com/docs/guides/storage/security/access-control).
