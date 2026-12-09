// Shared by the browser and the server: what a Friend Finder card shows about a student.
import type { HiddenField, HiddenReason } from "../../profile/profile.js";
import type { ConnectionTarget } from "../../discover/discovery.js";

/** Most students shown on one finder page. */
export const FINDER_LIMIT = 20;
/** Longest search text accepted in ?q=. */
export const FRIEND_SEARCH_MAX = 100;

/** Public profile fields, already filtered by the student's privacy settings. */
export interface FriendCandidate extends ConnectionTarget {
  kind: "friends";
  class: string;
  major: string;
  profilePicture: string | null;
  age?: number;
  bio?: string | null;
  hidden: HiddenField[];
  /** Interests this student has in common with the viewer. */
  shared: string[];
  interests: string[];
  /** Places they like to go. */
  hangouts: string[];
}

export type FinderCandidate = FriendCandidate;

/** What the Friend Finder page receives from the server. */
export interface FinderData {
  /** False for logged-out visitors, who see a sign-in prompt instead of students. */
  signedIn: boolean;
  /** False when the viewer hasn't saved a main profile, so Connect can't work yet. */
  hasProfile: boolean;
  candidates: FinderCandidate[];
  /** Search text from ?q= */
  q?: string;
  /** Interest filter from ?interest= */
  interest?: string;
  /** The viewer's own interests, offered as quick filters. */
  myInterests?: string[];
  /** Whether other students can find the viewer on the Friend Finder. */
  discoverable?: boolean;
  /** Whether the viewer has saved interests on a friend profile. */
  hasFriendProfile?: boolean;
  hiddenFromOthers?: HiddenReason;
}

/** Link to the Friend Finder with the given filters. */
export function friendFinderHref({
  q = "",
  interest = "",
  sent = false,
}: {
  q?: string;
  interest?: string;
  sent?: boolean;
}) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (interest) params.set("interest", interest);
  if (sent) params.set("sent", "1");
  const query = params.toString();
  return query ? `/finder/friends?${query}` : "/finder/friends";
}
