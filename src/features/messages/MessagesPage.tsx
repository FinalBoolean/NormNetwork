// Direct messages inbox (/messages): conversations with friends and dating matches,
// newest activity first, and friends and matches the viewer hasn't messaged yet. Plain links only; no client script needed.
import type { PageProps } from "../../app/App.js";
import { BottomNav, PolicyLinks, TopNav } from "../../app/AppShell.js";
import {
  messagesHref,
  type ConversationSummary,
  type MessagePerson,
  type MessagesInboxData,
} from "./messages.js";

const EMPTY_INBOX: MessagesInboxData = {
  hasProfile: false,
  conversations: [],
  friends: [],
  matches: [],
  totalUnread: 0,
};

/** Longest last-message preview, in characters. */
const PREVIEW_MAX = 80;

const plural = (count: number, word: string, many = `${word}s`) =>
  `${count} ${count === 1 ? word : many}`;

/** One line of the last message, cut at a word boundary when it's long. */
function preview(body: string) {
  const line = body.replace(/\s+/g, " ").trim();
  if (line.length <= PREVIEW_MAX) return line;
  const cut = line.slice(0, PREVIEW_MAX);
  const space = cut.lastIndexOf(" ");
  return `${(space > PREVIEW_MAX / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

function Icon({ src, size = 16 }: { src: string; size?: number }) {
  return <img src={src} alt="" width={size} height={size} aria-hidden="true" />;
}

function Avatar({ person, small }: { person: MessagePerson; small?: boolean }) {
  const size = small ? 36 : 48;
  const className = `dm-avatar${small ? " dm-avatar-sm" : ""}`;
  return person.photo ? (
    <img
      className={className}
      src={person.photo}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      referrerPolicy="no-referrer"
    />
  ) : (
    <span className={`${className} dm-avatar-initials`} aria-hidden="true">
      {person.username.slice(0, 2).toUpperCase()}
    </span>
  );
}

function Notice({ notice }: { notice?: string }) {
  return notice ? (
    <p className="profile-saved-notice" role="status">
      {notice}
    </p>
  ) : null;
}

function ProfilePrompt() {
  return (
    <div className="discovery-profile-prompt dm-profile-prompt">
      <div>
        <h2>Create your profile to send messages.</h2>
        <p>Messages are between friends, so you need a profile before you can add friends and chat.</p>
      </div>
      <a className="finder-btn finder-btn-primary" href="/profile">
        Create your profile
      </a>
    </div>
  );
}

function MessagesSidebar({ totalUnread }: { totalUnread: number }) {
  return (
    <aside className="finder-sidebar dm-sidebar">
      <nav className="finder-sidebar-group" aria-label="Messages">
        <p className="finder-sidebar-label">MESSAGES</p>
        <a href="/messages" aria-current="page" className="finder-sidebar-link is-active">
          <Icon src="/assets/threads/chat.svg" size={20} />
          <span className="dm-link-label">Inbox</span>
          {totalUnread > 0 && (
            <span className="dm-count">
              {totalUnread}
              <span className="sr-only"> unread</span>
            </span>
          )}
        </a>
      </nav>

      <div className="finder-campus-card">
        <Icon src="/assets/finder/campus-shield.svg" size={26} />
        <p className="finder-campus-title">Keep it Niner.</p>
        <p className="finder-campus-body">
          Messages are only between friends and dating matches. Be kind and look out for each other.
        </p>
      </div>

      <PolicyLinks />
    </aside>
  );
}

function ConversationRow({ conversation }: { conversation: ConversationSummary }) {
  const { with: person, lastMessage, unread } = conversation;
  const unreadText = plural(unread, "unread message");
  return (
    <li className={`dm-conversation${unread > 0 ? " is-unread" : ""}`}>
      <a className="dm-conversation-link" href={messagesHref(person.username)}>
        <Avatar person={person} />
        <span className="dm-conversation-text">
          <span className="dm-conversation-top">
            <span className="dm-conversation-name">{person.username}</span>
            {lastMessage && (
              <time className="dm-conversation-ago" dateTime={lastMessage.createdAt}>
                {lastMessage.ago}
              </time>
            )}
          </span>
          <span className="dm-conversation-preview">
            {lastMessage ? (
              <>
                {lastMessage.fromMe && <span className="dm-preview-me">You: </span>}
                {preview(lastMessage.body)}
              </>
            ) : (
              <span className="dm-preview-empty">No messages yet</span>
            )}
          </span>
        </span>
        {unread > 0 && (
          <span className="dm-unread-badge">
            <span aria-hidden="true">{unread > 99 ? "99+" : unread}</span>
            <span className="sr-only">{unreadText}</span>
          </span>
        )}
      </a>
    </li>
  );
}

function FriendRow({ friend }: { friend: MessagePerson }) {
  return (
    <li className="dm-friend">
      <a className="dm-friend-link" href={messagesHref(friend.username)}>
        <Avatar person={friend} small />
        <span className="dm-friend-name">{friend.username}</span>
        <span className="dm-friend-action">
          Message<span className="sr-only"> {friend.username}</span>
        </span>
      </a>
    </li>
  );
}

export default function MessagesPage(props: PageProps) {
  const { currentUser: user, currentPath = "" } = props;
  const inbox = props.messages ?? EMPTY_INBOX;
  const { hasProfile, conversations, friends, matches = [], totalUnread } = inbox;
  const noOneToMessage = !conversations.length && !friends.length && !matches.length;

  return (
    <div className="app-shell finder-page">
      <TopNav user={user} currentPath={currentPath} />
      <div className="finder-workspace">
        <MessagesSidebar totalUnread={totalUnread} />
        <main className="finder-main dm-main">
          <header className="finder-heading">
            <p className="finder-eyebrow">DIRECT MESSAGES</p>
            <div className="finder-title-row">
              <h1>Messages</h1>
            </div>
            <p className="finder-subhead">
              {totalUnread > 0
                ? `You have ${plural(totalUnread, "unread message")}.`
                : "Chat one-on-one with your friends and matches."}
            </p>
          </header>

          <Notice notice={props.notice} />

          {!hasProfile ? (
            <ProfilePrompt />
          ) : noOneToMessage ? (
            <section className="match-empty dm-inbox-empty">
              <h2>No friends to message yet</h2>
              <p>Once someone accepts your friend request, you can message them here.</p>
              <a className="finder-btn finder-btn-primary" href="/discover">
                Find friends
              </a>
            </section>
          ) : (
            <>
              <section className="dm-section" aria-labelledby="dm-conversations-heading">
                <h2 id="dm-conversations-heading" className="dm-section-title">
                  Conversations
                </h2>
                {conversations.length ? (
                  <ul className="dm-conversations">
                    {conversations.map((conversation) => (
                      <ConversationRow key={conversation.id} conversation={conversation} />
                    ))}
                  </ul>
                ) : (
                  <p className="dm-empty-text">
                    No conversations yet. Pick someone below to say hi.
                  </p>
                )}
              </section>

              {matches.length > 0 && (
                <section className="dm-section" aria-labelledby="dm-matches-heading">
                  <h2 id="dm-matches-heading" className="dm-section-title">
                    Your dating matches
                  </h2>
                  <ul className="dm-friends">
                    {matches.map((match) => (
                      <FriendRow key={match.profileId} friend={match} />
                    ))}
                  </ul>
                </section>
              )}

              <section className="dm-section" aria-labelledby="dm-friends-heading">
                <h2 id="dm-friends-heading" className="dm-section-title">
                  Start a conversation
                </h2>
                {friends.length ? (
                  <ul className="dm-friends">
                    {friends.map((friend) => (
                      <FriendRow key={friend.profileId} friend={friend} />
                    ))}
                  </ul>
                ) : (
                  <p className="dm-empty-text">
                    You're already chatting with all your friends.{" "}
                    <a href="/discover">Find more friends</a>
                  </p>
                )}
              </section>
            </>
          )}
        </main>
      </div>
      <BottomNav currentPath={currentPath} />
    </div>
  );
}
