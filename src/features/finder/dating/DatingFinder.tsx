import type { ReactNode } from "react";
import {
  BottomNav,
  FinderSidebar,
  HiddenProfileNotice,
  ModeTabs,
  TopNav,
  type SessionUser,
} from "../../../app/AppShell.js";
import { MIN_DATING_AGE } from "../../profile/companions/companions.js";
import { messagesHref } from "../../messages/messages.js";
import { CandidatePhoto, candidateName, profileHref } from "../FinderCards.js";
import type { DatingCandidate, DatingFinderData, DatingMatch } from "./dating-finder.js";

type DatingFinderProps = {
  currentUser?: SessionUser | null;
  currentPath?: string;
  datingFinder?: DatingFinderData;
};

const EMPTY: DatingFinderData = {
  status: "needs_setup",
  candidates: [],
  matches: [],
  hiddenFromOthers: null,
};

function DecisionForm({
  person,
  action,
  className,
  label,
  children,
}: {
  person: { userId: number; username: string };
  action: "like" | "pass";
  className: string;
  label?: string;
  children: ReactNode;
}) {
  return (
    <form method="post" action={`/finder/dating/${person.userId}/${action}`} className="dating-form">
      <button
        type="submit"
        className={className}
        aria-label={label ?? `${action === "like" ? "Like" : "Pass on"} ${person.username}`}
      >
        {children}
      </button>
    </form>
  );
}

function DatingCard({ person, myLookingFor }: { person: DatingCandidate; myLookingFor?: string }) {
  const sameGoal = person.lookingFor === myLookingFor;
  const meta = [person.pronouns, person.class, person.major].filter(Boolean).join(" · ");
  return (
    <>
      <article className="finder-card">
        <div className="finder-card-photo">
          <CandidatePhoto candidate={person} />
          <div className="finder-card-scrim" aria-hidden="true" />
          {sameGoal && (
            <p className="finder-shared-pill">
              <img src="/assets/finder/sidebar-dating.svg" alt="" width={15} height={15} aria-hidden="true" />
              You both want: {person.lookingFor}
            </p>
          )}
          <div className="finder-card-mobile-copy">
            <div className="finder-name-row">
              <h2>{candidateName(person)}</h2>
              <a href={profileHref(person)} aria-label="Open profile">
                <img src="/assets/finder/arrow-up-right.svg" alt="" width={24} height={24} />
              </a>
            </div>
            <p className="finder-meta-light">{meta}</p>
            {person.bio && <p className="finder-bio-light">“{person.bio}”</p>}
          </div>
        </div>

        <div className="finder-card-body">
          <div className="finder-card-info">
            <p className="finder-verified">
              <img src="/assets/finder/verified.svg" alt="" width={17} height={17} aria-hidden="true" />
              Verified Niner
            </p>
            <div className="finder-identity">
              <h2>{candidateName(person)}</h2>
              <p>{meta}</p>
            </div>
            {person.bio && <p className="finder-bio">“{person.bio}”</p>}
            <div className="finder-bond">
              <p className="finder-bond-label">LOOKING FOR</p>
              <div className="finder-interest-row">
                <span>{person.lookingFor}</span>
              </div>
            </div>
            {person.interests.length > 0 && (
              <div className="finder-bond">
                <p className="finder-bond-label">INTO</p>
                <div className="finder-interest-row">
                  {person.interests.map((tag) => (
                    <span key={tag}>{tag}</span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="finder-actions-desktop">
            <div className="finder-action-row">
              <DecisionForm person={person} action="pass" className="finder-btn finder-btn-secondary">
                <img src="/assets/finder/pass.svg" alt="" width={20} height={20} />
                Pass
              </DecisionForm>
              <DecisionForm person={person} action="like" className="finder-btn finder-btn-primary">
                <img src="/assets/finder/sidebar-dating-active.svg" alt="" width={20} height={20} />
                Like
              </DecisionForm>
              <a href={profileHref(person)} className="finder-btn finder-btn-secondary">
                <img src="/assets/finder/profile-info.svg" alt="" width={20} height={20} />
                Profile
              </a>
            </div>
            <p className="finder-note">
              <img src="/assets/finder/shield-note.svg" alt="" width={16} height={16} aria-hidden="true" />
              They only find out you liked them if they like you back.
            </p>
          </div>
        </div>
      </article>

      <div className="finder-actions-mobile">
        <div className="finder-swipe">
          <div className="finder-swipe-action">
            <DecisionForm person={person} action="pass" className="finder-icon-btn">
              <img src="/assets/finder/pass.svg" alt="" width={25} height={25} />
            </DecisionForm>
            <span>Pass</span>
          </div>
          <div className="finder-swipe-action">
            <DecisionForm person={person} action="like" className="finder-icon-btn finder-icon-btn-primary">
              <img src="/assets/finder/sidebar-dating-active.svg" alt="" width={28} height={28} />
            </DecisionForm>
            <span className="is-emphasis">Like</span>
          </div>
          <div className="finder-swipe-action">
            <a href={profileHref(person)} className="finder-icon-btn" aria-label="Profile">
              <img src="/assets/finder/profile-info.svg" alt="" width={24} height={24} />
            </a>
            <span>Profile</span>
          </div>
        </div>
        <p className="finder-note finder-note-center">
          <img src="/assets/finder/shield-note.svg" alt="" width={12} height={12} aria-hidden="true" />
          They only find out you liked them if they like you back.
        </p>
      </div>
    </>
  );
}

function Matches({ matches }: { matches: DatingMatch[] }) {
  if (!matches.length) return null;
  return (
    <section className="dating-matches" aria-labelledby="dating-matches-title">
      <h2 id="dating-matches-title">Your matches</h2>
      <ul>
        {matches.map((match) => (
          <li key={match.userId}>
            <a href={profileHref(match)} className="dating-match-person">
              {match.profilePicture ? (
                <img
                  className="dating-match-photo"
                  src={match.profilePicture}
                  alt=""
                  width={44}
                  height={44}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <span className="dating-match-photo dating-match-initials" aria-hidden="true">
                  {match.username.slice(0, 2).toUpperCase()}
                </span>
              )}
              {match.username}
            </a>
            <div className="dating-match-actions">
              <a
                className="finder-btn finder-btn-primary dating-message-btn"
                href={messagesHref(match.username)}
                aria-label={`Message ${match.username}`}
              >
                Message
              </a>
              <DecisionForm
                person={match}
                action="pass"
                className="dating-unmatch"
                label={`Unmatch with ${match.username}`}
              >
                Unmatch
              </DecisionForm>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function DatingFinderPage({
  currentUser: user,
  currentPath = "",
  datingFinder = EMPTY,
}: DatingFinderProps) {
  const { status, candidates, matches, matchedWith, myLookingFor } = datingFinder;
  const current = candidates[0];

  return (
    <div className="app-shell finder-page">
      <TopNav user={user} currentPath={currentPath} />

      <div className="finder-workspace">
        <FinderSidebar mode="dating" />

        <main className="finder-main">
          <header className="finder-heading">
            <p className="finder-eyebrow">DATING</p>
            <div className="finder-title-row">
              <h1>Meet someone new.</h1>
            </div>
            <p className="finder-subhead">
              You only see people who fit your preferences, and who you fit too.
            </p>
          </header>

          <ModeTabs mode="dating" />

          {status === "no_profile" && (
            <div className="discovery-profile-prompt">
              <div>
                <h2>Let people get to know you.</h2>
                <p>Create your profile before you set up dating.</p>
              </div>
              <a className="finder-btn finder-btn-primary" href="/profile">
                Create your profile
              </a>
            </div>
          )}

          {status === "too_young" && (
            <section className="discovery-empty">
              <h2>{`Dating is only open to students ${MIN_DATING_AGE} and older.`}</h2>
              <p>You can still meet friends, study partners, and teammates.</p>
              <a className="finder-btn finder-btn-secondary" href="/finder/friends">
                Find friends
              </a>
            </section>
          )}

          {status === "needs_setup" && (
            <section className="discovery-empty">
              <h2>Set up dating to start matching.</h2>
              <p>
                Tell us who you’re interested in and what you’re looking for. Only you
                can see your preferences.
              </p>
              <a className="finder-btn finder-btn-primary" href="/profile/dating">
                Set up dating
              </a>
            </section>
          )}

          {status === "ready" && (
            <>
              <HiddenProfileNotice reason={datingFinder.hiddenFromOthers} place="Dating" />

              {matchedWith && (
                <div className="dating-match-banner" role="status">
                  <img src="/assets/finder/sidebar-dating-active.svg" alt="" width={28} height={28} aria-hidden="true" />
                  <div>
                    <h2>It’s a match!</h2>
                    <p>You and {matchedWith} like each other.</p>
                  </div>
                  <div className="dating-match-actions">
                    <a className="finder-btn finder-btn-primary" href={messagesHref(matchedWith)}>
                      Send a message
                    </a>
                    <a className="finder-btn finder-btn-secondary" href={profileHref({ username: matchedWith })}>
                      View profile
                    </a>
                  </div>
                </div>
              )}

              {current ? (
                <DatingCard person={current} myLookingFor={myLookingFor} />
              ) : (
                <section className="discovery-empty">
                  <h2>You’ve seen everyone for now.</h2>
                  <p>Check back later, or widen your age range to meet more people.</p>
                  <a className="finder-btn finder-btn-secondary" href="/profile/dating">
                    Edit your preferences
                  </a>
                </section>
              )}

              <Matches matches={matches} />
            </>
          )}
        </main>
      </div>

      <BottomNav currentPath={currentPath} />
    </div>
  );
}
