import type { Profile, PublicProfile } from "../features/profile/profile.js";
import type {
  CompanionType,
  DatingPreferences,
  FriendProfile,
  GamingProfile,
  StudyProfile,
} from "../features/profile/companions/companions.js";
import type { StudyFinderData } from "../features/finder/study/study-finder.js";
import type { GamingFinderData } from "../features/finder/gaming/gaming-finder.js";
import type { DatingFinderData } from "../features/finder/dating/dating-finder.js";
import type { FinderData } from "../features/finder/friends/finder.js";
import type { ConnectionsData, DiscoveryData, Relationship } from "../features/discover/discovery.js";
import JoinAuthPage from "../features/auth/JoinAuthPage.js";
import FriendFinderPage from "../features/finder/friends/FriendFinder.js";
import StudyFinderPage from "../features/finder/study/StudyFinder.js";
import GamingFinderPage from "../features/finder/gaming/GamingFinder.js";
import DatingFinderPage from "../features/finder/dating/DatingFinder.js";
import ProfilePageView from "../features/profile/ProfilePage.js";
import UserPage from "../features/profile/UserPage.js";
import ThreadsPageView, { ThreadFormPage, ThreadPage } from "../features/threads/ThreadsPage.js";
import type { ThreadDetailData, ThreadListData } from "../features/threads/threads.js";
import FriendsPageView from "../features/friends/FriendsPage.js";
import DiscoverPage from "../features/discover/DiscoverPage.js";
import HomePage from "../features/site/HomePage.js";
import ErrorPage from "../features/site/ErrorPage.js";
import AccountPage, { type AccountData } from "../features/account/AccountPage.js";
import LegalPage from "../features/site/LegalPage.js";
import MessagesPage from "../features/messages/MessagesPage.js";
import ConversationPage from "../features/messages/ConversationPage.js";
import type { ConversationData, MessagesInboxData } from "../features/messages/messages.js";
import {
  CompanionTypesPage,
  DatingPreferencesPage,
  FriendProfilePage,
  GamingProfilePage,
  StudyProfilePage,
} from "../features/profile/companions/CompanionPages.js";

export interface SessionUser {
  id: number;
  username: string;
  email: string;
  /** Color theme from the profile page; missing means "system". */
  theme?: "system" | "light" | "dark";
}

export interface PageProps {
  discovery?: DiscoveryData;
  connections?: ConnectionsData;
  profile?: Profile | null;
  person?: PublicProfile;
  /** Connect control on another student's profile page. */
  relationship?: Relationship;
  editingProfile?: boolean;
  companionTypes?: CompanionType[];
  friendProfile?: FriendProfile | null;
  studyProfile?: StudyProfile | null;
  gamingProfile?: GamingProfile | null;
  datingPreferences?: DatingPreferences | null;
  finder?: FinderData;
  studyFinder?: StudyFinderData;
  gamingFinder?: GamingFinderData;
  datingFinder?: DatingFinderData;
  threads?: ThreadListData;
  thread?: ThreadDetailData;
  threadForm?: { mode: "new" | "edit"; threadId?: number; hasProfile: boolean };
  account?: AccountData;
  /** Direct messages inbox (/messages). */
  messages?: MessagesInboxData;
  /** One conversation (/messages/:username). */
  conversation?: ConversationData;
  /** The ?before= message id while reading an older page of a conversation. */
  before?: number;
  /** One-click demo log-in for class presentations (DEMO_MODE=1). */
  demo?: { username: string; password: string };
  /** Shown on the policy pages; from CONTACT_EMAIL. */
  contactEmail?: string | null;
  page: string;

  title: string;

  currentPath?: string;

  currentUser?: SessionUser | null;

  values?: Record<string, string>;

  errors?: Record<string, string>;

  next?: string;

  notice?: string;

  description?: string;

  status?: number;

  message?: string;
}

export default function App(props: PageProps) {
  const { page, currentUser: user, currentPath = "" } = props;

  if (page === "signup" || page === "login") {
    return <JoinAuthPage {...props} />;
  }

  // Figma landing (Join Norm's Network) is the logged-out home.
  if (page === "home" && !user) {
    return <JoinAuthPage {...props} page="signup" />;
  }

  if (page === "home" && user) {
    return <HomePage {...props} />;
  }

  if (page === "friend_finder") {
    return <FriendFinderPage {...props} />;
  }

  if (page === "discover") {
    return <DiscoverPage {...props} />;
  }

  if (page === "study_finder") {
    return <StudyFinderPage {...props} />;
  }

  if (page === "gaming_finder") {
    return <GamingFinderPage {...props} />;
  }

  if (page === "dating_finder") {
    return <DatingFinderPage {...props} />;
  }

  if (page === "profile") {
    return <ProfilePageView {...props} />;
  }

  if (page === "user") {
    return <UserPage {...props} />;
  }

  if (page === "companions") {
    return <CompanionTypesPage {...props} />;
  }

  if (page === "friend_profile") {
    return <FriendProfilePage {...props} />;
  }

  if (page === "study_profile") {
    return <StudyProfilePage {...props} />;
  }

  if (page === "gaming_profile") {
    return <GamingProfilePage {...props} />;
  }

  if (page === "dating_preferences") {
    return <DatingPreferencesPage {...props} />;
  }

  if (page === "threads") {
    return <ThreadsPageView {...props} />;
  }

  if (page === "thread") {
    return <ThreadPage {...props} />;
  }

  if (page === "thread_form") {
    return <ThreadFormPage {...props} />;
  }

  if (page === "friends") {
    return <FriendsPageView {...props} />;
  }

  if (page === "messages") {
    return <MessagesPage {...props} />;
  }

  if (page === "conversation") {
    return <ConversationPage {...props} />;
  }

  if (page === "account") {
    return <AccountPage {...props} />;
  }

  if (page === "guidelines" || page === "privacy" || page === "terms") {
    return <LegalPage {...props} />;
  }

  if (page === "error") {
    return <ErrorPage status={props.status} message={props.message} />;
  }

  // Fallback for any leftover placeholder pages — keep the Join theme.
  return (
    <div className="join-page error-page">
      <header className="join-nav">
        <a className="join-brand" href="/">
          <span className="join-brand-emblem" aria-hidden="true">
            <img
              src="/assets/join/brand-network.svg"
              alt=""
              width={25}
              height={25}
            />
          </span>
          <span>norm’s network</span>
        </a>
        <a className="join-btn join-btn-secondary" href="/">
          Back to home
        </a>
      </header>
      <main className="error-workspace">
        <section className="error-card">
          <span className="error-badge">Coming soon</span>
          <h1>{props.title}</h1>
          <p className="error-message">{props.description}</p>
          <a className="join-btn join-btn-primary error-action-btn" href="/">
            Back to home
          </a>
        </section>
      </main>
    </div>
  );
}
