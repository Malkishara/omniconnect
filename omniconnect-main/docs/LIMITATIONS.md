# Current limits and remaining work

- Remote Supabase schema/functions and Cloudflare Pages publication are not yet verified.
- No existing production records/users were migrated. Old remote hosting/data were not deleted.
- Live Meta OAuth, webhook delivery and social sends require developer-app settings and end-to-end tests. These are implemented paths, not verified connections.
- Every foreground collection refresh is read-only at 10-second intervals. Hidden tabs skip refreshes. Identical ingested provider messages do not write records. Authentication/token refreshes and deliberate actions can still write; detecting remote changes still consumes API/database reads.
- Media policies are checked in the UI, Edge Function and Storage bucket. Provider limits below 30 MB win. Oversized native-platform media cannot be prevented at the sender's app; the backend records a blocked attachment and attempts a one-time explanatory response.
- Audience filters operate on loaded conversations and only supported public counts; missing values are not treated as zero. Count refresh scheduling is not implemented.
- If a send's outcome is unknown or processing is interrupted, sending stays locked. An administrator must reconcile against the source platform and release the operation through an audited support procedure; there is no automatic resend.
- Automatic retention/deletion, media cleanup, distributed rate limits, comprehensive analytics and full historical import need a separate production-readiness pass.
