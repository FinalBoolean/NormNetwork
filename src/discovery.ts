import type { HiddenReason } from "./profile.js";

export interface DiscoveryPerson {
  profileId: number;
  username: string;
  /** False for "Only me" profiles: only the username is shared, and /users/:username is closed. */
  profileOpen: boolean;
  class?: string;
  major?: string;
  /** Omitted when the student doesn't share it with this viewer. */
  age?: number;
  /** Omitted when the student doesn't share it with this viewer. */
  bio?: string | null;
  profilePicture: string | null;
  connection: "none" | "sent" | "incoming" | "friends";
  requestId: number | null;
}

export interface DiscoveryData {
  people: DiscoveryPerson[];
  query: string;
  page: number;
  hasNext: boolean;
  hasProfile: boolean;
  /** Why nobody can find the viewer here, or null when they can be found. */
  hiddenFromOthers: HiddenReason;
}

export interface ConnectionsData {
  incoming: DiscoveryPerson[];
  outgoing: DiscoveryPerson[];
  friends: DiscoveryPerson[];
  hasProfile: boolean;
}
