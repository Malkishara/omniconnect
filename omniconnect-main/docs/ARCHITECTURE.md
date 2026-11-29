# Architecture

GitHub stores the source and publishes the static Vite app. Supabase provides authentication, PostgreSQL, private media storage and Deno Edge Functions.

`workspaces` and `workspace_members` define tenancy. Connected accounts, conversations, messages, notes, saved replies, notifications and audit logs are stored in dedicated relational tables. Composite foreign keys keep account, conversation and message relationships inside one workspace. Authenticated clients have SELECT access only through RLS; intentional workspace edits use `app_action`, which validates roles and allowed fields. Agents can read assigned conversations, their messages and notes, plus the accounts in those conversations. Analysts are read-only.

`channel_credentials`, `oauth_states`, `pending_connections`, `send_operations` and `webhook_events` have RLS enabled and no anonymous/authenticated grants. Only server functions access them. Each provider credential value is AES-GCM encrypted with an independently generated IV before persistence. OAuth states are hashed, expire after ten minutes and are consumed atomically before exchange. Facebook and Instagram authorizations remain encrypted in `pending_connections` for ten minutes while an admin selects Pages.

`ingest_message` serializes ingestion, enforces unique provider message IDs per account, creates notifications for new inbound messages and preserves assignment/priority/status. Repeated identical events produce no insert/update. Explicit user mutations generate audit events. Replies use a unique operation ID and one active send per conversation; ambiguous provider results are locked against accidental duplicates.

UI reads run every ten seconds while visible. Meta delivers signed webhooks independently of browser visibility. Media paths include workspace/conversation and signed read URLs expire. Supabase sessions refresh through its browser SDK; no Next.js SSR middleware is used.
