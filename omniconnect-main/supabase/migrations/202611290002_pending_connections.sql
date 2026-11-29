create table public.pending_connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null,
  user_id uuid not null,
  platform text not null check (platform in ('facebook', 'instagram')),
  encrypted_tokens jsonb not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '10 minutes'),
  check (expires_at > created_at and expires_at <= created_at + interval '10 minutes'),
  foreign key (workspace_id, user_id)
    references public.workspace_members(workspace_id, user_id) on delete cascade
);
create index pending_connections_expiry
  on public.pending_connections(workspace_id, user_id, expires_at);

alter table public.pending_connections enable row level security;
revoke all on public.pending_connections from anon, authenticated;
grant all on public.pending_connections to service_role;
