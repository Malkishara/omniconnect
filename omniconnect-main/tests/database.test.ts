import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, expect, it } from 'vitest';

let db: PGlite;
const owner = '00000000-0000-0000-0000-000000000001',
  agent = '00000000-0000-0000-0000-000000000002',
  outsider = '00000000-0000-0000-0000-000000000003',
  analyst = '00000000-0000-0000-0000-000000000004';
let wid: string,
  otherWid: string,
  assignedAccount: string,
  otherAccountId: string;

async function asUser(uid: string, sql: string, params: unknown[] = []) {
  await db.exec(`set role authenticated;set request.jwt.claim.sub='${uid}';`);
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec('reset role;');
  }
}

async function asAnon(sql: string) {
  await db.exec('set role anon;');
  try {
    return await db.query(sql);
  } finally {
    await db.exec('reset role;');
  }
}

async function addConversation(
  workspaceId: string,
  accountId: string,
  id: string,
  assignee: string | null,
) {
  await db.query(
    `insert into public.conversations
      (id,workspace_id,account_id,external_conversation_id,external_id,kind,author,
       created_at,last_activity_at,last_inbound_at,assigned_to)
     values($1,$2,$3,$1,$1,'message','Customer',now(),now(),now(),$4)`,
    [id, workspaceId, accountId, assignee],
  );
}

async function addMessage(workspaceId: string, accountId: string, conversationId: string, extId: string) {
  await db.query(
    `insert into public.messages
      (workspace_id,conversation_id,account_id,external_message_id,content,author,direction,sent_at)
     values($1,$2,$3,$4,'Hello','Customer','inbound',now())`,
    [workspaceId, conversationId, accountId, extId],
  );
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(
    `create role anon;create role authenticated;create role service_role bypassrls;
     create schema auth;create schema storage;
     create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}');
     create function auth.uid() returns uuid language sql stable as $$
       select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
     $$;
     grant usage on schema auth to authenticated;
     grant execute on function auth.uid() to authenticated;
     create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
     create table storage.objects(id uuid,name text,bucket_id text);
     alter table storage.objects enable row level security;
     create function storage.foldername(text) returns text[] language sql as $$
       select string_to_array($1,'/')
     $$;`,
  );
  for (const file of readdirSync('supabase/migrations')
    .filter((name) => name.endsWith('.sql'))
    .sort())
    await db.exec(readFileSync('supabase/migrations/' + file, 'utf8'));

  for (const [id, email] of [
    [owner, 'owner@example.test'],
    [agent, 'agent@example.test'],
    [outsider, 'other@example.test'],
    [analyst, 'analyst@example.test'],
  ])
    await db.query('insert into auth.users(id,email) values($1,$2)', [id, email]);

  wid = ((
    await asUser(owner, `select public.app_action('createWorkspace',$1) result`, [
      { name: 'OmniConnect workspace' },
    ])
  ).rows[0] as any).result.id;
  otherWid = ((
    await asUser(outsider, `select public.app_action('createWorkspace',$1) result`, [
      { name: 'Other workspace' },
    ])
  ).rows[0] as any).result.id;
  await asUser(owner, `select public.app_action('manageMember',$1)`, [
    { workspaceId: wid, email: 'agent@example.test', role: 'agent' },
  ]);
  await asUser(owner, `select public.app_action('manageMember',$1)`, [
    { workspaceId: wid, email: 'analyst@example.test', role: 'analyst' },
  ]);

  const firstAccount = (await db.query(
    `insert into public.connected_accounts(workspace_id,platform,external_id,name)
     values($1,'facebook','page-1','Page one') returning id`,
    [wid],
  )).rows[0] as any;
  assignedAccount = firstAccount.id;
  await db.query(
    `insert into public.connected_accounts(workspace_id,platform,external_id,name)
     values($1,'instagram','page-2','Page two') returning id`,
    [wid],
  );
  const otherAccount = (await db.query(
    `insert into public.connected_accounts(workspace_id,platform,external_id,name)
     values($1,'facebook','other-page','Other page') returning id`,
    [otherWid],
  )).rows[0] as any;
  otherAccountId = otherAccount.id;

  await addConversation(wid, assignedAccount, 'assigned-conversation', agent);
  await addConversation(wid, assignedAccount, 'unassigned-conversation', null);
  await addConversation(otherWid, otherAccountId, 'other-conversation', outsider);
  await addMessage(wid, assignedAccount, 'assigned-conversation', 'assigned-message');
  await addMessage(wid, assignedAccount, 'unassigned-conversation', 'unassigned-message');
  await db.query(
    `insert into public.notes(workspace_id,conversation_id,author_id,author_name,content)
     values($1,'assigned-conversation',$2,'Owner','Assigned note'),
           ($1,'unassigned-conversation',$2,'Owner','Private note')`,
    [wid, owner],
  );
}, 30000);

afterAll(async () => {
  await db?.close();
});

it('creates only the normalized application tables and enables RLS on each', async () => {
  const result = await db.query(
    `select c.relname,c.relrowsecurity
     from pg_class c join pg_namespace n on n.oid=c.relnamespace
     where n.nspname='public' and c.relkind='r' order by c.relname`,
  );
  expect(result.rows.map((row: any) => row.relname)).toEqual([
    'audit_logs',
    'channel_credentials',
    'connected_accounts',
    'conversations',
    'messages',
    'notes',
    'notifications',
    'oauth_states',
    'pending_connections',
    'saved_replies',
    'send_operations',
    'webhook_events',
    'workspace_members',
    'workspaces',
  ]);
  expect(result.rows.every((row: any) => row.relrowsecurity)).toBe(true);
});

it('isolates workspaces and prevents cross-workspace account references', async () => {
  expect(
    (await asUser(outsider, 'select id from workspaces where id=$1', [wid])).rows,
  ).toHaveLength(0);
  expect(
    (await asUser(outsider, 'select id from conversations where workspace_id=$1', [wid])).rows,
  ).toHaveLength(0);
  await expect(
    db.query(
      `insert into public.conversations
        (id,workspace_id,account_id,external_conversation_id,external_id,kind,author,
         created_at,last_activity_at,last_inbound_at)
       values('bad-account-ref',$1,$2,'bad-account-ref','bad','message','Customer',now(),now(),now())`,
      [wid, (await db.query('select id from connected_accounts where workspace_id=$1', [otherWid])).rows[0]
        .id],
    ),
  ).rejects.toThrow();
  await expect(
    db.query(
      `insert into public.messages
        (workspace_id,conversation_id,account_id,external_message_id,content,author,direction,sent_at)
       values($1,'assigned-conversation',$2,'cross-workspace-message','x','Customer','inbound',now())`,
      [wid, otherAccountId],
    ),
  ).rejects.toThrow();
});

it('limits agents to assigned conversations, their messages and notes, and related accounts', async () => {
  expect(
    (await asUser(agent, 'select id from conversations where workspace_id=$1', [wid])).rows,
  ).toEqual([{ id: 'assigned-conversation' }]);
  expect(
    (await asUser(agent, 'select external_message_id from messages where workspace_id=$1', [wid]))
      .rows,
  ).toEqual([{ external_message_id: 'assigned-message' }]);
  expect((await asUser(agent, 'select content from notes where workspace_id=$1', [wid])).rows).toEqual([
    { content: 'Assigned note' },
  ]);
  expect(
    (await asUser(agent, 'select id from connected_accounts where workspace_id=$1', [wid])).rows,
  ).toEqual([{ id: assignedAccount }]);
});

it('makes analysts read-only and restricts audit logs to admins', async () => {
  expect(
    (await asUser(analyst, 'select id from conversations where workspace_id=$1', [wid])).rows,
  ).toHaveLength(2);
  expect((await asUser(analyst, 'select id from audit_logs where workspace_id=$1', [wid])).rows)
    .toHaveLength(0);
  expect((await asUser(owner, 'select id from audit_logs where workspace_id=$1', [wid])).rows)
    .not.toHaveLength(0);
  await expect(
    asUser(analyst, `select public.app_action('updateConversation',$1)`, [
      { workspaceId: wid, conversationId: 'assigned-conversation', priority: false },
    ]),
  ).rejects.toThrow();
  await expect(
    asUser(agent, `select public.app_action('updateConversation',$1)`, [
      { workspaceId: wid, conversationId: 'assigned-conversation', assignedTo: owner },
    ]),
  ).rejects.toThrow();
  await expect(asUser(owner, 'insert into connected_accounts(workspace_id,platform,external_id,name) values($1,$2,$3,$4)', [wid, 'facebook', 'no-direct-write', 'Denied'])).rejects.toThrow();
});

it('does not grant client roles access to encrypted channel credentials', async () => {
  for (const table of [
    'channel_credentials',
    'oauth_states',
    'pending_connections',
    'send_operations',
    'webhook_events',
  ]) {
    await expect(asUser(owner, `select * from ${table}`)).rejects.toThrow();
    await expect(asAnon(`select * from ${table}`)).rejects.toThrow();
  }
});

it('expires pending authorizations after ten minutes', async () => {
  const pending = (await db.query(
    `insert into public.pending_connections(workspace_id,user_id,platform,encrypted_tokens)
     values($1,$2,'facebook','{"access_token":{"iv":"iv","ciphertext":"cipher"}}')
     returning created_at,expires_at`,
    [wid, owner],
  )).rows[0] as { created_at: string; expires_at: string };
  expect(new Date(pending.expires_at).getTime() - new Date(pending.created_at).getTime()).toBe(
    10 * 60 * 1000,
  );
});

it('rejects duplicate account message IDs and deduplicates ingest with one notification', async () => {
  await expect(
    addMessage(wid, assignedAccount, 'unassigned-conversation', 'assigned-message'),
  ).rejects.toThrow();
  const conversation = {
      accountId: assignedAccount,
      author: 'Customer',
      kind: 'message',
      externalId: 'customer-1',
      recipientId: 'customer-1',
      createdAt: Date.now(),
      lastActivityAt: Date.now(),
    },
    message = {
      content: 'A new inbound message',
      author: 'Customer',
      direction: 'inbound',
      sentAt: Date.now(),
      attachments: [],
    };
  const first = await db.query('select public.ingest_message($1,$2,$3,$4,$5) changed', [
    wid,
    'new-conversation',
    'new-message',
    conversation,
    message,
  ]);
  const duplicate = await db.query('select public.ingest_message($1,$2,$3,$4,$5) changed', [
    wid,
    'new-conversation',
    'new-message',
    conversation,
    message,
  ]);
  expect((first.rows[0] as any).changed).toBe(true);
  expect((duplicate.rows[0] as any).changed).toBe(false);
  expect(
    (await db.query('select id from notifications where workspace_id=$1 and conversation_id=$2', [
      wid,
      'new-conversation',
    ])).rows,
  ).toHaveLength(1);
});

it('allows only one active send operation per conversation', async () => {
  await db.query(
    'insert into send_operations(workspace_id,id,conversation_id) values($1,gen_random_uuid(),$2)',
    [wid, 'assigned-conversation'],
  );
  await expect(
    db.query(
      'insert into send_operations(workspace_id,id,conversation_id) values($1,gen_random_uuid(),$2)',
      [wid, 'assigned-conversation'],
    ),
  ).rejects.toThrow();
});
