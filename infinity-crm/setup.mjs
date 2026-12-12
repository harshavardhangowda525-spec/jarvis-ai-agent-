import { randomBytes, randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import * as push from "web-push";
const secret = () => randomBytes(32).toString("base64url"),
  keys = push.generateVAPIDKeys();
writeFileSync(
  ".env.local",
  `LOCAL_ONLY=true
LOCAL_PASSWORD=${secret()}
SESSION_SECRET=${secret()}
INFINITY_CRM_SERVICE_ID=${randomUUID()}
INFINITY_CRM_WEBHOOK_SECRET=${secret()}
CRON_SECRET=${secret()}
VAPID_PUBLIC_KEY=${keys.publicKey}
VAPID_PRIVATE_KEY=${keys.privateKey}
`,
  { mode: 0o600, flag: "wx" },
);
console.log(
  "Local credentials generated in .env.local. Sign in using LOCAL_PASSWORD on loopback only.",
);
