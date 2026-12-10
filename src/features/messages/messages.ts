// Shared by the browser and the server: what the messages page shows and accepts.
import type { DiscoveryPerson } from "../discover/discovery.js";

export const MESSAGE_MAX = 2000;
/** Most recent messages shown in a conversation. */
export const CONVERSATION_LIMIT = 50;

export interface ChatMessage {
  id: number;
  /** The viewer sent it. */
  mine: boolean;
  /** The decrypted text, or null when it couldn't be decrypted (changed or wrong key). */
  body: string | null;
  sentAt: string;
  /** "3:05 PM" or "Dec 9, 3:05 PM", worked out on the server so the browser renders the same text. */
  sentLabel: string;
}

/** A friend in the conversation list. */
export interface ChatFriend {
  username: string;
  href: string;
}

export interface ConversationData {
  friend: DiscoveryPerson;
  messages: ChatMessage[];
  /** There are older messages than the ones shown. */
  hasOlder: boolean;
  /** False while the friend's profile is paused. */
  canSend: boolean;
  /** Everyone the viewer can message, for switching conversations. */
  friends: ChatFriend[];
}
