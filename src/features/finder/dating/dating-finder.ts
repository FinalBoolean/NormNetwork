// Shared by the browser and the server: what the Dating finder shows.
import type { HiddenReason } from "../../profile/profile.js";

/** Most students sent to the page at once; the page shows them one at a time. */
export const DATING_FINDER_LIMIT = 20;

/**
 * Where the looking student stands:
 * - ready: they can like and pass
 * - no_profile: they haven't saved a main profile
 * - too_young: dating is only for students MIN_DATING_AGE and older
 * - needs_setup: no dating preferences yet, or Dating is turned off
 */
export type DatingStatus = "ready" | "no_profile" | "too_young" | "needs_setup";

/** One student on a dating card, already filtered by their privacy settings. */
export interface DatingCandidate {
  userId: number;
  username: string;
  /** Left out when they hide their age */
  age?: number;
  pronouns?: string;
  class: string;
  major: string;
  bio?: string | null;
  profilePicture: string | null;
  /** One of DATING_GOALS */
  lookingFor: string;
  /** From their friend profile, if they have one */
  interests: string[];
}

export interface DatingMatch {
  userId: number;
  username: string;
  profilePicture: string | null;
}

export interface DatingFinderData {
  status: DatingStatus;
  candidates: DatingCandidate[];
  matches: DatingMatch[];
  /** Username of the student the viewer just matched with, for the match banner */
  matchedWith?: string;
  /** The viewer's own goal, so cards can point out a shared one */
  myLookingFor?: string;
  hiddenFromOthers: HiddenReason;
}
