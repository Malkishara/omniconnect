# OmniConnect

Multi-tenant shared inbox for Facebook Pages, Instagram Professional accounts and WhatsApp Business.

- **Live app:** https://omniconnect-nu.vercel.app
- **Proposal:** [TECHNICAL_PROPOSAL.md](TECHNICAL_PROPOSAL.md)
- **Application code:** `omniconnect-main/`

## Stack
React, TypeScript, Vite, Supabase (Auth, Postgres with RLS, Storage, Edge Functions), Meta Graph API, WhatsApp Cloud API.

## Status
**Built:** email sign-in, Facebook sign-in button (needs the provider enabled), workspaces and four roles, normalized schema with RLS, encrypted channel tokens, Facebook and Instagram authorization with long-lived token and Page selection, WhatsApp Embedded Signup (JavaScript SDK), Meta Sandbox Test Number option, signed and duplicate-safe webhooks, replies with confirmation, 24-hour check and send lock, privacy and data deletion pages.

**Not built:** WhatsApp phone number registration step, import of existing comments and threads, Realtime updates, delivery status updates, unknown-send reconciliation screen, data deletion callback.

**Not verified:** live Meta login, WhatsApp Embedded Signup, the sandbox number, messaging and webhooks. These need a configured Meta app.

## Local setup
Requires Node.js and a Supabase project. Run inside `omniconnect-main/`.

1. `npm ci`
2. Create `.env.local` from `.env.example`.
3. `npm run dev`

## Environment variables
Never commit real values.

Frontend (`.env.local` and hosting settings):

| Name | Purpose |
|---|---|
| VITE_SUPABASE_URL | Project URL |
| VITE_SUPABASE_PUBLISHABLE_KEY | Public client key |
| VITE_META_APP_ID | Meta app id (public), for Embedded Signup |
| VITE_META_GRAPH_VERSION | Graph API version for the JavaScript SDK |
| VITE_META_WHATSAPP_CONFIG_ID | Embedded Signup configuration id |

Edge Function secrets (`supabase/.env`, ignored by Git):

| Name | Purpose |
|---|---|
| APP_URL | Full live app URL |
| APP_ORIGIN | Live origin without trailing slash |
| META_APP_ID | Meta app id |
| META_APP_SECRET | Meta app secret |
| META_GRAPH_VERSION | Graph API version |
| META_LOGIN_CONFIG_ID | Facebook Login for Business configuration |
| META_VERIFY_TOKEN | Random webhook verify string |
| TOKEN_ENCRYPTION_KEY | 32 random bytes, base64 |
| WHATSAPP_TEST_TOKEN | Access token for the Meta test number (optional) |
| WHATSAPP_TEST_PHONE_NUMBER_ID | Test phone number id (optional) |
| WHATSAPP_TEST_WABA_ID | Test WhatsApp Business Account id (optional) |

Supabase supplies its own URL and service key to functions.

Generate a key: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`

## Database and functions
```
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push --linked
npx supabase secrets set --env-file supabase/.env
npx supabase functions deploy social oauth-callback meta-webhook --use-api
```

## Frontend deployment (Vercel)
Root Directory `omniconnect-main`, preset Vite, add the `VITE_` variables listed above, then redeploy.

## Supabase Auth
Set Site URL and Redirect URLs to the live app URL. For Facebook sign-in, enable the Facebook provider and add `https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback` in Meta.

## Meta configuration
1. OAuth redirect URI: `https://YOUR_PROJECT_REF.supabase.co/functions/v1/oauth-callback`
2. Webhook URL: `https://YOUR_PROJECT_REF.supabase.co/functions/v1/meta-webhook` with your verify token
3. Subscribe to Page `feed` and `messages`, Instagram `comments` and `messages`, WhatsApp `messages`
4. Privacy URL `/privacy.html`, data deletion URL `/data-deletion.html`
5. For Embedded Signup, enable login with the JavaScript SDK, allow the live domain, and create a WhatsApp Embedded Signup configuration
6. Add test assets and publish the app to receive live webhooks

## Tests
`npm run check` runs the build, tests and Edge Function type check.