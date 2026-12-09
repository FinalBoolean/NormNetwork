import {
  BottomNav,
  FinderSidebar,
  HiddenProfileNotice,
  ModeTabs,
  TopNav,
  type SessionUser,
} from "../../../app/AppShell.js";
import {
  FRIEND_SEARCH_MAX,
  friendFinderHref,
  type FinderData,
  type FriendCandidate,
} from "./finder.js";
import { ConnectionActions } from "../../friends/ConnectionActions.js";
import {
  CandidatePhoto,
  EMPTY_FINDER,
  FinderStatus,
  candidateName,
  profileHref,
  useCandidates,
} from "../FinderCards.js";

type FriendFinderProps = {
  currentUser?: SessionUser | null;
  currentPath?: string;
  finder?: FinderData;
  notice?: string;
};

export default function FriendFinderPage({
  currentUser: user,
  currentPath = "",
  finder = EMPTY_FINDER,
  notice,
}: FriendFinderProps) {
  const { q = "", interest = "", myInterests = [] } = finder;
  const filtered = Boolean(q || interest);
  const path = friendFinderHref({ q, interest });
  // Connect comes back here with a notice; the student then drops out of the
  // finder because friends and pending requests aren't shown.
  const returnTo = friendFinderHref({ q, interest, sent: true });
  const chips =
    interest && !myInterests.some((mine) => mine.toLowerCase() === interest.toLowerCase())
      ? [...myInterests, interest]
      : myInterests;
  const { current, pass } = useCandidates(
    finder.candidates.filter(
      (candidate): candidate is FriendCandidate => candidate.kind === "friends",
    ),
  );
  const tags = current?.shared.length ? current.shared : current?.interests ?? [];

  return (
    <div className="app-shell finder-page">
      <TopNav user={user} currentPath={currentPath} />

      <div className="finder-workspace">
        <FinderSidebar mode="friends" />

        <main className="finder-main">
          <header className="finder-heading">
            <p className="finder-eyebrow">FRIEND FINDER</p>
            <div className="finder-title-row">
              <h1>Find your people.</h1>
              {finder.signedIn && (
                <a href="#friend-search" className="finder-filters-icon" aria-label="Search and filters">
                  <img src="/assets/finder/filters.svg" alt="" width={22} height={22} />
                </a>
              )}
            </div>
            <p className="finder-subhead">New faces. Same Niner spirit.</p>
          </header>

          <ModeTabs mode="friends" />

          {finder.signedIn && finder.hasProfile && (
            finder.hiddenFromOthers ? (
              <HiddenProfileNotice reason={finder.hiddenFromOthers} place="the Friend Finder" />
            ) : !finder.discoverable ? (
              <div className="alert alert-info" role="status">
                Other students can't find you here yet.{" "}
                <a href="/profile/friends">Set up your friend profile</a> to add your
                interests and appear in the Friend Finder.
              </div>
            ) : (
              !finder.hasFriendProfile && (
                <div className="alert alert-info" role="status">
                  <a href="/profile/friends">Add your interests</a> so people can see
                  what you have in common.
                </div>
              )
            )
          )}

          {finder.signedIn && (
            <>
              <form
                className="finder-search"
                id="friend-search"
                method="get"
                action="/finder/friends"
                role="search"
              >
                {interest && <input type="hidden" name="interest" value={interest} />}
                <label htmlFor="friend-search-q" className="sr-only">
                  Search for friends
                </label>
                <input
                  id="friend-search-q"
                  name="q"
                  type="search"
                  defaultValue={q}
                  maxLength={FRIEND_SEARCH_MAX}
                  placeholder="Interest, major, or a place you like to go"
                />
                <button type="submit" className="finder-btn finder-btn-primary">
                  Search
                </button>
              </form>

              <nav className="finder-filters" aria-label="Filter by interest">
                <div className="finder-filter-chips">
                  <a
                    className={`finder-chip${interest ? "" : " is-active"}`}
                    href={friendFinderHref({ q })}
                    aria-current={interest ? undefined : "true"}
                  >
                    <img
                      src={interest ? "/assets/finder/sparkles.svg" : "/assets/finder/sparkles-white.svg"}
                      alt=""
                      width={15}
                      height={15}
                      aria-hidden="true"
                    />
                    For you
                  </a>
                  {chips.map((name) => {
                    const active = interest.toLowerCase() === name.toLowerCase();
                    return (
                      <a
                        key={name}
                        className={`finder-chip${active ? " is-active" : ""}`}
                        href={friendFinderHref({ q, interest: name })}
                        aria-current={active ? "true" : undefined}
                      >
                        {name}
                      </a>
                    );
                  })}
                </div>
                {filtered && (
                  <a className="finder-all-filters" href="/finder/friends">
                    Clear filters
                  </a>
                )}
              </nav>
            </>
          )}

          <FinderStatus
            finder={finder}
            notice={notice}
            hasCurrent={!!current}
            path={path}
            noun="new friends"
            filtered={filtered}
          />

          {current && (
            <>
              <article className="finder-card" key={current.profileId}>
                <div className="finder-card-photo">
                  <CandidatePhoto candidate={current} />
                  <div className="finder-card-scrim" aria-hidden="true" />
                  {current.shared.length > 0 && (
                    <p className="finder-shared-pill">
                      <img
                        src="/assets/finder/sparkles-card.svg"
                        alt=""
                        width={15}
                        height={15}
                        aria-hidden="true"
                      />
                      {current.shared.length}{" "}
                      {current.shared.length === 1 ? "interest" : "interests"} in common
                    </p>
                  )}

                  <div className="finder-card-mobile-copy">
                    <p className="finder-verified finder-verified-light">
                      <img
                        src="/assets/finder/verified-white.svg"
                        alt=""
                        width={15}
                        height={15}
                        aria-hidden="true"
                      />
                      Verified Niner
                    </p>
                    <div className="finder-name-row">
                      <h2>{candidateName(current)}</h2>
                      <a href={profileHref(current)} aria-label="Open profile">
                        <img
                          src="/assets/finder/arrow-up-right.svg"
                          alt=""
                          width={24}
                          height={24}
                        />
                      </a>
                    </div>
                    <p className="finder-meta-light">
                      {current.class} · {current.major}
                    </p>
                    {current.bio && <p className="finder-bio-light">“{current.bio}”</p>}
                    {tags.length > 0 && (
                      <div className="finder-interest-row finder-interest-row-light">
                        {tags.map((tag) => (
                          <span key={tag}>{tag}</span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="finder-card-body">
                  <div className="finder-card-info">
                    <p className="finder-verified">
                      <img
                        src="/assets/finder/verified.svg"
                        alt=""
                        width={17}
                        height={17}
                        aria-hidden="true"
                      />
                      Verified Niner
                    </p>
                    <div className="finder-identity">
                      <h2>{candidateName(current)}</h2>
                      <p>
                        {current.class} · {current.major}
                      </p>
                    </div>
                    {current.bio && <p className="finder-bio">“{current.bio}”</p>}
                    {tags.length > 0 && (
                      <div className="finder-bond">
                        <p className="finder-bond-label">
                          {current.shared.length ? "WE COULD BOND OVER" : "INTO"}
                        </p>
                        <div className="finder-interest-row">
                          {tags.map((tag) => (
                            <span key={tag}>{tag}</span>
                          ))}
                        </div>
                      </div>
                    )}
                    {current.hangouts.length > 0 && (
                      <div className="finder-bond">
                        <p className="finder-bond-label">HANGS OUT AT</p>
                        <ul className="finder-hangouts">
                          {current.hangouts.map((place) => (
                            <li key={place}>
                              <img
                                src="/assets/finder/map-pin.svg"
                                alt=""
                                width={16}
                                height={16}
                                aria-hidden="true"
                              />
                              {place}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>

                  <div className="finder-actions-desktop">
                    <div className="finder-action-row">
                      <button
                        type="button"
                        className="finder-btn finder-btn-secondary"
                        onClick={pass}
                      >
                        <img src="/assets/finder/pass.svg" alt="" width={20} height={20} />
                        Pass
                      </button>
                      <ConnectionActions
                        person={current}
                        hasProfile={finder.hasProfile}
                        returnTo={returnTo}
                      >
                        <img src="/assets/finder/connect.svg" alt="" width={20} height={20} />
                        Connect
                      </ConnectionActions>
                      <a href={profileHref(current)} className="finder-btn finder-btn-secondary">
                        <img
                          src="/assets/finder/profile-info.svg"
                          alt=""
                          width={20}
                          height={20}
                        />
                        Profile
                      </a>
                    </div>
                    <p className="finder-note">
                      <img
                        src="/assets/finder/shield-note.svg"
                        alt=""
                        width={16}
                        height={16}
                        aria-hidden="true"
                      />
                      Real students. No dating pressure.
                    </p>
                  </div>
                </div>
              </article>

              <div className="finder-actions-mobile">
                <div className="finder-swipe">
                  <div className="finder-swipe-action">
                    <button
                      type="button"
                      className="finder-icon-btn"
                      aria-label="Pass"
                      onClick={pass}
                    >
                      <img src="/assets/finder/pass.svg" alt="" width={25} height={25} />
                    </button>
                    <span>Pass</span>
                  </div>
                  <div className="finder-swipe-action">
                    <ConnectionActions
                      person={current}
                      hasProfile={finder.hasProfile}
                      returnTo={returnTo}
                      className="finder-icon-btn finder-icon-btn-primary"
                    >
                      <img src="/assets/finder/connect.svg" alt="" width={28} height={28} />
                    </ConnectionActions>
                    <span className="is-emphasis">Connect</span>
                  </div>
                  <div className="finder-swipe-action">
                    <a
                      href={profileHref(current)}
                      className="finder-icon-btn"
                      aria-label="Profile"
                    >
                      <img
                        src="/assets/finder/profile-info.svg"
                        alt=""
                        width={24}
                        height={24}
                      />
                    </a>
                    <span>Profile</span>
                  </div>
                </div>
                <p className="finder-note finder-note-center">
                  <img
                    src="/assets/finder/shield-note.svg"
                    alt=""
                    width={12}
                    height={12}
                    aria-hidden="true"
                  />
                  Real students. No dating pressure.
                </p>
              </div>

              <div className="finder-guidance">
                <p>A new friendship starts with a hello.</p>
                <a href={profileHref(current)}>View {current.username}’s full profile →</a>
              </div>
            </>
          )}
        </main>
      </div>

      <BottomNav currentPath={currentPath} />
    </div>
  );
}
