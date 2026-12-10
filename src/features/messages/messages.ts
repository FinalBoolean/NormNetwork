// Direct messages between friends and dating matches. Shared types for the routes, queries, and pages.
// Tables: conversations, messages (migration 023)

/** Longest message, in characters after trimming. Checked by migration 023 too. */
export const MESSAGE_BODY_MAX = 2000;
/** Messages shown per conversation page; older ones load with ?before=<message id>. */
export const MESSAGES_PAGE_SIZE = 50;

/** The other student in a conversation. Username is always shown; photo and profile link follow their privacy settings. */
export interface MessagePerson {
  profileId: number;
  username: string;
  /** Null when hidden by privacy settings or not set. */
  photo: string | null;
  /** `/users/:username` when the viewer may open their profile, else null. */
  profileHref: string | null;
}

export interface DirectMessage {
  id: number;
  body: string;
  fromMe: boolean;
  /** ISO 8601 timestamp. */
  createdAt: string;
  /** Short relative time, e.g. "5m ago" (timeAgo from threads/queries). */
  ago: string;
}

export interface ConversationSummary {
  id: number;
  with: MessagePerson;
  lastMessage: DirectMessage | null;
  /** Messages from the other student the viewer hasn't opened yet. */
  unread: number;
  canSend: boolean;
}

/** GET /messages */
export interface MessagesInboxData {
  hasProfile: boolean;
  /** Most recent activity first. */
  conversations: ConversationSummary[];
  /** Friends the viewer has no conversation with yet, to start one. Sorted by username. */
  friends: MessagePerson[];
  /** Dating matches (who aren't also friends) the viewer has no conversation with yet. Sorted by username. */
  matches: MessagePerson[];
  totalUnread: number;
}

/** GET /messages/:username */
export interface ConversationData {
  with: MessagePerson;
  /** Null until the first message is sent. */
  conversationId: number | null;
  /** Oldest first. At most MESSAGES_PAGE_SIZE. */
  messages: DirectMessage[];
  /** Link to the previous page (`/messages/:username?before=<id>`), or null. */
  olderHref: string | null;
  canSend: boolean;
  /** Why the viewer can't send, shown above a disabled form. Null when canSend. */
  cannotSendReason: string | null;
}

export const messagesHref = (username: string) => `/messages/${encodeURIComponent(username)}`;
