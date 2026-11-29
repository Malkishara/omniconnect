export type Platform = 'whatsapp' | 'facebook' | 'instagram';
export type Role = 'admin' | 'marketing' | 'agent' | 'analyst';
export interface Conversation {
  id: string;
  audienceCount?: number | null;
  audienceSource?: string;
  accountId: string;
  accountName: string;
  platform: Platform;
  kind: 'message' | 'comment';
  author: string;
  preview: string;
  status: 'open' | 'pending' | 'resolved' | 'archived';
  assignedTo: string | null;
  priority: boolean;
  unreadCount: number;
  answered: boolean;
  createdAt: number;
  lastActivityAt: number;
  lastInboundAt: number;
  originalUrl?: string;
  context?: {
    title: string;
    history?: string;
  };
  firstResponseAt?: number;
  resolvedAt?: number;
  uncertainReply?: boolean;
  repliesComplete?: boolean;
  repliesLoadedAt?: number;
}
export interface Message {
  id: string;
  content: string;
  author: string;
  direction: 'inbound' | 'outbound';
  sentAt: number;
  deliveryStatus?: string;
  attachments?: { url?: string; path?: string; type: string; name?: string; blocked?: boolean }[];
}
export interface ConnectedAccount {
  id: string;
  platform: Platform;
  name: string;
  externalId: string;
  status: string;
  lastSyncAt?: number;
  error?: string;
  lastSyncError?: string;
  syncedCount?: number;
  capabilities: { comments: boolean; messages: boolean; reply: boolean };
}
export interface WorkspaceRow {
  id: string;
  name: string;
  support_email: string | null;
  website: string | null;
  description: string;
}
export interface WorkspaceMemberRow {
  workspace_id: string;
  user_id: string;
  role: Role;
  name: string;
  email: string;
}
export interface ConnectedAccountRow {
  id: string;
  workspace_id: string;
  platform: Platform;
  external_id: string;
  name: string;
  status: string;
  capabilities: ConnectedAccount['capabilities'];
  last_sync_at: string | null;
  error: string | null;
  last_sync_error: string | null;
  synced_count: number | null;
}
export interface ConversationRow {
  id: string;
  workspace_id: string;
  account_id: string;
  external_conversation_id: string;
  external_id: string;
  recipient_id: string | null;
  kind: Conversation['kind'];
  author: string;
  preview: string;
  status: Conversation['status'];
  assigned_to: string | null;
  priority: boolean;
  unread_count: number;
  answered: boolean;
  created_at: string;
  last_activity_at: string;
  last_inbound_at: string;
  audience_count: number | null;
  audience_source: string | null;
  original_url: string | null;
  context: Conversation['context'] | null;
  first_response_at: string | null;
  resolved_at: string | null;
  uncertain_reply: boolean;
  replies_complete: boolean;
  replies_loaded_at: string | null;
}
export interface MessageRow {
  id: string;
  workspace_id: string;
  conversation_id: string;
  account_id: string;
  external_message_id: string;
  content: string;
  author: string;
  direction: Message['direction'];
  sent_at: string;
  delivery_status: string | null;
  attachments: NonNullable<Message['attachments']>;
}
export interface NoteRow {
  id: string;
  workspace_id: string;
  conversation_id: string;
  author_id: string | null;
  author_name: string;
  content: string;
  created_at: string;
}
export interface SavedReplyRow extends Template {
  workspace_id: string;
  created_at: string;
  updated_at: string;
}
export interface NotificationRow {
  id: string;
  workspace_id: string;
  conversation_id: string;
  message_id: string;
  platform: Platform;
  title: string;
  read: boolean;
  created_at: string;
}
export interface AuditLogRow {
  id: string;
  workspace_id: string;
  user_id: string | null;
  action: string;
  target: string;
  created_at: string;
}
export interface Template {
  id: string;
  title: string;
  content: string;
  category: string;
}
export interface Member {
  id: string;
  name: string;
  email: string;
  role: Role;
}
export interface Notice {
  id: string;
  title: string;
  platform: Platform;
  conversationId?: string;
  read: boolean;
  createdAt: number;
}
export const platforms: Platform[] = ['whatsapp', 'facebook', 'instagram'];
export const labels: Record<Platform, string> = {
  whatsapp: 'WhatsApp',
  facebook: 'Facebook',
  instagram: 'Instagram',
};
