import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { appUser, type User } from './auth';
import { supabase, call } from './supabase';
import type { Conversation, Account, Template, Member, Notice, Message, Role } from './types';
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
  let q = supabase
    .from('records')
    .select('id,data')
    .eq('workspace_id', p[1])
    .eq('collection', p.length > 4 ? p[4] : p[2])
    .eq('parent_id', p.length > 4 ? p[3] : '');
  if (assigned) q = q.eq('data->>assignedTo', assigned);
  if (sort) q = q.order('data->' + sort, { ascending: false });
  return q.limit(pageSize);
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
        setItems(
          (data || []).map((r: any) =>
            r.data
              ? { ...r.data, id: r.id }
              : path.startsWith('users/')
                ? { id: r.workspace_id, name: r.workspaces?.name, role: r.role }
                : { id: r.user_id, ...r },
          ) as T[],
        );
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
  const accounts = useCollection<Account>(base && base + '/accounts');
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
    accounts: Account[];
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
