# Provider setup and capabilities

## Meta: Facebook, Instagram, WhatsApp

Use Facebook Login for Business with `META_LOGIN_CONFIG_ID`; use a separate WhatsApp Business Login configuration in `META_WHATSAPP_CONFIG_ID`. Supply the app ID, app secret, supported Graph API version and a random webhook verification token through Supabase secrets.

Facebook Page Messenger/comments and linked professional Instagram DMs/comments use OAuth and signed webhooks. WhatsApp uses Business Login, business asset discovery and Cloud API phone numbers.

Direct WhatsApp messages use the 24-hour service window. Supported text and media replies are subject to the provider and application media limits.

Sources:
- https://developers.facebook.com/docs/facebook-login/facebook-login-for-business/
- https://developers.facebook.com/docs/whatsapp/cloud-api/reference/media/
