# OmniConnect

OmniConnect is a multi-tenant inbox for Facebook, Instagram and WhatsApp, built with React 19, TypeScript, Vite and Supabase.

## Local development

```sh
npm ci
cp .env.example .env.local
npm run dev
npm run check
```

Use placeholder values only for local configuration unless you intentionally configure a local deployment. Provider secrets belong only in Supabase Edge Function secrets.

## Structure

- `src/`: React application and Supabase sessions.
- `supabase/migrations/`: PostgreSQL schema, RPCs and RLS.
- `supabase/functions/`: authenticated server actions, Meta OAuth, webhooks and replies.
- `tests/`: database, workspace, media and webhook tests.
- `.github/workflows/ci.yml`: build and test checks.

See [deployment](docs/DEPLOYMENT.md) and [provider setup](docs/PROVIDERS.md).
