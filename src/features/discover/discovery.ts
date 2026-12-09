import type { HiddenReason } from "../profile/profile.js";

/** Where the viewer stands with another student. */
export type ConnectionStatus = "none" | "sent" | "incoming" | "friends";

/**
 * Everything a Connect control needs about the other student: who they are,
 * and whether the viewer can connect, already asked, was asked, or is friends.
 */
export interface ConnectionTarget {
  profileId: number;
  username: string;
  connection: ConnectionStatus;
  /** The pending request between the two students, if there is one. */
  requestId: number | null;
}

/** Connect control on /users/:username. */
export interface Relationship extends ConnectionTarget {
  /** False when the viewer hasn't saved a main profile, so Connect can't work yet. */
  hasProfile: boolean;
}

export interface DiscoveryPerson extends ConnectionTarget {
  /** False for "Only me" or paused profiles: only the username is shared, and /users/:username is closed. */
  profileOpen: boolean;
  class?: string;
  major?: string;
  /** Omitted when the student doesn't share it with this viewer. */
  age?: number;
  /** Omitted when the student doesn't share it with this viewer. */
  bio?: string | null;
  profilePicture: string | null;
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
