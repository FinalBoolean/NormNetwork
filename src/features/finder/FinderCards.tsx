import { useState } from "react";
import type { FinderCandidate, FinderData } from "./friends/finder.js";

export const EMPTY_FINDER: FinderData = {
  signedIn: false,
  hasProfile: false,
  candidates: [],
};

/** Steps through candidates one card at a time; Pass only hides a card for this visit. */
export function useCandidates<T extends FinderCandidate>(candidates: T[]) {
  const [index, setIndex] = useState(0);
  return {
    current: candidates[index] as T | undefined,
    pass: () => setIndex((i) => i + 1),
  };
}

export function candidateName(candidate: { username: string; age?: number }) {
  return candidate.age === undefined
    ? candidate.username
    : `${candidate.username}, ${candidate.age}`;
}

export function profileHref(candidate: { username: string }) {
  return `/users/${encodeURIComponent(candidate.username)}`;
}

export function CandidatePhoto({
  candidate,
}: {
  candidate: { username: string; profilePicture: string | null };
}) {
  const [failed, setFailed] = useState(false);
  return candidate.profilePicture && !failed ? (
    <img
      src={candidate.profilePicture}
      alt=""
      className="finder-card-img"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  ) : (
    <span
      className="finder-card-img person-avatar-placeholder"
      aria-hidden="true"
    >
      {candidate.username.slice(0, 2).toUpperCase()}
    </span>
  );
}

/**
 * Everything a finder shows instead of, or above, a student's card: the
 * sent notice, the sign-in and profile prompts, and the empty state.
 */
export function FinderStatus({
  finder,
  notice,
  hasCurrent,
  path,
  noun,
  filtered = false,
}: {
  finder: FinderData;
  notice?: string;
  hasCurrent: boolean;
  path: string;
  noun: string;
  /** A search or filter is on, so an empty page means "no matches". */
  filtered?: boolean;
}) {
  const reachedEnd = finder.candidates.length > 0 && !hasCurrent;
  return (
    <>
      {notice && (
        <p className="profile-saved-notice" role="status">
          {notice}
        </p>
      )}
      {!finder.signedIn ? (
        <section className="discovery-empty">
          <h2>Log in to meet {noun}.</h2>
          <p>Only signed-in UNC Charlotte students can see who’s here.</p>
          <a
            className="finder-btn finder-btn-primary"
            href={`/login?next=${encodeURIComponent(path)}`}
          >
            Log in
          </a>
        </section>
      ) : (
        <>
          {!finder.hasProfile && (
            <div className="discovery-profile-prompt">
              <div>
                <h2>Let people get to know you.</h2>
                <p>Create your profile to send connection requests.</p>
              </div>
              <a className="finder-btn finder-btn-primary" href="/profile">
                Create your profile
              </a>
            </div>
          )}
          {!hasCurrent && (
            <section className="discovery-empty">
              <h2>
                {reachedEnd
                  ? "You’ve seen everyone for now."
                  : filtered
                    ? "No one matches those filters yet."
                    : `No ${noun} yet.`}
              </h2>
              <p>
                {reachedEnd
                  ? "Check back later, or look around Discover."
                  : filtered
                    ? "Try another interest or search."
                    : "When students turn this on in their profile, they’ll show up here."}
              </p>
              <a
                className="finder-btn finder-btn-secondary"
                href={reachedEnd ? path : filtered ? "/finder/friends" : "/discover"}
              >
                {reachedEnd ? "Start over" : filtered ? "See everyone" : "Browse Discover"}
              </a>
            </section>
          )}
        </>
      )}
    </>
  );
}
