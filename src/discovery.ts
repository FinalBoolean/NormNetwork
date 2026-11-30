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
  /** The viewer's own profile is "Only me", so nobody can find them here. */
  hiddenFromOthers: boolean;
}

export interface ConnectionsData {
  incoming: DiscoveryPerson[];
  outgoing: DiscoveryPerson[];
  friends: DiscoveryPerson[];
  hasProfile: boolean;
}
