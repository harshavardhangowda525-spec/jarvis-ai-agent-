# Infinity CRM 2.0

Private workspace for Infinity Web & Apps. This release runs on one local computer. It also includes a hosted configuration for a **fresh** Supabase project. See VERIFICATION.md before putting real customer data into production.

## Start on Windows

Install Node.js 24 with npm. Extract the whole ZIP to a private writable folder. Run Start-Windows.cmd. The first run downloads dependencies and builds Next.js. Open http://127.0.0.1:3210 and copy only LOCAL_PASSWORD from the local settings file that opens. Keep the terminal running. Close it with Ctrl+C. Do not forward the port or share the settings file. Run one instance per data folder.

### Manual setup on Windows, macOS or Linux

~~~sh
npm ci
npm run setup
npm run build
npm run local
~~~

Setup refuses to overwrite .env.local. It generates a random owner password, session key, VAPID pair, service UUID, worker key and webhook signing key. The API token is generated separately by the owner. Local mode uses a signed 8-hour cookie and PGlite, an embedded PostgreSQL engine. Local data lives in .data, outside the ZIP. This workspace starts empty. Rebuilding the app does not reset data. Use an encrypted disk and restrict access to the folder.

### First session

1. Sign in. In Settings, review daily goals of 30 calls, 20 emails and 20 DMs, stage weights, notification offsets and message templates. Save any changes.
2. Use Import CSV. Check the suggested columns and preview before confirming. The name is required. Dates accept ISO or day/month/year. A date without a time becomes 09:00 India time. Include an offset for timestamps outside India. Use batches up to 2,000 rows and below 8 MB JSON per request. Export a backup before a large change.
3. Skip leaves a match unchanged. Merge fills empty details, retaining the stage and estimate. Update replaces mapped nonempty values. A conflicting scheduled date in Update is flagged. Unknown fields are retained in custom data. Rows with unrecognized stages fail for review. For legacy status text you can map the column to custom, then bulk set the stage. The error CSV gives input row numbers and reasons. Keep the original source.
4. Rollback reverses a batch inside a transaction and rejects subsequent tracked edits. External deliveries cannot be recalled. Avoid enabling webhooks until the import is verified. Settings → Export workspace downloads business rows and base64 files. Authentication and integration secrets stay excluded.
5. Open a lead to log calls, messages and quotes. The external contact buttons only open apps. Log completed outreach separately. Record a sent quote using Log activity → Quotation. Use Schedule meeting for a CRM appointment. Save edits before switching actions. Calendar invitations and customer outreach are manual.
6. Convert with stage Converted. This creates a linked client and project and retains the timeline. Set contract, deadlines, cost and progress. Log payments and advances separately. Receipts attach to the client's Documents section, up to 3 MB each. Use the payment reference in the filename. Remaining balance equals contract less payments. Revenue means payments recorded, including advances. Estimated profitability uses agreed amount less supplied cost.
7. Use Ctrl+K or Cmd+K for shortcuts. Reports compare rolling 7 and 30 day windows in Asia/Kolkata. Stalled leads are open records unchanged for seven days. The score reflects the selected factors and stage, service and manual adjustment. Unknown information earns zero. See the score breakdown in each record.
8. Local reminders require the local server to be running. For phones and cross-device access deploy the hosted version first. Private business data is held in memory while the page stays open. The service worker caches the offline screen and icons only. Reconnection refreshes from the server. Offline edits are not queued.

## Hosted deployment

Use a new, isolated Supabase project. Do not run these scripts against a client application. The existing project review is recorded in VERIFICATION.md. Local development data is separate and is never uploaded automatically.

1. In a clean checkout install dependencies with npm ci. Use a dedicated production secret manager. Generate new values on a trusted workstation with npm run setup in an empty copy. Never deploy the resulting local file. Set LOCAL_ONLY=false. Do not copy the local password. See .env.example.
2. Run supabase/migrations/001_crm.sql then 002_realtime.sql in order through the SQL editor or CLI migrations. Check that audit_logs is in the supabase_realtime publication. The schema uses typed relational keys, monetary columns, stages, deadlines for scheduled events and flexible JSONB details. Contact and project attributes currently live on the linked lead. Each converted lead has one project.
3. Disable public signups. Invite the owner through Supabase Auth and enable email/password login. Create a membership using the Auth UUID. Substitute the UUID below. Repeat for invited team members with editor or viewer. One organization per user is supported.

~~~sql
insert into public.profiles(id,org,role)
select 'REPLACE_WITH_AUTH_USER_UUID'::uuid,id,'owner'
from public.organizations where name='Infinity Web & Apps';
~~~

4. Set SUPABASE_URL, SUPABASE_PROJECT_REF and SUPABASE_PUBLISHABLE_KEY from Connect / API Keys. The publishable key is visible by design. No service-role key is needed by this app. Prefer a dedicated database login scoped to these tables. Run supabase/server-role.sql once as the project administrator, then set its random password privately with psql's password prompt. Set DATABASE_URL to the TLS database connection with this user. Use the project's actual host and username format for direct or pooled mode. Configure NODE_EXTRA_CA_CERTS with the provider CA if required. Keep certificate verification enabled.
5. Set INFINITY_CRM_SERVICE_ID, INFINITY_CRM_WEBHOOK_SECRET, CRON_SECRET, VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY to independent generated values. Set VAPID_SUBJECT to mailto: followed by an owned contact address. Set INFINITY_CRM_API_URL to https://YOUR-HOST/api/v1. WEBHOOK_URL is optional. Use only an approved HTTPS receiver. See JARVIS.md.
6. Build and run a Node 24 service with npm run build and npm start. Terminate TLS at a trusted reverse proxy, preserve Host, overwrite X-Real-IP, limit request sizes to 8 MB, enforce HTTPS and block direct access to the origin. The API limits login attempts to 10 and ordinary requests to 240 per IP per minute. Configure monitoring for 5xx responses, failed cron calls, queued events, expired push subscriptions and database usage. Avoid recording headers, bodies or secrets. The app emits sanitized error codes to server logs.
7. In the Supabase project enable pg_cron and pg_net. Run supabase functions deploy dispatch --project-ref YOUR_NEW_REF from the project root with the Supabase CLI. The function uses its own bearer secret and config.toml disables JWT verification for this function only. Set CRON_SECRET and INFINITY_CRM_API_URL in Edge Function secrets. In Vault create infinity_worker_url with https://YOUR_REF.supabase.co/functions/v1/dispatch and infinity_cron_secret with the identical CRON_SECRET. Run supabase/worker.sql once. Confirm successful minute-by-minute requests in cron, Edge Function and server logs. Check the worker's sent and failed counts. Queue leases last five minutes. Failed deliveries retry up to six attempts with exponential backoff. Inspect webhook_events and notifications before manually replaying a failed event.
8. Install through Install app in Chrome or Edge, or Safari → Share → Add to Home Screen on iPhone. Enable notifications inside the installed app. Schedule a test reminder with the browser closed on every intended device. Sign out on shared devices. Test revoked access and backup restoration before importing real records.
9. Review the release checklist in VERIFICATION.md. The dashboard loads a full organization snapshot. Benchmark with your expected volume before scaling. Add pagination and an independent security review before broad rollout.

## Backups and recovery

Local workspace: stop the process, copy .data and .env.local separately to encrypted storage, keep a dated copy before each import and upgrade, and test restoration to a separate folder using the same lockfile and Node version. Restore only with the app stopped. Keep the old folder until verification succeeds.

Hosted workspace: configure provider backups and point-in-time recovery according to your plan. Before a migration take a logical dump of the CRM schema with a separate authorized backup login. Supply the connection via secure libpq settings such as PGSERVICE and a protected password file.

~~~sh
pg_dump --format=custom --schema=public --no-owner --file=infinity.dump
pg_restore --list infinity.dump
~~~

Encrypt the dump immediately. Back up Auth identities, role definitions, Vault settings, function source, cron configuration and signing keys separately. Keep daily copies offsite and test a restore regularly. For recovery pause workers and writes, preserve the current database, restore into a new isolated Supabase project with compatible roles and extensions using pg_restore --no-owner --single-transaction --exit-on-error --dbname=RECOVERY_SERVICE infinity.dump using the appropriate libpq database name or service connection string. Resolve conflicts in staging first. Validate membership UUIDs, schema policies, row counts, attachments, payment totals, audit history and notification queues. Reconcile delivered event IDs before re-enabling cron. Reconnect the app only after owner acceptance. Never reset the original database as part of this procedure.

### Official references

- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/functions/schedule-functions
- https://supabase.com/docs/guides/realtime/postgres-changes
- https://supabase.com/docs/guides/platform/backups

<!-- rebuilt 2026-12-13: deploys the lead-details JSON fix -->
