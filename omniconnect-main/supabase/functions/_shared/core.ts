import { provider } from './provider.ts';
import { canReply } from './security.ts';
export { provider, ProviderError } from './provider.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
export const env = (key: string) => {
  const value = Deno.env.get(key);
  if (!value) throw new Error(`Server setup required: ${key}`);
  return value;
};
export const db = createClient(
  env('SUPABASE_URL'),
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ||
    JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default,
  { auth: { persistSession: false, autoRefreshToken: false } },
);
export const cors = {
  'Access-Control-Allow-Origin': Deno.env.get('APP_ORIGIN') || 'http://localhost:5173',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
};
export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
export function checked<T extends { error: any; data: any }>(result: T): T['data'] {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}
export async function member(request: Request, wid: string, roles?: string[]) {
  const token = request.headers.get('Authorization')?.replace(/^Bearer /i, '');
  if (!token) throw new Error('Sign in first');
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) throw new Error('Session expired. Sign in again.');
  const m = checked(
    await db
      .from('workspace_members')
      .select('*')
      .eq('workspace_id', wid)
      .eq('user_id', data.user.id)
      .single(),
  );
  if (!m || (roles && !roles.includes(m.role)))
    throw new Error('Your role does not permit this action');
  return m;
}
export async function record(wid: string, collection: string, id: string) {
  if (collection === 'accounts') {
    const account = checked(
      await db
        .from('connected_accounts')
        .select('*')
        .eq('workspace_id', wid)
        .eq('id', id)
        .single(),
    );
    return {
      ...account,
      externalId: account.external_id,
      lastSyncAt: account.last_sync_at ? new Date(account.last_sync_at).getTime() : undefined,
      lastSyncError: account.last_sync_error,
    };
  }
  if (collection === 'conversations') {
    const conversation = checked(
      await db
        .from('conversations')
        .select('*')
        .eq('workspace_id', wid)
        .eq('id', id)
        .single(),
    );
    return {
      ...conversation,
      accountId: conversation.account_id,
      externalId: conversation.external_id,
      recipientId: conversation.recipient_id,
      assignedTo: conversation.assigned_to,
      lastInboundAt: new Date(conversation.last_inbound_at).getTime(),
      lastActivityAt: new Date(conversation.last_activity_at).getTime(),
      createdAt: new Date(conversation.created_at).getTime(),
      firstResponseAt: conversation.first_response_at
        ? new Date(conversation.first_response_at).getTime()
        : undefined,
      uncertainReply: conversation.uncertain_reply,
    };
  }
  throw new Error('Unsupported database record');
}
export type ProviderSecret = {
  access_token: string;
  refresh_token?: string;
  expires_at?: number;
  waba_id?: string;
  page_id?: string;
};
export async function credential(wid: string, id: string): Promise<{
  workspace_id: string;
  account_id: string;
  secret: ProviderSecret;
}> {
  const row = checked(
    await db
      .from('channel_credentials')
      .select('encrypted_tokens')
      .eq('workspace_id', wid)
      .eq('account_id', id)
      .single(),
  );
  if (!row) throw new Error('Stored provider credential was not found');
  const key = await crypto.subtle.importKey('raw', tokenEncryptionKey(), 'AES-GCM', false, [
    'decrypt',
  ]);
  const secret: Record<string, unknown> = {};
  for (const [name, encrypted] of Object.entries(row.encrypted_tokens as Record<
    string,
    { iv: string; ciphertext: string }
  >)) {
    const plaintext = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: decodeBase64(encrypted.iv),
        additionalData: new TextEncoder().encode(`${wid}:${id}:${name}`),
      },
      key,
      decodeBase64(encrypted.ciphertext),
    );
    secret[name] = JSON.parse(new TextDecoder().decode(plaintext));
  }
  if (typeof secret.access_token !== 'string')
    throw new Error('Stored provider credential is invalid');
  const providerSecret: ProviderSecret = { access_token: secret.access_token };
  if (typeof secret.refresh_token === 'string') providerSecret.refresh_token = secret.refresh_token;
  if (typeof secret.expires_at === 'number') providerSecret.expires_at = secret.expires_at;
  if (typeof secret.waba_id === 'string') providerSecret.waba_id = secret.waba_id;
  if (typeof secret.page_id === 'string') providerSecret.page_id = secret.page_id;
  return {
    workspace_id: wid,
    account_id: id,
    secret: providerSecret,
  };
}
function tokenEncryptionKey() {
  const raw = env('TOKEN_ENCRYPTION_KEY');
  if (/^[a-f0-9]{64}$/i.test(raw))
    return new Uint8Array(raw.match(/.{2}/g)!.map((byte) => parseInt(byte, 16)));
  const key = decodeBase64(raw);
  if (key.length !== 32) throw new Error('TOKEN_ENCRYPTION_KEY must encode 32 bytes');
  return key;
}
function decodeBase64(value: string) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}
function encodeBase64(value: Uint8Array) {
  let binary = '';
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary);
}
async function encryptPendingToken(wid: string, id: string, token: string) {
  const key = await crypto.subtle.importKey('raw', tokenEncryptionKey(), 'AES-GCM', false, [
    'encrypt',
  ]);
  const iv = crypto.getRandomValues(new Uint8Array(12)),
    ciphertext = await crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: new TextEncoder().encode(`${wid}:pending:${id}:access_token`),
      },
      key,
      new TextEncoder().encode(JSON.stringify(token)),
    );
  return { iv: encodeBase64(iv), ciphertext: encodeBase64(new Uint8Array(ciphertext)) };
}
export async function savePendingConnection(
  wid: string,
  userId: string,
  platform: 'facebook' | 'instagram',
  token: string,
) {
  const now = new Date().toISOString();
  checked(await db.from('pending_connections').delete().lte('expires_at', now));
  const id = crypto.randomUUID(),
    encryptedToken = await encryptPendingToken(wid, id, token);
  checked(
    await db.from('pending_connections').insert({
      id,
      workspace_id: wid,
      user_id: userId,
      platform,
      encrypted_tokens: { access_token: encryptedToken },
    }),
  );
  return id;
}
export async function loadPendingConnection(wid: string, userId: string, id: string) {
  const pending = checked(
    await db
      .from('pending_connections')
      .select('platform,encrypted_tokens,expires_at')
      .eq('id', id)
      .eq('workspace_id', wid)
      .eq('user_id', userId)
      .gt('expires_at', new Date().toISOString())
      .maybeSingle(),
  );
  if (!pending) throw new Error('This authorization expired. Please connect the channel again.');
  const encrypted = pending.encrypted_tokens?.access_token;
  if (!encrypted?.iv || !encrypted?.ciphertext)
    throw new Error('The pending authorization could not be read.');
  const key = await crypto.subtle.importKey('raw', tokenEncryptionKey(), 'AES-GCM', false, [
    'decrypt',
  ]);
  const plaintext = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: decodeBase64(encrypted.iv),
      additionalData: new TextEncoder().encode(`${wid}:pending:${id}:access_token`),
    },
    key,
    decodeBase64(encrypted.ciphertext),
  );
  const accessToken = JSON.parse(new TextDecoder().decode(plaintext));
  if (typeof accessToken !== 'string')
    throw new Error('The pending authorization token is invalid.');
  return { platform: pending.platform as 'facebook' | 'instagram', accessToken };
}
export async function saveAccount(
  wid: string,
  platform: string,
  externalId: string,
  name: string,
  secret: ProviderSecret,
) {
  const key = await crypto.subtle.importKey('raw', tokenEncryptionKey(), 'AES-GCM', false, [
    'encrypt',
  ]);
  const account = checked(
    await db
      .from('connected_accounts')
      .upsert(
        {
          workspace_id: wid,
          platform,
          external_id: externalId,
          name,
          status: 'disconnected',
          capabilities: {
            comments: ['facebook', 'instagram'].includes(platform),
            messages: true,
            reply: true,
          },
        },
        { onConflict: 'workspace_id,platform,external_id' },
      )
      .select('id')
      .single(),
  );
  if (!account) throw new Error('Connected account could not be saved');
  const encryptedTokens: Record<string, { iv: string; ciphertext: string }> = {};
  for (const [name, value] of Object.entries(secret)) {
    const iv = crypto.getRandomValues(new Uint8Array(12)),
      ciphertext = await crypto.subtle.encrypt(
        {
          name: 'AES-GCM',
          iv,
          additionalData: new TextEncoder().encode(`${wid}:${account.id}:${name}`),
        },
        key,
        new TextEncoder().encode(JSON.stringify(value)),
      );
    encryptedTokens[name] = {
      iv: encodeBase64(iv),
      ciphertext: encodeBase64(new Uint8Array(ciphertext)),
    };
  }
  checked(
    await db.from('channel_credentials').upsert({
      workspace_id: wid,
      account_id: account.id,
      encrypted_tokens: encryptedTokens,
      updated_at: new Date().toISOString(),
    }),
  );
  checked(
    await db
      .from('connected_accounts')
      .update({ status: 'connected' })
      .eq('workspace_id', wid)
      .eq('id', account.id),
  );
  return account.id;
}
export async function ingest(
  wid: string,
  cid: string,
  mid: string,
  conversation: any,
  message: any,
) {
  return checked(await db.rpc('ingest_message', { wid, cid, mid, conversation, message }));
}
export const graph = (path: string) =>
  `https://graph.facebook.com/${env('META_GRAPH_VERSION')}/${path}`;
export async function digest(value: string) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))),
  )
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
export function canAccess(m: any, c: any) {
  if (!canReply(m.role, m.user_id, c.assignedTo)) throw new Error('Conversation access denied');
}
export const callbackUrl = () => env('SUPABASE_URL') + '/functions/v1/oauth-callback';
