# Local verification

Use Node 24 and the existing Jarvis setup. Run `node scripts/verify-voice-commerce.mjs` for isolated mocks, then `npm test -- tests/corner-orb.test.ts tests/agent-calls.test.ts tests/agent-calls-db.test.ts tests/voice-mute.test.ts tests/voice-sentences.test.ts` with project dependencies and an isolated test database. Never use a production database for tests.

## Voice

Restart the dashboard and Windows helper after switching branches. Enable voice with a click, unmute, check the selected speakers, ask two questions, interrupt the second and check idle/listening. Test failed audio with browser playback blocked, and Windows with the speech pack installed. Browser playback restrictions may require user interaction. The Windows helper rebuilds its native component on restart.

## Sarvam

Every order call (and restaurant mode) uses only the ordering agent Conversatio-a91caafa-adee v4. Override with SARVAM_ORDER_APP_ID and SARVAM_ORDER_APP_VERSION. Keep the existing SARVAM_AGENT_API_KEY, SARVAM_ORG_ID, SARVAM_WORKSPACE_ID, SARVAM_CONNECTION_ID and SARVAM_AGENT_PHONE_NUMBER in the local environment. Verify the published agent accepts task, caller_for, business_name and call_kind and that its script refuses deposits, charges and binding conditions. Jarvis cannot enforce what an external voice agent says. The existing webhook requires a public HTTPS app URL. Localhost alone cannot receive Sarvam results. A connected call is not proof of a booking. Use call_results to inspect provider evidence.

## Swiggy

Runs on the JARVIS on your laptop (port 3000). Sign in at http://localhost:3000. Open http://localhost:3000/api/swiggy in that same browser, complete Swiggy consent and return to Jarvis. This exact URL is the OAuth callback. If registration is denied contact builders@swiggy.in with the exact redirect URI. Your Swiggy login is saved encrypted (Settings → Integrations shows it); pending reviews stay on the laptop's JARVIS.

Ask for discovery first. Select an address and items, request the current cart, then open the review link. Only submit for a real purchase. A two-minute single-use review is required for cash delivery and free table reservations. Missing cash options, incomplete quotes or changed details block checkout. Never repeat an ambiguous submission without checking Swiggy history. No online payment or paid booking support. Scenes is discovery only. See https://mcp.swiggy.com/builders/docs/.

## Zomato

Pending redirect authorization. Request client enablement from the maintainers at https://github.com/Zomato/mcp-server-manifest/issues with the app name, purpose, requested operations and proposed callback http://localhost:3000/api/zomato/callback. Ask whether an HTTPS callback is required. This is a proposed route only. Do not post credentials, tokens or customer data.
