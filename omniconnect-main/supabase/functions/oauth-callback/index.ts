import {
  db,
  env,
  checked,
  saveAccount,
  digest,
  callbackUrl,
  graph,
  provider,
} from '../_shared/core.ts';
Deno.serve(async (req) => {
  try {
    const url = new URL(req.url),
      state = url.searchParams.get('state'),
      code = url.searchParams.get('code');
    if (!state || !code) throw new Error('Authorization was cancelled or incomplete.');
    const pending = checked(
      await db
        .from('oauth_states')
        .delete()
        .eq('id', await digest(state))
        .gt('expires_at', new Date().toISOString())
        .select()
        .single(),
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
    {
      const tokenUrl = new URL(graph('oauth/access_token'));
      tokenUrl.search = new URLSearchParams({
        client_id: env('META_APP_ID'),
        client_secret: env('META_APP_SECRET'),
        redirect_uri: callbackUrl(),
        code,
      }).toString();
      const response = await fetch(tokenUrl);
      const token = await response.json();
      if (!response.ok || !token.access_token)
        throw new Error('Meta authorization failed. Check your Business Login configuration.');
      let connected = 0;
      if (pending.platform === 'whatsapp') {
        // The Business Login configuration grants access to the chosen business assets.
        const businesses = await provider(
          graph('me/businesses?fields=id&limit=100'),
          token.access_token,
        );
        for (const business of businesses.data || []) {
          const accounts = await provider(
            graph(`${business.id}/owned_whatsapp_business_accounts?fields=id,name&limit=100`),
            token.access_token,
          );
          for (const account of accounts.data || []) {
            const phones = await provider(
              graph(
                `${account.id}/phone_numbers?fields=id,verified_name,display_phone_number&limit=100`,
              ),
              token.access_token,
            );
            for (const phone of phones.data || []) {
              await provider(graph(account.id + '/subscribed_apps'), token.access_token, {
                method: 'POST',
                body: '{}',
              });
              await saveAccount(
                pending.workspace_id,
                'whatsapp',
                phone.id,
                phone.verified_name || phone.display_phone_number,
                { access_token: token.access_token, waba_id: account.id },
              );
              connected++;
            }
          }
        }
      } else {
        const pages = await provider(
          graph(
            'me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&limit=100',
          ),
          token.access_token,
        );
        for (const page of pages.data || []) {
          const ig = page.instagram_business_account;
          if (pending.platform === 'instagram' && !ig) continue;
          await provider(graph(page.id + '/subscribed_apps'), page.access_token, {
            method: 'POST',
            body: JSON.stringify({ subscribed_fields: 'messages,messaging_postbacks,feed' }),
          });
          const externalId = pending.platform === 'instagram' ? ig.id : page.id;
          await saveAccount(
            pending.workspace_id,
            pending.platform,
            externalId,
            pending.platform === 'instagram' ? ig.username : page.name,
            { access_token: page.access_token, page_id: page.id },
          );
          connected++;
        }
      }
      if (!connected)
        throw new Error(
          'No eligible assets were authorized. Check business ownership and requested permissions.',
        );
    }
    return Response.redirect(env('APP_URL').replace(/#.*$/, '') + '#/accounts?connected=1', 303);
  } catch (e) {
    return new Response(
      'Connection could not be completed: ' +
        (e instanceof Error ? e.message : 'Unknown error') +
        '. Return to Connected Accounts and try again.',
      { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
    );
  }
});
