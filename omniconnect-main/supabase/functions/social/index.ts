import { replyWindow } from '../_shared/security.ts';
import {
  db,
  env,
  json,
  cors,
  checked,
  member,
  record,
  credential,
  saveAccount,
  ingest,
  graph,
  provider,
  ProviderError,
  digest,
  canAccess,
  callbackUrl,
  loadPendingConnection,
} from '../_shared/core.ts';
import { validateMedia } from '../_shared/media.ts';
import { replayStoredOperation, socialMessagePath } from '../_shared/send-operations.ts';
import { findWhatsAppPhoneNumber } from '../_shared/whatsapp.ts';
type MetaPage = {
  id: string;
  name: string;
  access_token?: string;
  instagram_business_account?: { id: string; username?: string };
};
async function authorizedPages(accessToken: string, platform: 'facebook' | 'instagram') {
  const result = await provider(
    graph('me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&limit=100'),
    accessToken,
  );
  return ((result.data || []) as MetaPage[]).filter(
    (page) => platform !== 'instagram' || !!page.instagram_business_account,
  );
}
function validMetaId(value: unknown): value is string {
  return typeof value === 'string' && /^\d{1,32}$/.test(value);
}
async function verifyWhatsAppPhone(
  wabaId: string,
  phoneNumberId: string,
  accessToken: string,
) {
  const result = await provider(
    graph(`${wabaId}/phone_numbers?fields=id,verified_name,display_phone_number&limit=100`),
    accessToken,
  );
  const phone = findWhatsAppPhoneNumber(result.data, phoneNumberId);
  if (!phone) throw new Error('The selected phone number does not belong to this WhatsApp Business Account.');
  return phone;
}
async function subscribeWhatsApp(wabaId: string, accessToken: string) {
  await provider(graph(`${wabaId}/subscribed_apps`), accessToken, {
    method: 'POST',
    body: '{}',
  });
}
async function exchangeWhatsAppSignupCode(code: string) {
  const url = new URL(graph('oauth/access_token'));
  url.search = new URLSearchParams({
    client_id: env('META_APP_ID'),
    client_secret: env('META_APP_SECRET'),
    code,
  }).toString();
  const response = await fetch(url),
    result = await response.json();
  if (!response.ok || typeof result.access_token !== 'string')
    throw new Error('Meta could not exchange the WhatsApp signup code.');
  return result.access_token as string;
}
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const p = await req.json(),
      wid = p.workspaceId;
    if (typeof wid !== 'string') throw new Error('Select a workspace');
    const m = await member(req, wid);
    const action = p.action;
    if (
      [
        'startOAuth',
        'startWhatsAppSignup',
        'completeWhatsAppSignup',
        'connectWhatsAppTestNumber',
        'disconnectAccount',
        'listPendingPages',
        'confirmPages',
      ].includes(action) &&
      m.role !== 'admin'
    )
      throw new Error('Administrator access required');
    if (action === 'startWhatsAppSignup') {
      const state = crypto.randomUUID() + crypto.randomUUID();
      checked(
        await db.from('oauth_states').insert({
          id: await digest(state),
          workspace_id: wid,
          user_id: m.user_id,
          platform: 'whatsapp',
          verifier: crypto.randomUUID() + crypto.randomUUID(),
          expires_at: new Date(Date.now() + 600000).toISOString(),
        }),
      );
      return json({ state });
    }
    if (action === 'startOAuth') {
      const platform = p.platform;
      if (!['facebook', 'instagram'].includes(platform))
        throw new Error('Unsupported platform');
      const state = crypto.randomUUID() + crypto.randomUUID(),
        verifier = crypto.randomUUID() + crypto.randomUUID();
      const url = new URL(`https://www.facebook.com/${env('META_GRAPH_VERSION')}/dialog/oauth`);
      url.search = new URLSearchParams({
        client_id: env('META_APP_ID'),
        config_id: env('META_LOGIN_CONFIG_ID'),
        redirect_uri: callbackUrl(),
        response_type: 'code',
        state,
      }).toString();
      checked(
        await db
          .from('oauth_states')
          .insert({
            id: await digest(state),
            workspace_id: wid,
            user_id: m.user_id,
            platform,
            verifier,
            expires_at: new Date(Date.now() + 600000).toISOString(),
          }),
      );
      return json({ url: url.href });
    }
    if (action === 'completeWhatsAppSignup') {
      if (
        typeof p.state !== 'string' ||
        !/^[0-9a-f-]{72}$/i.test(p.state) ||
        typeof p.code !== 'string' ||
        !p.code.length ||
        p.code.length > 4096 ||
        !validMetaId(p.phone_number_id) ||
        !validMetaId(p.waba_id)
      )
        throw new Error('Invalid WhatsApp signup response');
      const state = checked(
        await db
          .from('oauth_states')
          .delete()
          .eq('id', await digest(p.state))
          .eq('workspace_id', wid)
          .eq('user_id', m.user_id)
          .eq('platform', 'whatsapp')
          .gt('expires_at', new Date().toISOString())
          .select('id')
          .maybeSingle(),
      );
      if (!state) throw new Error('WhatsApp signup state expired or was already used. Start again.');
      const accessToken = await exchangeWhatsAppSignupCode(p.code);
      const phone = await verifyWhatsAppPhone(p.waba_id, p.phone_number_id, accessToken);
      await subscribeWhatsApp(p.waba_id, accessToken);
      const accountId = await saveAccount(
        wid,
        'whatsapp',
        phone.id,
        phone.verified_name || phone.display_phone_number || 'WhatsApp Business',
        { access_token: accessToken, waba_id: p.waba_id },
      );
      return json({ status: 'connected', accountId });
    }
    if (action === 'connectWhatsAppTestNumber') {
      const accessToken = env('WHATSAPP_TEST_TOKEN'),
        phoneNumberId = env('WHATSAPP_TEST_PHONE_NUMBER_ID'),
        wabaId = env('WHATSAPP_TEST_WABA_ID');
      if (!validMetaId(phoneNumberId) || !validMetaId(wabaId))
        throw new Error('WhatsApp sandbox test number configuration is invalid.');
      const phone = await verifyWhatsAppPhone(wabaId, phoneNumberId, accessToken);
      const existing = checked(
        await db
          .from('connected_accounts')
          .select('workspace_id')
          .eq('platform', 'whatsapp')
          .eq('external_id', phoneNumberId)
          .neq('workspace_id', wid)
          .limit(1)
          .maybeSingle(),
      );
      if (existing)
        throw new Error('This WhatsApp test number is already connected to another workspace.');
      await subscribeWhatsApp(wabaId, accessToken);
      const accountId = await saveAccount(
        wid,
        'whatsapp',
        phone.id,
        phone.verified_name || phone.display_phone_number || 'Meta Sandbox Test Number',
        { access_token: accessToken, waba_id: wabaId },
      );
      return json({ status: 'connected', accountId });
    }
    if (action === 'listPendingPages' || action === 'confirmPages') {
      if (typeof p.pendingId !== 'string' || !/^[0-9a-f-]{36}$/i.test(p.pendingId))
        throw new Error('Invalid pending authorization');
      const pending = await loadPendingConnection(wid, m.user_id, p.pendingId),
        pages = await authorizedPages(pending.accessToken, pending.platform);
      if (action === 'listPendingPages')
        return json({
          pages: pages.map((page) => ({
            id: page.id,
            name: page.name,
            instagramUsername: page.instagram_business_account?.username || null,
          })),
        });

      if (
        !Array.isArray(p.pageIds) ||
        !p.pageIds.length ||
        p.pageIds.length > 100 ||
        !p.pageIds.every((id: unknown) => typeof id === 'string') ||
        new Set(p.pageIds).size !== p.pageIds.length
      )
        throw new Error('Select one or more valid Pages');
      const available = new Map(pages.map((page) => [page.id, page])),
        selected = p.pageIds.map((id: string) => available.get(id));
      if (selected.some((page: MetaPage | undefined) => !page))
        throw new Error('One or more selected Pages are no longer authorized');
      for (const page of selected as MetaPage[]) {
        if (!page.access_token) throw new Error('Meta did not return a Page authorization token');
        await provider(graph(page.id + '/subscribed_apps'), page.access_token, {
          method: 'POST',
          body: JSON.stringify({
            subscribed_fields: 'messages,messaging_postbacks,feed',
          }),
        });
        if (pending.platform === 'instagram' && !page.instagram_business_account)
          throw new Error('An Instagram account is no longer connected to this Page');
        await saveAccount(
          wid,
          pending.platform,
          pending.platform === 'instagram' ? page.instagram_business_account!.id : page.id,
          pending.platform === 'instagram'
            ? page.instagram_business_account!.username || page.name
            : page.name,
          { access_token: page.access_token, page_id: page.id },
        );
      }
      checked(
        await db
          .from('pending_connections')
          .delete()
          .eq('id', p.pendingId)
          .eq('workspace_id', wid)
          .eq('user_id', m.user_id),
      );
      return json({ status: 'connected', connected: selected.length });
    }
    if (action === 'disconnectAccount') {
      const account = await record(wid, 'accounts', p.accountId);
      checked(
        await db
          .from('channel_credentials')
          .delete()
          .eq('workspace_id', wid)
          .eq('account_id', p.accountId),
      );
      checked(
        await db
          .from('connected_accounts')
          .update({ status: 'disconnected' })
          .eq('workspace_id', wid)
          .eq('id', p.accountId),
      );
      return json({ ok: true });
    }
    if (action === 'prepareUpload' || action === 'sendReply') {
      const c = await record(wid, 'conversations', p.conversationId);
      canAccess(m, c);
      if (action === 'sendReply') {
        if (
          typeof p.operationId !== 'string' ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
            p.operationId,
          )
        )
          throw new Error('Invalid operation ID');
        const existing = checked(
          await db
            .from('send_operations')
            .select('conversation_id,status,result')
            .eq('workspace_id', wid)
            .eq('id', p.operationId)
            .maybeSingle(),
        );
        const replay = replayStoredOperation(p.operationId, c.id, existing);
        if (replay) return json(replay);
      }
      const account = await record(wid, 'accounts', c.accountId);
      if (account.status !== 'connected' || !account.capabilities.reply)
        throw new Error('Reconnect this account before replying');
      if (c.uncertainReply)
        throw new Error('Check the previous reply on the source platform before sending again');
      if (c.kind === 'message' && !replyWindow(c.lastInboundAt))
        throw new Error(
          'The 24-hour customer service window is closed. Use the source platform or an approved template.',
        );
      if (action === 'prepareUpload') {
        const error = validateMedia({ size: p.size, type: p.type }, account.platform, c.kind);
        if (error) throw new Error(error);
        const path = `${wid}/${p.conversationId}/${crypto.randomUUID()}`;
        return json({
          data: checked(await db.storage.from('message-media').createSignedUploadUrl(path)),
        });
      }
      const text = String(p.text || '').trim();
      if (text.length > 4000 || (!text && !p.mediaPath))
        throw new Error('Enter a reply or attach a file');
      let attachment: any, mediaUrl: string | undefined;
      if (p.mediaPath) {
        if (!p.mediaPath.startsWith(`${wid}/${p.conversationId}/`))
          throw new Error('Attachment access denied');
        const blob = checked(await db.storage.from('message-media').download(p.mediaPath));
        if (!blob) throw new Error('Attachment was not found');
        const error = validateMedia(blob, account.platform, c.kind);
        if (error) throw new Error(error);
        attachment = { path: p.mediaPath, type: blob.type };
        mediaUrl = checked(
          await db.storage.from('message-media').createSignedUrl(p.mediaPath, 900),
        )!.signedUrl;
      }
      const claim = await db
        .from('send_operations')
        .insert({ workspace_id: wid, id: p.operationId, conversation_id: p.conversationId });
      if (claim.error) {
        const existing = checked(
          await db
            .from('send_operations')
            .select('conversation_id,status,result')
            .eq('workspace_id', wid)
            .eq('id', p.operationId)
            .maybeSingle(),
        );
        const replay = replayStoredOperation(p.operationId, c.id, existing);
        if (replay) return json(replay);
        throw new Error(
          'A reply is already in progress or needs reconciliation. Check the source platform before retrying.',
        );
      }
      let dispatched = false;
      try {
        const cred = await credential(wid, c.accountId),
          token = cred.secret.access_token;
        let result: any;
        if (account.platform === 'whatsapp') {
          const type = attachment ? attachment.type.split('/')[0] : 'text';
          if (type === 'audio' && text)
            throw new Error('Send an audio note and text as separate replies.');
          const media = attachment
            ? { link: mediaUrl, ...(text && type !== 'audio' ? { caption: text } : {}) }
            : null;
          dispatched = true;
          result = await provider(graph(account.externalId + '/messages'), token, {
            method: 'POST',
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              to: c.recipientId,
              type,
              ...(media ? { [type]: media } : { text: { body: text } }),
            }),
          });
        } else if (account.platform === 'facebook' || account.platform === 'instagram') {
          if (attachment && text) throw new Error('Send this media and text as separate replies.');
          const path = socialMessagePath(
            account.platform,
            c.kind,
            account.externalId,
            cred.secret.page_id,
            c.externalId,
          );
          const message = attachment
            ? { attachment: { type: attachment.type.split('/')[0], payload: { url: mediaUrl } } }
            : { text };
          dispatched = true;
          result = await provider(graph(path), token, {
            method: 'POST',
            body: JSON.stringify(
              c.kind === 'comment'
                ? { message: text }
                : {
                    recipient: { id: c.recipientId },
                    message,
                    ...(account.platform === 'facebook' ? { messaging_type: 'RESPONSE' } : {}),
                  },
            ),
          });
        } else
          throw new Error('Unsupported social account platform');
        const id = result.id || result.message_id || result.messages?.[0]?.id;
        if (!id) throw new ProviderError('Provider returned no message confirmation.', true);
        const message = {
          content: text,
          author: m.name,
          direction: 'outbound',
          sentAt: Date.now(),
          deliveryStatus: 'sent',
          ...(attachment ? { attachments: [attachment] } : {}),
        };
        await ingest(
          wid,
          p.conversationId,
          id,
          { ...c, preview: text, lastActivityAt: message.sentAt },
          message,
        );
        const latest = await record(wid, 'conversations', p.conversationId);
        checked(
          await db
            .from('conversations')
            .update({
              answered: true,
              first_response_at: latest.first_response_at || new Date().toISOString(),
            })
            .eq('workspace_id', wid)
            .eq('id', p.conversationId),
        );
        checked(
          await db
            .from('send_operations')
            .update({ status: 'sent', result: { id } })
            .eq('workspace_id', wid)
            .eq('id', p.operationId),
        );
        return json({ operationId: p.operationId, status: 'sent', result: { id } });
      } catch (e) {
        const uncertain = dispatched && (!(e instanceof ProviderError) || e.ambiguous);
        checked(
          await db
            .from('send_operations')
            .update({ status: uncertain ? 'unknown' : 'failed' })
            .eq('workspace_id', wid)
            .eq('id', p.operationId),
        );
        if (uncertain) {
          checked(
            await db
              .from('conversations')
              .update({ uncertain_reply: true })
              .eq('workspace_id', wid)
              .eq('id', p.conversationId),
          );
        }
        throw e;
      }
    }
    throw new Error('This action is not supported');
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : 'Request failed' }, 400);
  }
});
