import {
  db,
  env,
  checked,
  savePendingConnection,
  digest,
  callbackUrl,
  graph,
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
    if (pending.platform !== 'facebook' && pending.platform !== 'instagram')
      throw new Error('Unsupported channel authorization.');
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
    const longLivedToken = await exchangeLongLivedToken(accessToken),
      pendingId = await savePendingConnection(
        pending.workspace_id,
        pending.user_id,
        pending.platform,
        longLivedToken,
      );
    return redirectToAccounts({ pending: pendingId });
  } catch {
    try {
      return redirectToAccounts({ oauth: 'error' });
    } catch {
      return new Response('Account authorization could not be completed.', { status: 500 });
    }
  }
});
