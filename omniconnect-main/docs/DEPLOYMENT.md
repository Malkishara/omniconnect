# Deployment: GitHub + Supabase + Cloudflare

GitHub stores and verifies the code. Cloudflare Pages hosts the React/Vite frontend. Supabase provides Auth, PostgreSQL, Storage and Edge Functions.

## GitHub verification

The `Verify OmniConnect` Action runs `npm ci` and `npm run check` on pull requests, pushes to main and manual runs. It saves the verified `dist` output as `omniconnect-frontend`. It does not publish to GitHub Pages or deploy the backend.

When changing dependencies, run `npm install` and commit both `package.json` and `package-lock.json`. Verify with `npm ci` before pushing. Never fix a stale lockfile by skipping `npm ci` in CI.

## Cloudflare Pages

1. In Cloudflare, create or connect a Pages project using Git integration. Select `main` as the production branch after the Supabase migration PR passes checks and is merged.
2. Set the repository root as the root directory, build command `npm run build`, and output directory `dist`. Use Node 22 (`NODE_VERSION=22`).
3. Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_META_APP_ID`, `VITE_META_GRAPH_VERSION` and `VITE_META_WHATSAPP_CONFIG_ID` from `.env.example` in the production and preview build environments. These are public configuration; never add service-role or provider secrets to Vite variables.
4. Cloudflare builds pushes to the configured branch. GitHub checks and Cloudflare builds are separate: require the GitHub `verify` check before merging. Only enable production traffic after backend and live integration checks pass.
5. Record the actual HTTPS Pages/custom domain. No domain is assumed to exist. Set Supabase Auth Site URL/redirect allowlist and the Edge Function `APP_URL`/`APP_ORIGIN` to this domain. `APP_ORIGIN` must contain only scheme and host, without a trailing slash. Use a separately configured backend for previews needing different origins.
6. Check Cloudflare deployment logs and open the deployed app on mobile and desktop. Hash routing supports direct navigation on static hosting.

Official setup: https://developers.cloudflare.com/pages/get-started/git-integration/
Build settings: https://developers.cloudflare.com/pages/configuration/build-configuration/

## Supabase backend

1. Apply unapplied migrations in `supabase/migrations/` in order. The normalized schema migration is already deployed; apply the pending-connections follow-up migration to existing installations rather than replaying the schema migration.
2. Deploy `social`, `oauth-callback`, and `meta-webhook`. `verify_jwt=false` is intentional: `social` independently validates the bearer session with `auth.getUser` and workspace membership; callbacks verify single-use OAuth state; webhooks verify the raw-body HMAC. Never remove these checks.
3. Configure secrets listed in `supabase/.env.example`, replacing placeholder URLs. Generate `TOKEN_ENCRYPTION_KEY` as 32 random bytes encoded in base64 or 64 hexadecimal characters. Supabase supplies its internal URL and service role key. Privileged keys belong only on the server.
4. Enable email/password authentication and production SMTP.
5. Configure the Meta OAuth callback as `<SUPABASE_PROJECT_URL>/functions/v1/oauth-callback`. Configure the Meta webhook callback as `<SUPABASE_PROJECT_URL>/functions/v1/meta-webhook` and a deployment-specific verify token.
6. Verify RLS and private media access, then create a real test workspace. Test sign-in/recovery, inbound events, replies, duplicate delivery, role isolation and foreground refresh before client handover.

No Prisma or Next.js middleware is required for this Vite + Supabase SDK app. Database migration via the Supabase CLI requires authorized access and database credentials.

## Existing data and release status

No remote records, users or hosting are moved or deleted by this code change. If historical records are required, plan and test a separate import. Users need Supabase accounts and social channels must be authorized through the app. Never import provider tokens into public tables.

CI success verifies the repository, not a live Supabase deployment, Cloudflare account configuration or social-provider approval. Record each live validation separately before production handover.
