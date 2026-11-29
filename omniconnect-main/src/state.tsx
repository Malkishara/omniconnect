import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { appUser, type User } from './auth';
import { supabase, call } from './supabase';
import type {
  Conversation,
  ConnectedAccount,
  Template,
  Member,
  Notice,
  Message,
  Role,
  WorkspaceMemberRow,
  ConnectedAccountRow,
  ConversationRow,
  MessageRow,
  NoteRow,
  SavedReplyRow,
  NotificationRow,
  AuditLogRow,
} from './types';
export function collectionQuery(path: string, sort?: string, pageSize = 100, assigned?: string) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const p = path.split('/');
  if (p[0] === 'users')
    return supabase
      .from('workspace_members')
      .select('workspace_id,role,workspaces(name)')
      .eq('user_id', p[1]);
  if (p[2] === 'members')
    return supabase
      .from('workspace_members')
      .select('user_id,role,name,email')
      .eq('workspace_id', p[1]);
  const collection = p.length > 4 ? p[4] : p[2],
    tables: Record<string, string> = {
      accounts: 'connected_accounts',
      conversations: 'conversations',
      messages: 'messages',
      notes: 'notes',
      savedReplies: 'saved_replies',
      notifications: 'notifications',
      auditLogs: 'audit_logs',
    },
    table = tables[collection];
  if (!table) throw new Error('Unsupported workspace collection');
  const selection =
    collection === 'conversations'
      ? '*,connected_accounts!inner(name,platform)'
      : '*';
  let q: any = supabase.from(table).select(selection).eq('workspace_id', p[1]);
  if (p.length > 4) q = q.eq('conversation_id', p[3]);
  if (assigned && collection === 'conversations') q = q.eq('assigned_to', assigned);
  const sortColumns: Record<string, string> = {
    lastActivityAt: 'last_activity_at',
    sentAt: 'sent_at',
    createdAt: 'created_at',
  };
  if (sort && sortColumns[sort]) q = q.order(sortColumns[sort], { ascending: false });
  return q.limit(pageSize);
}
function workspaceRow(row: unknown, path: string) {
  const collection = path.split('/').length > 4 ? path.split('/')[4] : path.split('/')[2];
  if (path.startsWith('users/')) {
    const membership = row as WorkspaceMemberRow & { workspaces?: { name: string } };
    return { id: membership.workspace_id, name: membership.workspaces?.name, role: membership.role };
  }
  if (collection === 'members') {
    const member = row as WorkspaceMemberRow;
    return { id: member.user_id, name: member.name, email: member.email, role: member.role };
  }
  if (collection === 'accounts') {
    const account = row as ConnectedAccountRow;
    return {
      id: account.id,
      platform: account.platform,
      name: account.name,
      externalId: account.external_id,
      status: account.status,
      capabilities: account.capabilities,
      lastSyncAt: account.last_sync_at ? new Date(account.last_sync_at).getTime() : undefined,
      error: account.error || undefined,
      lastSyncError: account.last_sync_error || undefined,
      syncedCount: account.synced_count || undefined,
    };
  }
  if (collection === 'conversations') {
    const conversation = row as ConversationRow & {
      connected_accounts?: { name: string; platform: Conversation['platform'] };
    };
    if (!conversation.connected_accounts)
      throw new Error('Conversation account information was not returned');
    return {
      id: conversation.id,
      accountId: conversation.account_id,
      accountName: conversation.connected_accounts.name,
      platform: conversation.connected_accounts.platform,
      kind: conversation.kind,
      author: conversation.author,
      preview: conversation.preview,
      status: conversation.status,
      assignedTo: conversation.assigned_to,
      priority: conversation.priority,
      unreadCount: conversation.unread_count,
      answered: conversation.answered,
      createdAt: new Date(conversation.created_at).getTime(),
      lastActivityAt: new Date(conversation.last_activity_at).getTime(),
      lastInboundAt: new Date(conversation.last_inbound_at).getTime(),
      audienceCount: conversation.audience_count,
      audienceSource: conversation.audience_source || undefined,
      originalUrl: conversation.original_url || undefined,
      context: conversation.context || undefined,
      externalId: conversation.external_id,
      recipientId: conversation.recipient_id || undefined,
      firstResponseAt: conversation.first_response_at
        ? new Date(conversation.first_response_at).getTime()
        : undefined,
      resolvedAt: conversation.resolved_at ? new Date(conversation.resolved_at).getTime() : undefined,
      uncertainReply: conversation.uncertain_reply,
      repliesComplete: conversation.replies_complete,
      repliesLoadedAt: conversation.replies_loaded_at
        ? new Date(conversation.replies_loaded_at).getTime()
        : undefined,
    };
  }
  if (collection === 'messages') {
    const message = row as MessageRow;
    return {
      id: message.external_message_id,
      content: message.content,
      author: message.author,
      direction: message.direction,
      sentAt: new Date(message.sent_at).getTime(),
      deliveryStatus: message.delivery_status || undefined,
      attachments: message.attachments,
    };
  }
  if (collection === 'notes') {
    const note = row as NoteRow;
    return {
      id: note.id,
      content: note.content,
      author: note.author_name,
      createdAt: new Date(note.created_at).getTime(),
    };
  }
  if (collection === 'savedReplies') {
    const reply = row as SavedReplyRow;
    return { id: reply.id, title: reply.title, content: reply.content, category: reply.category };
  }
  if (collection === 'notifications') {
    const notification = row as NotificationRow;
    return {
      id: notification.id,
      title: notification.title,
      platform: notification.platform,
      conversationId: notification.conversation_id,
      read: notification.read,
      createdAt: new Date(notification.created_at).getTime(),
    };
  }
  if (collection === 'auditLogs') {
    const log = row as AuditLogRow;
    return {
      id: log.id,
      action: log.action,
      target: log.target,
      uid: log.user_id,
      createdAt: new Date(log.created_at).getTime(),
    };
  }
  return row;
}
function useCollection<T>(
  path: string | null,
  sort?: string,
  pageSize = 100,
  assigned?: string,
) {
  const [items, setItems] = useState<T[]>([]),
    [error, setError] = useState('');
  useEffect(() => {
    setError('');
    setItems([]);
    if (!supabase || !path) return;
    let active = true,
      busy = false;
    const refresh = async () => {
      if (document.hidden || busy) return;
      busy = true;
      try {
        const { data, error } = await collectionQuery(path, sort, pageSize, assigned);
        if (!active) return;
        if (error) throw error;
        setError('');
        setItems((data || []).map((row: any) => workspaceRow(row, path)) as T[]);
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : String((e as any).message || e));
      } finally {
        busy = false;
      }
    };
    void refresh();
    const timer = setInterval(refresh, 10000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('omniconnect-refresh', refresh);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('omniconnect-refresh', refresh);
    };
  }, [path, sort, pageSize, assigned]);
  return { items, setItems, error };
}
const Context = createContext<any>(null);
export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null),
    [authLoading, setAuthLoading] = useState(!!supabase),
    [workspaceId, setWorkspaceId] = useState(() => localStorage.getItem('omniconnect-workspace') || ''),
    [pageSize, setPageSize] = useState(50),
    [toast, setToast] = useState('');
  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) {
        setUser(data.session ? appUser(data.session.user) : null);
        setAuthLoading(false);
      }
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session ? appUser(session.user) : null);
      setAuthLoading(false);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);
  const memberships = useCollection<{ id: string; name: string; role: Role }>(
    user ? `users/${user.uid}/workspaces` : null,
  );
  useEffect(() => {
    if (memberships.items.length && !memberships.items.some((w) => w.id === workspaceId))
      setWorkspaceId(memberships.items[0].id);
  }, [memberships.items, workspaceId]);
  const role: Role =
    memberships.items.find((w) => w.id === workspaceId)?.role || 'analyst';
  const base = user && workspaceId ? `workspaces/${workspaceId}` : null;
  const conversations = useCollection<Conversation>(
    base && base + '/conversations',
    'lastActivityAt',
    pageSize,
    role === 'agent' ? user?.uid : undefined,
  );
  const accounts = useCollection<ConnectedAccount>(base && base + '/accounts');
  const templates = useCollection<Template>(base && base + '/savedReplies');
  const members = useCollection<Member>(base && base + '/members');
  const notices = useCollection<Notice>(
    base && role !== 'agent' ? base + '/notifications' : null,
    'createdAt',
  );
  useEffect(() => {
    localStorage.setItem('omniconnect-workspace', workspaceId);
  }, [workspaceId]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 6000);
    return () => clearTimeout(t);
  }, [toast]);
  async function action(name: string, data: Record<string, unknown>) {
    try {
      return await call(name, { workspaceId, ...data });
    } catch (e) {
      setToast(e instanceof Error ? e.message : 'Action failed.');
      throw e;
    }
  }
  async function updateConversation(id: string, patch: Partial<Conversation>) {
    await action('updateConversation', { conversationId: id, ...patch });
  }
  return (
    <Context.Provider
      value={{
        user,
        authLoading,
        workspaceId,
        setWorkspaceId,
        memberships: memberships.items,
        role,
        base,
        conversations: conversations.items,
        accounts: accounts.items,
        templates: templates.items,
        setTemplates: templates.setItems,
        members: members.items,
        notices: notices.items,
        setNotices: notices.setItems,
        updateConversation,
        action,
        toast,
        setToast,
        pageSize,
        setPageSize,
        error: [conversations.error, accounts.error, memberships.error]
          .filter(Boolean)
          .join('; '),
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useApp() {
  return useContext(Context) as {
    user: User | null;
    authLoading: boolean;
    workspaceId: string;
    setWorkspaceId: (s: string) => void;
    memberships: { id: string; name: string; role: Role }[];
    role: Role;
    base: string | null;
    conversations: Conversation[];
    accounts: ConnectedAccount[];
    templates: Template[];
    setTemplates: React.Dispatch<React.SetStateAction<Template[]>>;
    members: Member[];
    notices: Notice[];
    setNotices: React.Dispatch<React.SetStateAction<Notice[]>>;
    updateConversation: (id: string, p: Partial<Conversation>) => Promise<void>;
    action: (name: string, data: Record<string, unknown>) => Promise<any>;
    toast: string;
    setToast: (s: string) => void;
    pageSize: number;
    setPageSize: React.Dispatch<React.SetStateAction<number>>;
    error: string;
  };
}
export { useCollection };
