# OmniConnect: Technical Proposal

**Status key:** **Built** = in the code. **Planned** = not yet built. Automated checks pass (build, 40 tests, Edge Function type check). Database migrations and Edge Functions have been deployed. **Meta login, messaging and webhooks have not been verified end to end** unless the README says otherwise.

**Scope note:** this prototype builds on a provided OmniConnect codebase, which was reduced to Meta channels, given a normalized schema and hardened.

## 1. System architecture and data flow

```mermaid
flowchart LR
  U[User] --> W[React 19 + TypeScript SPA]
  W -->|email or Facebook sign-in| A[Supabase Auth]
  W -->|user JWT, reads under RLS| DB[(Postgres)]
  W -->|RPC app_action| DB
  W -->|user JWT| S[Edge Function: social]
  W -->|Embedded Signup, JavaScript SDK| M
  M[Meta Graph and WhatsApp Cloud API]
  S -->|encrypted token decrypted in memory| M
  M -->|authorization redirect| O[Edge Function: oauth-callback]
  M -->|signed webhook| H[Edge Function: meta-webhook]
  O --> DB
  S --> DB
  H -->|ingest_message| DB
  H --> B[(Private media bucket)]
  W -->|signed or RLS-checked access| B
```

- **Inbound:** Meta posts to `meta-webhook`; the signature is verified; events are normalized and written atomically by `ingest_message`; the inbox polls every 10 seconds while visible.
- **Outbound:** the user confirms a reply; `social` checks session, role, assignment, account status and the 24-hour window, claims a send operation, calls Meta, then stores the result.
- **Trust boundary:** the browser holds only the Supabase URL, publishable key and user session. App secret, verify token, encryption key and provider tokens stay server-side.
- All three functions set `verify_jwt = false`. `social` validates the user token and membership itself; `meta-webhook` validates the HMAC signature; `oauth-callback` requires a stored single-use state.
- **Planned:** Supabase Realtime instead of polling; a queue between webhook receipt and processing.

## 2. OAuth and channel integration

Application sign-in (Supabase Auth: email/password, Continue with Facebook) is separate from channel authorization. Signing in grants no Page access.

### 2.1 Facebook Page connection (Built)

```mermaid
sequenceDiagram
  actor Admin
  participant App
  participant S as social
  participant Meta
  participant C as oauth-callback
  participant DB
  Admin->>App: Connect with Facebook
  App->>S: startOAuth with user JWT
  S->>DB: store hashed state, user, workspace, 10 min expiry
  S-->>App: dialog URL with config_id
  App->>Meta: official consent dialog
  Meta->>C: code and state
  C->>DB: delete state if unexpired (single use)
  C->>DB: confirm user is still admin
  C->>Meta: exchange code, then fb_exchange_token
  C->>DB: encrypted long-lived token in pending_connections
  C-->>App: redirect with pending id
  App->>S: listPendingPages
  S->>S: same user, same workspace, admin
  S->>Meta: GET /me/accounts
  S-->>App: Page ids and names, no tokens
  Admin->>App: select Pages
  App->>S: confirmPages
  S->>Meta: subscribe each Page to webhooks
  S->>DB: encrypt and store Page token
  S->>DB: delete pending record
```

The pending record can only be read by the signed-in user who started the flow, which blocks an attacker from linking a victim's Pages through a forwarded authorization link.

### 2.2 Instagram discovery (Built)

```mermaid
sequenceDiagram
  participant S as social
  participant Meta
  participant DB
  S->>Meta: GET /me/accounts with instagram_business_account
  Meta-->>S: Pages and linked professional accounts
  S->>S: keep only Pages with a linked account
  Note over S: Admin confirms the selection
  S->>Meta: subscribe the linked Page
  S->>DB: Instagram id, plus encrypted Page token and page_id
```

Comment replies use `/{comment-id}/replies`. Direct messages use `/{page-id}/messages`.

### 2.3 WhatsApp onboarding

**Built, not yet tested against Meta:** Embedded Signup through the Facebook JavaScript SDK, and a clearly labelled **Meta Sandbox Test Number** option.

```mermaid
sequenceDiagram
  actor Admin
  participant App
  participant SDK as Facebook JS SDK
  participant S as social
  participant Meta
  participant DB
  App->>S: startWhatsAppSignup with user JWT
  S->>DB: store hashed state, user, workspace, 10 min expiry
  S-->>App: state
  Admin->>App: Connect with WhatsApp
  App->>SDK: FB.login(config_id, response_type code)
  SDK-->>App: WA_EMBEDDED_SIGNUP waba_id, phone_number_id
  SDK-->>App: short-lived code
  App->>S: completeWhatsAppSignup code, ids, state
  S->>DB: delete matching unexpired state (single use)
  S->>Meta: exchange code immediately
  S->>Meta: verify phone number belongs to WABA
  S->>Meta: subscribe app to WABA
  S->>DB: encrypted token and account
  alt cancel, error, expired state or failed validation
    S-->>App: clear error, nothing marked connected
    App->>Admin: restart signup
  end
```

The browser accepts signup messages only from HTTPS `facebook.com` origins. Only administrators can start or complete signup.

**Sandbox option:** test credentials stay in function secrets. The server checks the number against Graph API, refuses it if another workspace holds it, subscribes the app and stores the token encrypted. No dialogs or messages are simulated.

**Known gaps:** there is no phone number registration step, which new numbers need before messaging. If the popup closes without Meta sending a cancel event, the page must be reloaded. Any workspace administrator can claim the sandbox number first; production should limit it to approved workspaces.

### 2.4 Token lifecycle and failure recovery

| Stage | Behaviour |
|---|---|
| OAuth state | Random, stored hashed, expires in 10 minutes, single use; a cancelled redirect flow deletes it |
| User token | Exchanged for long-lived token; held encrypted for at most 10 minutes |
| Page token | Encrypted with AES-256-GCM; can still be revoked by Meta, password change or role removal |
| Cancel or denial | Redirect with a message; no account created |
| Disconnect | Credential deleted; conversation history kept |
| Expired or revoked | Calls fail with an error; admin reconnects. **Planned:** automatic status change, expiry monitoring and alerts |
| Partial connection | Each account is marked connected only after its credential is saved; retrying is safe because saves are upserts |

## 3. Database schema and security

```mermaid
erDiagram
  workspaces ||--o{ workspace_members : has
  workspaces ||--o{ connected_accounts : owns
  connected_accounts ||--o| channel_credentials : secures
  connected_accounts ||--o{ conversations : receives
  conversations ||--o{ messages : contains
  connected_accounts ||--o{ webhook_events : logs
  conversations ||--o{ notes : has
  conversations ||--o{ send_operations : guards
  conversations ||--o{ notifications : raises
  workspaces ||--o{ saved_replies : has
  workspaces ||--o{ audit_logs : records
```

Also: `oauth_states` and `pending_connections` (short-lived, server only).

Composite foreign keys stop a conversation or message from referencing another workspace's account. `messages` enforces `UNIQUE (account_id, external_message_id)`.

### Row Level Security
RLS is enabled on every public table. Browser users have read grants only; writes go through the checked `app_action` function or Edge Functions.

| Capability | Admin | Marketing | Support Agent | Analyst |
|---|---|---|---|---|
| Read conversations and messages | All | All | Assigned only | All, read-only |
| Reply | Yes | Yes | Assigned only | No |
| Assign conversations | Yes | Yes | No | No |
| Saved replies | Manage | Manage | Read | Read |
| Manage members and channels | Yes | No | No | No |
| Audit logs | Yes | No | No | No |

All reads are scoped to workspace membership. The media bucket is private and applies the same conversation check.

### Secret isolation
- `channel_credentials`, `pending_connections`, `oauth_states`, `send_operations` and `webhook_events` have no `anon` or `authenticated` access.
- Tokens use AES-256-GCM with a random IV and additional data binding each value to its workspace, record and field.
- The key is an Edge Function secret, separate from the database. The service role is used only inside functions.
- **Planned:** key versioning and rotation, managed key service.

## 4. Webhooks and reliability

1. **Verification:** GET returns `hub.challenge` only when the verify token matches.
2. **Authenticity:** POST body is read as text; HMAC-SHA256 with the app secret is compared with `x-hub-signature-256` through Web Crypto verification before JSON parsing. Failures return 401. Bodies over 2 MB are rejected.
3. **Idempotency:** `webhook_events` is unique on account and provider event id. `ingest_message` takes a transaction advisory lock and relies on the unique message constraint, so retries create no duplicates. A failed run returns 500 so Meta retries; completed messages are skipped.
4. **Filtering:** Facebook feed events are accepted only for comments, so reactions cannot overwrite text. Echoes and the account's own comments are ignored.
5. **24-hour window:** the server allows a free-form direct reply only within 24 hours of the last inbound message. Comment replies are not subject to this check. **Planned:** approved WhatsApp templates and a window indicator in the composer.

### Ambiguous sends

```mermaid
stateDiagram-v2
  [*] --> sending: claim operation_id
  sending --> sent: provider confirms id
  sending --> failed: definite rejection
  sending --> unknown: timeout, 5xx or unclear result
  unknown --> [*]: manual check on the platform
```

- A confirmation dialog creates one `operation_id`, reused for retries from that dialog. A repeated id returns the stored status without sending.
- A partial unique index allows one `sending` or `unknown` operation per conversation. `unknown` is never retried automatically.

**Known gaps:** closing and reopening the dialog creates a new id, so if a successful response was lost, a user could send again. A function crash can leave an operation in `sending`, and there is no screen to resolve `unknown`; an operator must reconcile it. Planned: keep the id with the draft until the result is confirmed, add reconciliation and stale-operation handling, handle rate limits with backoff, process delivery status webhooks, import existing comments and threads, and use the linked Page endpoint for Instagram oversized-attachment notices.

## 5. Compliance and Meta review plan

| Area | Permissions |
|---|---|
| Pages and comments | pages_show_list, pages_read_engagement, pages_read_user_content, pages_manage_engagement, pages_manage_metadata, pages_manage_posts only if publishing is added |
| Messenger | pages_messaging |
| Instagram | instagram_basic, instagram_manage_comments, instagram_manage_messages |
| WhatsApp | whatsapp_business_management, whatsapp_business_messaging |
| Business assets | business_management |

The brief names `pages_manage_messages`; Messenger access is requested through `pages_messaging`. Request only what a demonstrated feature needs.

1. **Preparation:** publish privacy policy and data deletion pages (Built), app icon, contact email and use-case descriptions.
2. **Business Verification:** submit legal business name, address, phone, domain and supporting documents.
3. **App Review:** for each permission, provide a screencast showing real consent and use, reviewer steps and test credentials. Apply for Advanced Access.
4. **WhatsApp Tech Provider:** verify the business, pass App Review for the WhatsApp permissions, complete Tech Provider enrolment and any access verification, accept platform terms, then onboard customers through Embedded Signup. Define template approval and customer billing.
5. **Data deletion:** currently an instructions page with email requests. Planned callback: verify Meta's `signed_request` with the app secret, queue deletion of the person's data, return a status URL and confirmation code, and log completion.
6. **Privacy operations:** retention periods, access and deletion handling, incident response and a subprocessor list. Legal review is required before production.

## 6. Three-month roadmap to Firebase

Target: React 19, Firebase Auth, Firestore, Cloud Functions v2 (Node 22), Secret Manager.

| Current | Target |
|---|---|
| Supabase Auth | Firebase Auth, importing users where password hash import is supported, keeping an id map |
| Postgres tables | `workspaces/{wid}/...` collections |
| RLS | Security Rules with emulator tests for every role |
| Unique message constraint | Deterministic document id from account and external id, created in a transaction |
| One active send index | Per-conversation lock document in a transaction |
| Edge Functions | Cloud Functions v2; webhook acknowledges after enqueueing to Cloud Tasks |
| Function secrets and encrypted tokens | Secret Manager for app secrets; Cloud KMS envelope encryption for tenant tokens in a server-only collection |
| Polling, Storage | Firestore listeners, Cloud Storage with rules |

| Month | Work | Exit criteria |
|---|---|---|
| 1 | Close prototype gaps (live Meta testing, number registration, sync, reconciliation), start App Review, set up environments, data model, Auth, Rules, CI | Cross-tenant tests pass in emulators |
| 2 | Port OAuth, webhooks, send logic and media; queues, monitoring; backfill scripts | Contract, replay and timeout tests pass in staging |
| 3 | Backfill, reconcile counts, shadow-process webhooks without sending, move tenants in stages | No missing or duplicate messages; rollback rehearsed |

Only one system may send for a tenant at any time. Rollback switches webhook routing and write ownership back, then replays stored events. Keep the old database read-only until sign-off.