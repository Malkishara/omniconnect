create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 2 and 80),
  owner_id uuid not null references auth.users(id),
  support_email text,
  website text,
  description text not null default '' check (length(description) <= 1000),
  created_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('admin', 'marketing', 'agent', 'analyst')),
  name text not null,
  email text not null,
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create table public.connected_accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  platform text not null check (platform in ('facebook', 'instagram', 'whatsapp')),
  external_id text not null,
  name text not null,
  status text not null default 'connected'
    check (status in ('connected', 'disconnected', 'error')),
  capabilities jsonb not null default '{"comments":false,"messages":true,"reply":true}'::jsonb,
  last_sync_at timestamptz,
  error text,
  last_sync_error text,
  synced_count integer,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, platform, external_id)
);
create index connected_accounts_external on public.connected_accounts(external_id, platform);

create table public.channel_credentials (
  workspace_id uuid not null,
  account_id uuid not null,
  encrypted_tokens jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, account_id),
  foreign key (workspace_id, account_id)
    references public.connected_accounts(workspace_id, id) on delete cascade
);

create table public.conversations (
  id text primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  account_id uuid not null,
  external_conversation_id text not null,
  external_id text not null,
  recipient_id text,
  kind text not null check (kind in ('message', 'comment')),
  author text not null,
  preview text not null default '',
  status text not null default 'open'
    check (status in ('open', 'pending', 'resolved', 'archived')),
  assigned_to uuid,
  priority boolean not null default false,
  unread_count integer not null default 0 check (unread_count >= 0),
  answered boolean not null default false,
  created_at timestamptz not null,
  last_activity_at timestamptz not null,
  last_inbound_at timestamptz not null,
  audience_count bigint,
  audience_source text,
  original_url text,
  context jsonb,
  first_response_at timestamptz,
  resolved_at timestamptz,
  uncertain_reply boolean not null default false,
  replies_complete boolean not null default false,
  replies_loaded_at timestamptz,
  unique (workspace_id, id),
  unique (workspace_id, id, account_id),
  unique (workspace_id, account_id, external_conversation_id),
  foreign key (workspace_id, account_id)
    references public.connected_accounts(workspace_id, id) on delete cascade,
  foreign key (workspace_id, assigned_to)
    references public.workspace_members(workspace_id, user_id) on delete set null (assigned_to)
);
create index conversations_activity on public.conversations(workspace_id, last_activity_at desc);
create index conversations_assignee on public.conversations(workspace_id, assigned_to, last_activity_at desc);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  conversation_id text not null,
  account_id uuid not null,
  external_message_id text not null,
  content text not null default '',
  author text not null,
  direction text not null check (direction in ('inbound', 'outbound')),
  sent_at timestamptz not null,
  delivery_status text,
  attachments jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  unique (workspace_id, id),
  unique (account_id, external_message_id),
  foreign key (workspace_id, account_id)
    references public.connected_accounts(workspace_id, id) on delete cascade,
  foreign key (workspace_id, conversation_id, account_id)
    references public.conversations(workspace_id, id, account_id) on delete cascade
);
create index messages_conversation_time on public.messages(workspace_id, conversation_id, sent_at);

create table public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  account_id uuid not null,
  provider_event_id text not null,
  event_type text not null,
  payload_hash text not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (account_id, provider_event_id),
  foreign key (workspace_id, account_id)
    references public.connected_accounts(workspace_id, id) on delete cascade
);
create index webhook_events_received on public.webhook_events(workspace_id, received_at desc);

create table public.notes (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  conversation_id text not null,
  author_id uuid,
  author_name text not null,
  content text not null check (length(content) between 1 and 4000),
  created_at timestamptz not null default now(),
  foreign key (workspace_id, conversation_id)
    references public.conversations(workspace_id, id) on delete cascade,
  foreign key (workspace_id, author_id)
    references public.workspace_members(workspace_id, user_id) on delete set null (author_id)
);
create index notes_conversation_time on public.notes(workspace_id, conversation_id, created_at);

create table public.saved_replies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title text not null check (length(title) between 1 and 100),
  content text not null check (length(content) between 1 and 4000),
  category text not null default 'General',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id)
);
create index saved_replies_workspace on public.saved_replies(workspace_id, title);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  conversation_id text not null,
  message_id uuid not null,
  platform text not null check (platform in ('facebook', 'instagram', 'whatsapp')),
  title text not null,
  read boolean not null default false,
  created_at timestamptz not null default now(),
  unique (workspace_id, message_id),
  foreign key (workspace_id, conversation_id)
    references public.conversations(workspace_id, id) on delete cascade,
  foreign key (workspace_id, message_id)
    references public.messages(workspace_id, id) on delete cascade
);
create index notifications_unread on public.notifications(workspace_id, read, created_at desc);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  action text not null,
  target text not null,
  created_at timestamptz not null default now()
);
create index audit_logs_workspace_time on public.audit_logs(workspace_id, created_at desc);

create table public.oauth_states (
  id text primary key,
  workspace_id uuid not null,
  user_id uuid not null,
  platform text not null check (platform in ('facebook', 'instagram', 'whatsapp')),
  verifier text not null,
  expires_at timestamptz not null,
  foreign key (workspace_id, user_id)
    references public.workspace_members(workspace_id, user_id) on delete cascade
);
create index oauth_states_expiry on public.oauth_states(expires_at);

create table public.send_operations (
  workspace_id uuid not null,
  id uuid not null,
  conversation_id text not null,
  status text not null default 'sending'
    check (status in ('sending', 'sent', 'failed', 'unknown')),
  result jsonb,
  created_at timestamptz not null default now(),
  primary key (workspace_id, id),
  foreign key (workspace_id, conversation_id)
    references public.conversations(workspace_id, id) on delete cascade
);
create unique index one_active_send on public.send_operations(workspace_id, conversation_id)
  where status in ('sending', 'unknown');

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.connected_accounts enable row level security;
alter table public.channel_credentials enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.webhook_events enable row level security;
alter table public.notes enable row level security;
alter table public.saved_replies enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;
alter table public.oauth_states enable row level security;
alter table public.send_operations enable row level security;

create function public.member_role(wid uuid) returns text
language sql stable security definer set search_path = ''
as $$ select role from public.workspace_members where workspace_id = wid and user_id = auth.uid() $$;
revoke all on function public.member_role(uuid) from public, anon;
grant execute on function public.member_role(uuid) to authenticated, service_role;

create function public.can_read_conversation(wid uuid, cid text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.conversations c
    where c.workspace_id = wid and c.id = cid
      and (
        public.member_role(wid) in ('admin', 'marketing', 'analyst')
        or (public.member_role(wid) = 'agent' and c.assigned_to = auth.uid())
      )
  )
$$;
revoke all on function public.can_read_conversation(uuid, text) from public, anon;
grant execute on function public.can_read_conversation(uuid, text) to authenticated, service_role;

create policy workspace_member_read on public.workspaces
  for select to authenticated using (public.member_role(id) is not null);
create policy workspace_members_read on public.workspace_members
  for select to authenticated using (public.member_role(workspace_id) is not null);
create policy connected_accounts_read on public.connected_accounts
  for select to authenticated using (
    public.member_role(workspace_id) in ('admin', 'marketing', 'analyst')
    or (
      public.member_role(workspace_id) = 'agent'
      and exists (
        select 1 from public.conversations c
        where c.workspace_id = connected_accounts.workspace_id
          and c.account_id = connected_accounts.id and c.assigned_to = auth.uid()
      )
    )
  );
create policy conversations_read on public.conversations
  for select to authenticated using (public.can_read_conversation(workspace_id, id));
create policy messages_read on public.messages
  for select to authenticated using (public.can_read_conversation(workspace_id, conversation_id));
create policy notes_read on public.notes
  for select to authenticated using (public.can_read_conversation(workspace_id, conversation_id));
create policy saved_replies_read on public.saved_replies
  for select to authenticated using (public.member_role(workspace_id) is not null);
create policy notifications_read on public.notifications
  for select to authenticated using (public.member_role(workspace_id) in ('admin', 'marketing', 'analyst'));
create policy audit_logs_admin_read on public.audit_logs
  for select to authenticated using (public.member_role(workspace_id) = 'admin');

revoke all on public.channel_credentials, public.oauth_states, public.send_operations, public.webhook_events
  from anon, authenticated;
revoke all on public.workspaces, public.workspace_members, public.connected_accounts,
  public.conversations, public.messages, public.notes, public.saved_replies,
  public.notifications, public.audit_logs from anon, authenticated;
grant select on public.workspaces, public.workspace_members, public.connected_accounts,
  public.conversations, public.messages, public.notes, public.saved_replies,
  public.notifications, public.audit_logs to authenticated;
grant all on public.workspaces, public.workspace_members, public.connected_accounts,
  public.channel_credentials, public.conversations, public.messages, public.webhook_events,
  public.notes, public.saved_replies, public.notifications, public.audit_logs,
  public.oauth_states, public.send_operations to service_role;

create function public.app_action(action text, payload jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  wid uuid;
  rid text;
  r text;
  doc public.conversations%rowtype;
  patch_status text;
  target uuid;
  moment timestamptz := clock_timestamp();
begin
  if uid is null then raise exception 'Sign in first'; end if;
  if action = 'createWorkspace' then
    if coalesce(length(trim(payload->>'name')), 0) not between 2 and 80 then
      raise exception 'Workspace name must be 2–80 characters';
    end if;
    insert into public.workspaces(name, owner_id)
    values (trim(payload->>'name'), uid) returning id into wid;
    insert into public.workspace_members(workspace_id, user_id, role, name, email)
    select wid, uid, 'admin', coalesce(raw_user_meta_data->>'full_name', email, 'Owner'), coalesce(email, '')
      from auth.users where id = uid;
    return jsonb_build_object('id', wid);
  end if;

  wid := (payload->>'workspaceId')::uuid;
  r := public.member_role(wid);
  if r is null then raise exception 'Workspace access denied'; end if;

  if action = 'updateWorkspace' then
    if r <> 'admin' then raise exception 'Administrator access required'; end if;
    if coalesce(length(trim(payload->>'name')), 0) not between 2 and 80
      or length(coalesce(payload->>'description', '')) > 1000 then
      raise exception 'Invalid company details';
    end if;
    update public.workspaces
      set name = trim(payload->>'name'),
          support_email = nullif(payload->>'supportEmail', ''),
          website = nullif(payload->>'website', ''),
          description = coalesce(payload->>'description', '')
      where id = wid;
  elsif action = 'manageMember' then
    if r <> 'admin' then raise exception 'Administrator access required'; end if;
    select id into target from auth.users where lower(email) = lower(payload->>'email');
    if target is null then raise exception 'Ask this person to register first'; end if;
    if target = (select owner_id from public.workspaces where id = wid) then
      raise exception 'The workspace owner cannot be removed or demoted';
    end if;
    if coalesce((payload->>'remove')::boolean, false) then
      delete from public.workspace_members where workspace_id = wid and user_id = target;
    else
      if payload->>'role' not in ('admin', 'marketing', 'agent', 'analyst') then
        raise exception 'Invalid role';
      end if;
      insert into public.workspace_members(workspace_id, user_id, role, name, email)
      select wid, id, payload->>'role', coalesce(raw_user_meta_data->>'full_name', email), email
        from auth.users where id = target
      on conflict (workspace_id, user_id) do update set role = excluded.role;
    end if;
  elsif action = 'saveTemplate' then
    if r not in ('admin', 'marketing') then raise exception 'Manager access required'; end if;
    if coalesce((payload->>'remove')::boolean, false) then
      delete from public.saved_replies
        where workspace_id = wid and id = (payload->>'templateId')::uuid;
    else
      if coalesce(length(trim(payload->>'title')), 0) not between 1 and 100
        or coalesce(length(trim(payload->>'content')), 0) not between 1 and 4000 then
        raise exception 'Invalid reply template';
      end if;
      insert into public.saved_replies(id, workspace_id, title, content, category)
      values (
        coalesce(nullif(payload->>'templateId', '')::uuid, gen_random_uuid()),
        wid, trim(payload->>'title'), trim(payload->>'content'),
        coalesce(nullif(payload->>'category', ''), 'General')
      )
      on conflict (workspace_id, id) do update
        set title = excluded.title, content = excluded.content,
            category = excluded.category, updated_at = moment;
    end if;
  elsif action = 'markNotification' then
    if r in ('agent', 'analyst') then raise exception 'Access denied'; end if;
    update public.notifications set read = true
      where workspace_id = wid and id = (payload->>'notificationId')::uuid and not read;
  elsif action in ('updateConversation', 'addNote') then
    rid := payload->>'conversationId';
    if r = 'analyst' or not public.can_read_conversation(wid, rid) then
      raise exception 'Conversation access denied';
    end if;
    select * into doc from public.conversations
      where workspace_id = wid and id = rid for update;
    if action = 'addNote' then
      if coalesce(length(trim(payload->>'text')), 0) not between 1 and 4000 then
        raise exception 'Note must be 1–4000 characters';
      end if;
      insert into public.notes(workspace_id, conversation_id, author_id, author_name, content)
      select wid, rid, uid, name, trim(payload->>'text')
        from public.workspace_members where workspace_id = wid and user_id = uid;
    else
      if payload ? 'status' then
        patch_status := payload->>'status';
        if patch_status not in ('open', 'pending', 'resolved', 'archived') then
          raise exception 'Invalid status';
        end if;
      end if;
      if payload ? 'unreadCount' and (payload->>'unreadCount')::integer <> 0 then
        raise exception 'Only marking read is allowed';
      end if;
      if payload ? 'assignedTo' then
        if r not in ('admin', 'marketing') then raise exception 'Manager access required'; end if;
        if payload->>'assignedTo' is not null and not exists (
          select 1 from public.workspace_members
          where workspace_id = wid and user_id = (payload->>'assignedTo')::uuid
        ) then raise exception 'Assignee must belong to this workspace'; end if;
      end if;
      update public.conversations set
        status = coalesce(patch_status, status),
        resolved_at = case
          when patch_status = 'resolved' then moment
          when payload ? 'status' then null
          else resolved_at
        end,
        priority = case when payload ? 'priority' then (payload->>'priority')::boolean else priority end,
        unread_count = case when payload ? 'unreadCount' then 0 else unread_count end,
        assigned_to = case when payload ? 'assignedTo' then nullif(payload->>'assignedTo', '')::uuid else assigned_to end
      where workspace_id = wid and id = rid;
    end if;
  else
    raise exception 'Unknown action';
  end if;

  insert into public.audit_logs(workspace_id, user_id, action, target)
  values (wid, uid, action, coalesce(rid, target::text, wid::text));
  return '{"ok":true}'::jsonb;
end
$$;
revoke all on function public.app_action(text, jsonb) from public, anon;
grant execute on function public.app_action(text, jsonb) to authenticated;

create function public.ingest_message(
  wid uuid, cid text, mid text, conversation jsonb, message jsonb
) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  account uuid := (conversation->>'accountId')::uuid;
  existing public.messages%rowtype;
  current_conversation public.conversations%rowtype;
  fresh boolean;
  inbound boolean := message->>'direction' = 'inbound';
  message_time timestamptz := to_timestamp((message->>'sentAt')::numeric / 1000);
  original_time timestamptz := to_timestamp((conversation->>'createdAt')::numeric / 1000);
  activity_time timestamptz := to_timestamp((conversation->>'lastActivityAt')::numeric / 1000);
begin
  if account is null or cid is null or mid is null or mid = '' then
    raise exception 'Account, conversation and external message identifiers are required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(account::text || ':' || mid, 0));
  select * into existing from public.messages
    where account_id = account and external_message_id = mid;
  if found then
    if existing.workspace_id <> wid then raise exception 'Message account workspace mismatch'; end if;
    if existing.conversation_id <> cid then
      raise exception 'External message already belongs to another conversation';
    end if;
    if existing.content is not distinct from coalesce(message->>'content', '')
      and existing.author is not distinct from coalesce(message->>'author', '')
      and existing.direction is not distinct from message->>'direction'
      and existing.sent_at is not distinct from message_time
      and existing.delivery_status is not distinct from message->>'deliveryStatus'
      and existing.attachments is not distinct from coalesce(message->'attachments', '[]'::jsonb) then
      return false;
    end if;
    fresh := false;
  else
    fresh := true;
  end if;

  insert into public.conversations(
    id, workspace_id, account_id, external_conversation_id, external_id, recipient_id,
    kind, author, preview, status, assigned_to, priority, unread_count, answered,
    created_at, last_activity_at, last_inbound_at, audience_count, audience_source,
    original_url, context, first_response_at, resolved_at, uncertain_reply,
    replies_complete, replies_loaded_at
  ) values (
    cid, wid, account, cid, coalesce(conversation->>'externalId', cid),
    conversation->>'recipientId', conversation->>'kind',
    coalesce(conversation->>'author', 'Customer'),
    coalesce(conversation->>'preview', message->>'content', ''), 'open', null, false,
    case when inbound then 1 else 0 end, not inbound,
    original_time, greatest(activity_time, message_time),
    case when inbound then message_time else original_time end,
    nullif(conversation->>'audienceCount', '')::bigint,
    conversation->>'audienceSource', conversation->>'originalUrl',
    conversation->'context',
    case when not inbound then message_time else null end,
    null, false, false, null
  )
  on conflict (workspace_id, id) do update set
    author = coalesce(conversation->>'author', public.conversations.author),
    recipient_id = coalesce(conversation->>'recipientId', public.conversations.recipient_id),
    external_id = coalesce(conversation->>'externalId', public.conversations.external_id),
    audience_count = coalesce(nullif(conversation->>'audienceCount', '')::bigint, public.conversations.audience_count),
    audience_source = coalesce(conversation->>'audienceSource', public.conversations.audience_source),
    original_url = coalesce(conversation->>'originalUrl', public.conversations.original_url),
    context = coalesce(conversation->'context', public.conversations.context),
    preview = case when message_time >= public.conversations.last_activity_at
      then coalesce(conversation->>'preview', message->>'content', '')
      else public.conversations.preview end,
    last_activity_at = greatest(public.conversations.last_activity_at, message_time),
    unread_count = public.conversations.unread_count + case when fresh and inbound then 1 else 0 end,
    answered = case
      when fresh and inbound then false
      when not inbound and message_time >= public.conversations.last_activity_at then true
      else public.conversations.answered
    end,
    last_inbound_at = case when fresh and inbound
      then greatest(public.conversations.last_inbound_at, message_time)
      else public.conversations.last_inbound_at end;

  if fresh then
    insert into public.messages(
      workspace_id, conversation_id, account_id, external_message_id, content, author,
      direction, sent_at, delivery_status, attachments
    ) values (
      wid, cid, account, mid, coalesce(message->>'content', ''), coalesce(message->>'author', ''),
      message->>'direction', message_time, message->>'deliveryStatus',
      coalesce(message->'attachments', '[]'::jsonb)
    );
  else
    update public.messages set
      content = coalesce(message->>'content', ''),
      author = coalesce(message->>'author', ''),
      direction = message->>'direction',
      sent_at = message_time,
      delivery_status = message->>'deliveryStatus',
      attachments = coalesce(message->'attachments', '[]'::jsonb)
    where id = existing.id;
  end if;

  if fresh and inbound then
    insert into public.notifications(workspace_id, conversation_id, message_id, platform, title)
    select wid, cid, m.id, a.platform,
      'New ' || coalesce(conversation->>'kind', 'message') || ' from ' ||
      coalesce(conversation->>'author', 'Customer')
    from public.messages m
    join public.connected_accounts a on a.workspace_id = m.workspace_id and a.id = m.account_id
    where m.account_id = account and m.external_message_id = mid
    on conflict (workspace_id, message_id) do nothing;
  end if;
  return true;
end
$$;
revoke all on function public.ingest_message(uuid, text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.ingest_message(uuid, text, text, jsonb, jsonb) to service_role;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values (
  'message-media', 'message-media', false, 31457280,
  array['image/jpeg','image/png','video/mp4','audio/mpeg','audio/mp4','audio/ogg','audio/aac','audio/webm']
)
on conflict (id) do update set
  public = false, file_size_limit = 31457280, allowed_mime_types = excluded.allowed_mime_types;
create policy media_read on storage.objects for select to authenticated
  using (
    bucket_id = 'message-media'
    and public.can_read_conversation((storage.foldername(name))[1]::uuid, (storage.foldername(name))[2])
  );
