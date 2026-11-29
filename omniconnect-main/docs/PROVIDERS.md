# Provider setup and capabilities

## Meta: Facebook, Instagram, WhatsApp

Use Facebook Login for Business with `META_LOGIN_CONFIG_ID` for Facebook and Instagram channel authorization. WhatsApp onboarding uses Meta Embedded Signup, configured with the public `VITE_META_APP_ID`, `VITE_META_GRAPH_VERSION` and `VITE_META_WHATSAPP_CONFIG_ID` values. The Edge Function validates a one-use state, exchanges the short-lived signup code, verifies the phone under its WABA, subscribes the app and encrypts the saved token. Keep `META_APP_SECRET`, `TOKEN_ENCRYPTION_KEY` and the optional `WHATSAPP_TEST_TOKEN` in Supabase secrets only.

The optional admin-only sandbox connection requires `WHATSAPP_TEST_TOKEN`, `WHATSAPP_TEST_PHONE_NUMBER_ID` and `WHATSAPP_TEST_WABA_ID` in the Edge Function environment. It verifies the number with Graph and refuses a number already used by another workspace.

Facebook Page Messenger/comments and linked professional Instagram DMs/comments use OAuth and signed webhooks. WhatsApp uses Business Login, business asset discovery and Cloud API phone numbers.

OmniConnect's "Continue with Facebook" button is for app sign-in only. Connecting Facebook or Instagram channels is a separate admin-only flow. After Meta authorization, admins select which Pages to connect; the temporary encrypted authorization expires after 10 minutes.

Direct WhatsApp messages use the 24-hour service window. Supported text and media replies are subject to the provider and application media limits.

Sources:
- https://developers.facebook.com/docs/facebook-login/facebook-login-for-business/
- https://developers.facebook.com/docs/whatsapp/cloud-api/reference/media/
