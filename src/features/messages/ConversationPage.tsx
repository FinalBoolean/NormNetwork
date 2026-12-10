import type { PageProps } from "../../app/App.js";
import { BottomNav, PolicyLinks, TopNav } from "../../app/AppShell.js";
import {
  MESSAGE_BODY_MAX,
  messagesHref,
  type DirectMessage,
  type MessagePerson,
} from "./messages.js";

// One conversation (/messages/:username). Data comes from props.conversation.
// Plain HTML forms only: sending and deleting work without JavaScript.

function Icon({ src, size = 16 }: { src: string; size?: number }) {
  return <img src={src} alt="" width={size} height={size} aria-hidden="true" />;
}

function Avatar({ person }: { person: MessagePerson }) {
  return person.photo ? (
    <img
      className="dm-avatar"
      src={person.photo}
      alt=""
      width={48}
      height={48}
      loading="lazy"
      referrerPolicy="no-referrer"
    />
  ) : (
    <span className="dm-avatar dm-avatar-initials" aria-hidden="true">
      {person.username.slice(0, 2).toUpperCase()}
    </span>
  );
}

function PersonName({ person }: { person: MessagePerson }) {
  return person.profileHref ? (
    <a className="dm-name-link" href={person.profileHref}>
      {person.username}
    </a>
  ) : (
    <>{person.username}</>
  );
}

function Notice({ notice }: { notice?: string }) {
  return notice ? (
    <p className="profile-saved-notice" role="status">
      {notice}
    </p>
  ) : null;
}

/**
 * Deleting takes a second, deliberate click, like deleting a thread or reply,
 * and works without JavaScript. `before` keeps the reader on an older page.
 */
function ConfirmDelete({
  message,
  username,
  before,
}: {
  message: DirectMessage;
  username: string;
  before?: number;
}) {
  const bodyId = `message-${message.id}-body`;
  return (
    <details className="thread-confirm dm-confirm">
      <summary className="dm-delete-btn" aria-describedby={bodyId}>
        Delete
      </summary>
      <form method="post" action={`${messagesHref(username)}/messages/${message.id}/delete`}>
        {before !== undefined && <input type="hidden" name="before" value={before} />}
        <p>This deletes the message for both of you.</p>
        <button type="submit" className="thread-danger-btn" aria-describedby={bodyId}>
          Delete message
        </button>
      </form>
    </details>
  );
}

function MessageItem({
  message,
  username,
  before,
}: {
  message: DirectMessage;
  username: string;
  before?: number;
}) {
  const side = message.fromMe ? "dm-message-mine" : "dm-message-theirs";
  return (
    <li className={`dm-message ${side}`} id={`message-${message.id}`}>
      <p className="sr-only">{message.fromMe ? "You said:" : `${username} said:`}</p>
      <p className="dm-message-body" id={`message-${message.id}-body`}>
        {message.body}
      </p>
      <div className="dm-message-meta">
        <time dateTime={message.createdAt}>{message.ago}</time>
        {message.fromMe && <ConfirmDelete message={message} username={username} before={before} />}
      </div>
    </li>
  );
}

export default function ConversationPage(props: PageProps) {
  const { currentUser: user, currentPath = "" } = props;
  const conversation = props.conversation;
  if (!conversation) return null;
  const { with: person, messages, olderHref, canSend, cannotSendReason } = conversation;
  const errors = props.errors ?? {};
  const values = props.values ?? {};
  const href = messagesHref(person.username);
  // Set while reading an older page (?before=).
  const before = props.before;
  const describedBy =
    [errors.body ? "dm-body-error" : null, !canSend && cannotSendReason ? "dm-cannot-send" : null]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <div className="app-shell finder-page">
      <TopNav user={user} currentPath={currentPath} />
      <div className="finder-workspace">
        <aside className="finder-sidebar dm-sidebar">
          <nav className="finder-sidebar-group" aria-label="Messages">
            <p className="finder-sidebar-label">MESSAGES</p>
            <a className="finder-sidebar-link" href="/messages">
              <Icon src="/assets/threads/chat.svg" size={20} />
              <span>All conversations</span>
            </a>
          </nav>
          <PolicyLinks />
        </aside>

        <main className="finder-main dm-main">
          <div className="profile-bar">
            <a className="profile-back" href="/messages">
              <Icon src="/assets/profile/back.svg" size={20} />
              Back to messages
            </a>
          </div>

          <header className="dm-header">
            <Avatar person={person} />
            <div>
              <p className="finder-eyebrow">CONVERSATION</p>
              <h1 className="dm-title">
                <PersonName person={person} />
              </h1>
            </div>
          </header>

          <Notice notice={props.notice} />

          <section className="dm-thread" aria-labelledby="dm-messages-heading">
            <h2 className="sr-only" id="dm-messages-heading">
              Messages with {person.username}
            </h2>
            {olderHref && (
              <a className="dm-older" href={olderHref}>
                Older messages
              </a>
            )}
            {messages.length ? (
              <ol className="dm-messages">
                {messages.map((message) => (
                  <MessageItem
                    key={message.id}
                    message={message}
                    username={person.username}
                    before={before}
                  />
                ))}
              </ol>
            ) : (
              <p className="dm-empty">
                No messages yet.{canSend ? ` Say hi to ${person.username}.` : ""}
              </p>
            )}
            {before !== undefined && (
              <a className="dm-older dm-newest" href={href}>
                Newest messages
              </a>
            )}
          </section>

          <form className="dm-compose" method="post" action={href} noValidate>
            {!canSend && cannotSendReason && (
              <p className="alert alert-error dm-cannot-send" id="dm-cannot-send" role="status">
                {cannotSendReason}
              </p>
            )}
            <fieldset className="dm-compose-fields" disabled={!canSend}>
              <label htmlFor="dm-body" className="sr-only">
                Message {person.username}
              </label>
              <textarea
                id="dm-body"
                name="body"
                rows={3}
                maxLength={MESSAGE_BODY_MAX}
                required
                placeholder={`Message ${person.username}…`}
                defaultValue={values.body ?? ""}
                aria-invalid={errors.body ? true : undefined}
                aria-describedby={describedBy}
              />
              {errors.body && (
                <p className="field-error" id="dm-body-error">
                  {errors.body}
                </p>
              )}
              <button type="submit" className="finder-btn finder-btn-primary dm-send">
                Send
              </button>
            </fieldset>
          </form>
        </main>
      </div>
      <BottomNav currentPath={currentPath} />
    </div>
  );
}
