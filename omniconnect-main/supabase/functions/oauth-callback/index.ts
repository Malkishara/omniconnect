import {
  db,
  env,
  checked,
  saveAccount,
  savePendingConnection,
  digest,
  callbackUrl,
  graph,
  provider,
} from '../_shared/core.ts';

function redirectToAccounts(query: Record<string, string>) {
  const target = new URL(env('APP_URL'));
  target.hash = `/accounts?${new URLSearchParams(query)}`;
  return Response.redirect(target.href, 303);
}

async function exchangeCode(code: string) {
  const tokenUrl = new URL(graph('oauth/access_token'));
  tokenUrl.search = new URLSearchParams({
    client_id: env('META_APP_ID'),
    client_secret: env('META_APP_SECRET'),
    redirect_uri: callbackUrl(),
    code,
  }).toString();
  const response = await fetch(tokenUrl),
    token = await response.json();
  if (!response.ok || !token.access_token)
    throw new Error('Meta authorization failed. Check your Business Login configuration.');
  return token.access_token as string;
}

async function exchangeLongLivedToken(shortLivedToken: string) {
  const tokenUrl = new URL(graph('oauth/access_token'));
  tokenUrl.search = new URLSearchParams({
    grant_type: 'fb_exchange_token',
    client_id: env('META_APP_ID'),
    client_secret: env('META_APP_SECRET'),
    fb_exchange_token: shortLivedToken,
  }).toString();
  const response = await fetch(tokenUrl),
    token = await response.json();
  if (!response.ok || !token.access_token)
    throw new Error('Meta could not provide a long-lived authorization token.');
  return token.access_token as string;
}

Deno.serve(async (req) => {
  try {
    const url = new URL(req.url),
      state = url.searchParams.get('state'),
      code = url.searchParams.get('code'),
      providerError = url.searchParams.get('error');
    if (providerError || !code) {
      if (state)
        checked(await db.from('oauth_states').delete().eq('id', await digest(state)));
      return redirectToAccounts({ oauth: 'cancelled' });
    }
    if (!state) return redirectToAccounts({ oauth: 'error' });
    const pending = checked(
      await db
        .from('oauth_states')
        .delete()
        .eq('id', await digest(state))
        .gt('expires_at', new Date().toISOString())
        .select()
        .maybeSingle(),
    );
    if (!pending) throw new Error('Authorization expired. Start again.');
    const m = checked(
      await db
        .from('workspace_members')
        .select('role')
        .eq('workspace_id', pending.workspace_id)
        .eq('user_id', pending.user_id)
        .single(),
    );
    if (m?.role !== 'admin') throw new Error('Administrator access required');

    const accessToken = await exchangeCode(code);
    if (pending.platform === 'facebook' || pending.platform === 'instagram') {
      const longLivedToken = await exchangeLongLivedToken(accessToken),
        pendingId = await savePendingConnection(
          pending.workspace_id,
          pending.user_id,
          pending.platform,
          longLivedToken,
        );
      return redirectToAccounts({ pending: pendingId });
    }

    const businesses = await provider(graph('me/businesses?fields=id&limit=100'), accessToken);
    let connected = 0;
    for (const business of businesses.data || []) {
      const accounts = await provider(
        graph(`${business.id}/owned_whatsapp_business_accounts?fields=id,name&limit=100`),
        accessToken,
      );
      for (const account of accounts.data || []) {
        const phones = await provider(
          graph(
            `${account.id}/phone_numbers?fields=id,verified_name,display_phone_number&limit=100`,
          ),
          accessToken,
        );
        for (const phone of phones.data || []) {
          await provider(graph(account.id + '/subscribed_apps'), accessToken, {
            method: 'POST',
            body: '{}',
          });
          await saveAccount(
            pending.workspace_id,
            'whatsapp',
            phone.id,
            phone.verified_name || phone.display_phone_number,
            { access_token: accessToken, waba_id: account.id },
          );
          connected++;
        }
      }
    }
    if (!connected)
      throw new Error(
        'No eligible WhatsApp assets were authorized. Check business ownership and requested permissions.',
      );
    return redirectToAccounts({ connected: '1' });
  } catch {
    try {
      return redirectToAccounts({ oauth: 'error' });
    } catch {
      return new Response('Account authorization could not be completed.', { status: 500 });
    }
  }
});
