# Connect Jarvis independently

No change to the Jarvis repository is required to test these HTTP requests. Do not paste credentials into chat, Git, browser storage or client-side environment variables.

1. In the owner's CRM open Jarvis. Copy the service UUID and API URL. Select the minimum permissions. Generate the token, copy it once into the Jarvis server's secret manager and use Test connection if leads:read is enabled. Rotating invalidates the previous token immediately. Revoke removes access. Only a SHA-256 digest of the 256-bit random bearer token is retained. Store the webhook key independently.
2. Configure Jarvis with the following names. Use the local URL only on the same machine. Supabase fields are optional for API-only access. Leave the service key empty. If a separate administrative process requires it, an authorized owner can retrieve a server key in Supabase Dashboard → Project Settings → API Keys. Never give it to a browser or use it for routine Jarvis requests.

~~~dotenv
SUPABASE_URL=
SUPABASE_PROJECT_REF=
SUPABASE_SERVICE_ROLE_KEY=
INFINITY_CRM_API_URL=http://127.0.0.1:3210/api/v1
INFINITY_CRM_SERVICE_ID=
INFINITY_CRM_API_TOKEN=
INFINITY_CRM_WEBHOOK_SECRET=
~~~

3. Use the machine-readable public/openapi.json or open /openapi.json on the CRM. Both authentication headers are mandatory. Run these examples in Bash after injecting the variables privately. Only use create examples against a disposable workspace.

~~~bash
crm_request() {
  curl --fail-with-body --silent --show-error \
    -H "Authorization: Bearer $INFINITY_CRM_API_TOKEN" \
    -H "X-Service-ID: $INFINITY_CRM_SERVICE_ID" \
    -H 'Content-Type: application/json' "$@"
}
crm_request "$INFINITY_CRM_API_URL/report"
crm_request "$INFINITY_CRM_API_URL/leads" -d '{"name":"Test only","value":5000,"info":{"service":"Website development"}}'
crm_request "$INFINITY_CRM_API_URL/leads/$LEAD_ID" -X PATCH -d '{"stage":4}'
crm_request "$INFINITY_CRM_API_URL/followups" -d "{\"lead\":\"$LEAD_ID\",\"due\":\"$ISO_TIME\",\"note\":\"Call\"}"
crm_request "$INFINITY_CRM_API_URL/followups/$FOLLOWUP_ID/complete" -d '{}'
~~~

| Permission | Operations |
| --- | --- |
| leads:read | GET /leads, /leads/{id}, /priority, /clients/{leadId}, /followups |
| leads:write | POST /leads, /activities, /followups, /followups/{id}/complete and PATCH /leads/{id}, /followups/{id} |
| finance:read | GET /revenue and /outstanding |
| reports:read | GET /report |

A lead read includes commercial fields, notes and project details. Reports include revenue totals. Grant access accordingly. Follow-ups returns today's pending records in IST. Priority returns open leads scoring at least 75 or manually flagged High. Status codes 0–12 follow the order in OpenAPI. Stage 10 creates the client and is intentionally locked. An API activity records an event, never sends a message. Log a Quotation only after sending. POST operations are not generally safe to repeat. Reconcile writes after a timeout. Errors use an error string. A 409 indicates a conflict or duplicate. For 429 wait a minute.

## Outbound events

Set WEBHOOK_URL on the CRM server to a fixed HTTPS listener, set the same INFINITY_CRM_WEBHOOK_SECRET on both servers and restart. No webhook is enqueued while disabled. Deploy the worker in README.md. Each body contains id, event, lead, data and at. Lead is the linked UUID. Data varies by event and can include notes or payment details. Fetch the current entity when needed.

Supported events include lead.created, lead.updated, lead.converted, client.created, followup.scheduled, followup.due, followup.overdue, meeting.scheduled, quotation.sent, payment.received, payment.overdue and project.completed. Overdue follow-up events start one minute after the scheduled time. Completion of a project means reaching 100% progress. Payment deadlines use calendar days in India.

Verify the unmodified UTF-8 body before JSON parsing. X-Timestamp is Unix seconds. X-Signature is the lower-case hex HMAC-SHA256 of timestamp, a period and the raw body. Idempotency-Key is the stable event UUID. Receiver example for Node.js follows.

~~~js
import { createHmac, timingSafeEqual } from 'node:crypto'
export function verify(rawBody, headers, secret) {
  const ts = headers.get('x-timestamp') || ''
  const sig = headers.get('x-signature') || ''
  if (!secret || !/^\d+$/.test(ts) || Math.abs(Date.now()/1000-Number(ts))>300) return false
  if (!/^[0-9a-f]{64}$/.test(sig)) return false
  const expected=createHmac('sha256',secret).update(ts+'.').update(rawBody).digest()
  return timingSafeEqual(expected,Buffer.from(sig,'hex'))
}
~~~

After validation, compare the signed event ID with the idempotency header. Insert that ID into a unique inbox table in the same transaction as the downstream job. Return 2xx for durable acceptance and already accepted IDs. Do not trigger automatic client communication without a separately enabled rule. Inspect the Jarvis panel for response codes, attempts and recent successful API calls. The sender retries failed events with the same ID and fresh signatures. Reconcile delivery before rotating the webhook secret.
