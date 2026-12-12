# Release verification • 12 December 2026

Local release candidate. Production deployment and device acceptance are pending.

## Read-only allocation review

| Supabase project | Observations | Decision |
| --- | --- | --- |
| Muscle-House-Gym-Fitness-Centre | Created 17 October 2026. Healthy. Public admin, settings, plans and memberships tables. Estimated nonzero counts in three tables. Recent 24-hour logs included edge, database and pooler traffic. No listed Edge Functions or detected HTTP triggers. | Preserve the client project. |
| Edith-my-project- | Created 1 November 2026. Inactive, 41 days old. No logs in the 24-hour query or listed Edge Functions. Database inaccessible while paused. Contents and dependencies remain unknown. | Leave paused and untouched. |

Neither project is 60 days old. Short log windows cannot prove abandonment. No safe reuse candidate was identified. No project was created, resumed, reset, modified or deleted. No Jarvis repository access was needed.

## Executed successfully

- Production build with Next.js 16.5.1, Node 24 and TypeScript. Local HTTP requests used the built server on loopback. PGlite initialized from the included migration.
- npm test passed 9 of 9 tests. Coverage included two CSV variants, date/time conversion, phone identity, bad values, unknown columns, formula escaping, empty scoring, signature generation, simulated click routing, signed webhook retry and database policy isolation. The webhook test intercepted HTTP locally, returned 503 then 204 and checked stable event identity. The RLS test used the actual base SQL with simulated Supabase roles and auth.uid(), denied anonymous audit access, restricted authenticated audit reads, denied direct lead access and rejected another organization's record and viewer writes. The dedicated server role also created a lead and was denied audit deletion locally.
- Local HTTP checks exercised unauthenticated and wrong-password rejection, successful login, duplicate email conflict, CSV-backed batch update and insert with a failed row, rollback restoring changed data and removing the inserted lead, lead stage changes, reminder creation, rescheduling and completion, conversion, advance payment, excess payment rejection, ₹10,000 remaining from a ₹12,000 test contract, token scope denial, rotation, revocation, daily report, dispatcher invocation and logout.
- Headless Chromium at 1440 × 960 and 390 × 844. Dashboard rendered, phone width had no horizontal overflow, mobile lead creation and stage editing succeeded, service worker activated and offline navigation returned the fallback page. Screenshots show the empty workspace before tests.
- The ZIP omits all test data, .env.local, dependencies and generated builds.

## Still to validate

- Fresh hosted Supabase migration, dedicated server role, Auth invitation/session lifecycle, Realtime, SSL/pooling, Vault, Edge Function, scheduler, cloud backups and full restore. No remote infrastructure was changed.
- Android, iOS and Windows install prompts, physical device push with a closed browser, delivery retries through actual push providers, and a live Jarvis receiver. The click handler was tested with a simulated event.
- Windows launcher execution, actual legacy Infinity CSV and large imports, drag gestures across browsers, keyboard and screen-reader coverage, simultaneous edits, load, attachment recovery, security review and incident monitoring. The browser test changed a stage with the selector.
- No legacy CSV was provided. CSV migrates lead fields, custom columns and text history. It does not infer separate historical payment entries, meeting records or documents. Enter or reconcile those independently. No live communications, production tokens or analytics were generated.

## Reproducing

Run npm test on a clean installation. For HTTP and browser tests create a **disposable** separate directory, run npm ci, npm run setup and npm run build, then npm run local. In a second shell there run node --env-file=.env.local tests/browser.mjs and node --env-file=.env.local tests/http.mjs. Use Linux with the packaged headless browser for this check. These two scripts create test data and rotate local tokens. Never point them at a working CRM.
