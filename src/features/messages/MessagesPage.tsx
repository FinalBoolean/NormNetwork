import { BottomNav, TopNav } from "../../app/AppShell.js";
import type { PageProps } from "../../app/App.js";
import { PersonAvatar } from "../discover/DiscoverPage.js";
import { CONVERSATION_LIMIT, MESSAGE_MAX, type ChatMessage } from "./messages.js";

function Icon({ src, size = 16 }: { src: string; size?: number }) {
  return <img src={src} alt="" width={size} height={size} aria-hidden="true" />;
}

function MessageItem({ message, isLast }: { message: ChatMessage; isLast: boolean }) {
  return (
    <li
      className={`chat-message${message.mine ? " is-mine" : ""}${message.body === null ? " is-unreadable" : ""}`}
      id={isLast ? "latest" : undefined}
    >
      <p className="chat-bubble">
        {message.body ?? "This message couldn’t be decrypted. It may have been changed in the database."}
      </p>
      <p className="chat-meta">
        <span className="sr-only">{message.mine ? "You" : "They"} sent this </span>
        <time dateTime={message.sentAt}>{message.sentLabel}</time>
      </p>
    </li>
  );
}

/** A private conversation with one friend: /messages/:username */
export default function MessagesPage(props: PageProps) {
  const { conversation, currentUser: user, notice } = props;
  const errors = props.errors ?? {};
  if (!conversation) return null;
  const { friend, messages, hasOlder, canSend, friends } = conversation;
  const friendHref = `/messages/${encodeURIComponent(friend.username)}`;

  return (
    <div className="app-shell finder-page connections-page messages-page">
      <TopNav user={user} currentPath="/friends" />
      <div className="finder-workspace">
        <aside className="finder-sidebar friends-sidebar">
          <nav className="finder-sidebar-group" aria-label="Conversations">
            <p className="finder-sidebar-label">MESSAGES</p>
            {friends.map((person) => (
              <a
                key={person.href}
                className={`finder-sidebar-link${person.href === friendHref ? " is-active" : ""}`}
                aria-current={person.href === friendHref ? "page" : undefined}
                href={person.href}
              >
                <span className="threads-link-label">{person.username}</span>
              </a>
            ))}
            <a className="finder-sidebar-link" href="/friends#circle">All friends →</a>
          </nav>
          <div className="finder-campus-card">
            <p className="finder-campus-title">Encrypted before it’s saved.</p>
            <p className="finder-campus-body">
              Each message is locked with AES-256 encryption before it reaches our
              database, so the database only ever holds scrambled bytes. In the app,
              only you and your friend see it.
            </p>
          </div>
        </aside>

        <main className="finder-main friends-main chat-main">
          <div className="profile-bar">
            <a className="profile-back" href="/friends#circle">
              <Icon src="/assets/profile/back.svg" size={20} />
              Back to Friends
            </a>
          </div>

          <header className="chat-header">
            <PersonAvatar person={friend} />
            <div className="chat-header-info">
              <h1 className="chat-title">{friend.username}</h1>
              <p className="chat-lock">
                <Icon src="/assets/friends/lock-sm.svg" />
                Messages are encrypted before they’re saved
              </p>
            </div>
            {friend.profileOpen && (
              <a
                className="finder-btn finder-btn-secondary"
                href={`/users/${encodeURIComponent(friend.username)}`}
              >
                View profile
              </a>
            )}
          </header>

          {notice && (
            <p className="profile-saved-notice" role="status">
              {notice}
            </p>
          )}

          <section className="chat-card" aria-label={`Conversation with ${friend.username}`}>
            {hasOlder && (
              <p className="chat-older">Showing your {CONVERSATION_LIMIT} most recent messages.</p>
            )}
            {messages.length ? (
              <ol className="chat-list">
                {messages.map((message, index) => (
                  <MessageItem
                    key={message.id}
                    message={message}
                    isLast={index === messages.length - 1}
                  />
                ))}
              </ol>
            ) : (
              <p className="chat-empty">
                No messages yet. Say hi to {friend.username}!
              </p>
            )}

            {canSend ? (
              <form className="thread-reply-form chat-form" method="post" action={friendHref} noValidate>
                {errors.body && (
                  <p className="alert alert-error" role="alert">
                    {errors.body}
                  </p>
                )}
                <label htmlFor="message-body" className="sr-only">
                  Message {friend.username}
                </label>
                <textarea
                  id="message-body"
                  name="body"
                  rows={2}
                  maxLength={MESSAGE_MAX}
                  placeholder={`Message ${friend.username}…`}
                  defaultValue={props.values?.body ?? ""}
                  aria-invalid={errors.body ? true : undefined}
                  required
                />
                <button type="submit" className="finder-btn finder-btn-primary">
                  Send
                </button>
              </form>
            ) : (
              <p className="alert alert-info" role="status">
                {friend.username} has paused their profile, so they can’t get new
                messages right now.
              </p>
            )}
          </section>
        </main>
      </div>
      <BottomNav currentPath="/friends" />
    </div>
  );
}
