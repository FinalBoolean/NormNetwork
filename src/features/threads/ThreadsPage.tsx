import type { ReactNode } from "react";
import type { PageProps } from "../../app/App.js";
import { BottomNav, PolicyLinks, TopNav } from "../../app/AppShell.js";
import {
  REPLY_BODY_MAX,
  THREAD_BODY_MAX,
  THREAD_CATEGORIES,
  THREAD_CATEGORY_LABELS,
  THREAD_TITLE_MAX,
  isThreadCategory,
  threadsHref,
  type ThreadAuthor,
  type ThreadCategory,
  type ThreadListData,
  type ThreadReply,
  type ThreadSummary,
} from "./threads.js";

const SIDEBAR = [
  { key: "all", label: "All", icon: "/assets/threads/nav-threads-active.svg", activeIcon: "/assets/threads/all-active.svg" },
  { key: "study", label: "Study", icon: "/assets/finder/sidebar-study.svg" },
  { key: "gaming", label: "Gaming", icon: "/assets/finder/sidebar-gaming.svg" },
  { key: "friends", label: "Friends", icon: "/assets/study/sidebar-friends.svg" },
  { key: "general", label: "General", icon: "/assets/threads/chat.svg" },
] as const;

const EMPTY_LIST: ThreadListData = {
  signedIn: false,
  hasProfile: false,
  category: "all",
  page: 1,
  hasMore: false,
  threads: [],
  counts: { all: 0, study: 0, gaming: 0, friends: 0, general: 0 },
};

function Icon({ src, size = 16 }: { src: string; size?: number }) {
  return <img src={src} alt="" width={size} height={size} aria-hidden="true" />;
}

const plural = (count: number, word: string, many = `${word}s`) =>
  `${count} ${count === 1 ? word : many}`;
const replyCount = (count: number) => plural(count, "reply", "replies");

function Avatar({ author, small }: { author: ThreadAuthor; small?: boolean }) {
  const size = small ? 36 : 48;
  const className = `thread-avatar${small ? " thread-avatar-sm" : ""}`;
  return author.photo ? (
    <img
      className={className}
      src={author.photo}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      referrerPolicy="no-referrer"
    />
  ) : (
    <span className={`${className} thread-avatar-initials`} aria-hidden="true">
      {author.username.slice(0, 2).toUpperCase()}
    </span>
  );
}

function AuthorName({ author }: { author: ThreadAuthor }) {
  return author.href ? (
    <a className="thread-name-link" href={author.href}>
      {author.username}
    </a>
  ) : (
    <>{author.username}</>
  );
}

function ThreadsSidebar({
  category,
  counts,
}: {
  category: ThreadCategory | "all";
  /** Shown on the list page only. */
  counts?: ThreadListData["counts"];
}) {
  return (
    <aside className="finder-sidebar threads-sidebar">
      <nav className="finder-sidebar-group" aria-label="Thread categories">
        <p className="finder-sidebar-label">THREADS</p>
        {SIDEBAR.map((item) => {
          const active = category === item.key;
          return (
            <a
              key={item.key}
              href={threadsHref({ category: item.key })}
              aria-current={active ? "page" : undefined}
              className={`finder-sidebar-link${active ? " is-active" : ""}`}
            >
              <img
                src={active && "activeIcon" in item ? item.activeIcon : item.icon}
                alt=""
                width={20}
                height={20}
                aria-hidden="true"
              />
              <span className="threads-link-label">{item.label}</span>
              {counts && <span className="threads-count">{counts[item.key]}</span>}
            </a>
          );
        })}
      </nav>

      <div className="finder-campus-card">
        <Icon src="/assets/finder/campus-shield.svg" size={26} />
        <p className="finder-campus-title">Keep it Niner.</p>
        <p className="finder-campus-body">
          Be kind, stay on topic, and look out for each other.
        </p>
      </div>

      <PolicyLinks />
    </aside>
  );
}

function ThreadsShell({
  props,
  category,
  counts,
  children,
}: {
  props: PageProps;
  category: ThreadCategory | "all";
  counts?: ThreadListData["counts"];
  children: ReactNode;
}) {
  const { currentUser: user, currentPath = "" } = props;
  return (
    <div className="app-shell finder-page">
      <TopNav user={user} currentPath={currentPath} />
      <div className="finder-workspace">
        <ThreadsSidebar category={category} counts={counts} />
        <main className="finder-main threads-main">{children}</main>
      </div>
      <BottomNav currentPath={currentPath} />
    </div>
  );
}

function LikeButton({ thread, returnTo }: { thread: ThreadSummary; returnTo: string }) {
  const action = `/threads/${thread.id}/${thread.likedByMe ? "unlike" : "like"}`;
  return (
    <form method="post" action={action} className="thread-like-form">
      <input type="hidden" name="returnTo" value={returnTo} />
      <button
        type="submit"
        className={`thread-like${thread.likedByMe ? " is-liked" : ""}`}
        aria-pressed={thread.likedByMe}
        aria-label={`${thread.likedByMe ? "Unlike" : "Like"} “${thread.title}”, ${plural(thread.likeCount, "like")}`}
      >
        <Icon
          src={thread.likedByMe ? "/assets/threads/like-filled.svg" : "/assets/threads/like.svg"}
          size={15}
        />
        {thread.likeCount}
      </button>
    </form>
  );
}

function ThreadMeta({ thread }: { thread: ThreadSummary }) {
  return (
    <p className="thread-meta">
      <time dateTime={thread.createdAt}>{thread.createdLabel}</time>
      {thread.edited && " · edited"}
    </p>
  );
}

/** A small "are you sure" step that works without JavaScript. */
function ConfirmDelete({
  action,
  label,
  confirmLabel,
  description,
}: {
  action: string;
  label: string;
  confirmLabel: string;
  description: string;
}) {
  return (
    <details className="thread-confirm">
      <summary>{label}</summary>
      <form method="post" action={action}>
        <p>{description}</p>
        <button type="submit" className="thread-danger-btn">
          {confirmLabel}
        </button>
      </form>
    </details>
  );
}

function ThreadCard({
  thread,
  returnTo,
  full,
  hasProfile,
}: {
  thread: ThreadSummary;
  returnTo: string;
  full?: boolean;
  hasProfile: boolean;
}) {
  const href = `/threads/${thread.id}`;
  const headingId = `thread-${thread.id}-title`;
  return (
    <article className="thread-card" id={`thread-${thread.id}`} aria-labelledby={headingId}>
      <header className="thread-head">
        <Avatar author={thread.author} />
        <div className="thread-author">
          <p className="thread-name">
            <AuthorName author={thread.author} />
          </p>
          <ThreadMeta thread={thread} />
        </div>
        <span className={`thread-tag thread-tag-${thread.category}`}>
          {THREAD_CATEGORY_LABELS[thread.category].toUpperCase()}
        </span>
      </header>

      {full ? (
        <h1 className="thread-title" id={headingId}>
          {thread.title}
        </h1>
      ) : (
        <h2 className="thread-title" id={headingId}>
          <a href={href}>{thread.title}</a>
        </h2>
      )}
      <p className="thread-body">{thread.body}</p>
      {thread.truncated && (
        <a className="thread-read-more" href={href}>
          Read more
        </a>
      )}

      <div className="thread-stats">
        {hasProfile ? (
          <LikeButton thread={thread} returnTo={returnTo} />
        ) : (
          <span>
            <Icon src="/assets/threads/like.svg" size={15} />
            {plural(thread.likeCount, "like")}
          </span>
        )}
        {full ? (
          <span>
            <Icon src="/assets/threads/replies.svg" size={17} />
            {replyCount(thread.replyCount)}
          </span>
        ) : (
          <a className="thread-replies-link" href={`${href}#replies`}>
            <Icon src="/assets/threads/replies.svg" size={17} />
            {replyCount(thread.replyCount)}
          </a>
        )}
      </div>

      {full && thread.mine && (
        <div className="thread-owner-actions">
          <a className="finder-btn finder-btn-secondary" href={`${href}/edit`}>
            Edit
          </a>
          <ConfirmDelete
            action={`${href}/delete`}
            label="Delete"
            confirmLabel="Delete thread"
            description="This deletes the thread and every reply on it."
          />
        </div>
      )}
    </article>
  );
}

function ProfilePrompt({ action }: { action: string }) {
  return (
    <div className="discovery-profile-prompt">
      <div>
        <h2>Create your profile to {action}.</h2>
        <p>You can read threads now. Posting needs a profile so people know who you are.</p>
      </div>
      <a className="finder-btn finder-btn-primary" href="/profile">
        Create your profile
      </a>
    </div>
  );
}

function Notice({ notice }: { notice?: string }) {
  return notice ? (
    <p className="profile-saved-notice" role="status">
      {notice}
    </p>
  ) : null;
}

// ---------- The list ----------

export default function ThreadsPageView(props: PageProps) {
  const list = props.threads ?? EMPTY_LIST;
  const { category, page, hasMore, threads, signedIn, hasProfile } = list;
  const listHref = threadsHref({ category, page });
  const newHref = `/threads/new${category === "all" ? "" : `?category=${category}`}`;

  return (
    <ThreadsShell props={props} category={category} counts={signedIn ? list.counts : undefined}>
      <header className="finder-heading">
        <p className="finder-eyebrow">COMMUNITY</p>
        <div className="finder-title-row">
          <h1>Threads</h1>
          {signedIn && hasProfile && (
            <a href={newHref} className="finder-btn finder-btn-primary threads-new">
              <Icon src="/assets/threads/plus.svg" size={20} />
              New thread
            </a>
          )}
        </div>
        <p className="finder-subhead">Ask, plan, and catch up with your campus.</p>
      </header>

      <nav className="threads-tabs" aria-label="Thread categories">
        {SIDEBAR.map((item) => (
          <a
            key={item.key}
            href={threadsHref({ category: item.key })}
            aria-current={category === item.key ? "page" : undefined}
            className={`finder-chip${category === item.key ? " is-active" : ""}`}
          >
            {item.label}
          </a>
        ))}
      </nav>

      <Notice notice={props.notice} />

      {!signedIn ? (
        <section className="discovery-empty">
          <h2>Log in to read and post threads.</h2>
          <p>Threads are only open to signed-in UNC Charlotte students.</p>
          <a
            className="finder-btn finder-btn-primary"
            href={`/login?next=${encodeURIComponent(listHref)}`}
          >
            Log in
          </a>
        </section>
      ) : (
        <>
          {!hasProfile && <ProfilePrompt action="start threads and reply" />}

          {hasProfile && (
            <form className="thread-create" method="get" action="/threads/new">
              {category !== "all" && <input type="hidden" name="category" value={category} />}
              <label htmlFor="thread-start" className="sr-only">
                Start a thread
              </label>
              <input
                id="thread-start"
                name="title"
                type="text"
                className="thread-create-input"
                placeholder="Start a thread…"
                maxLength={THREAD_TITLE_MAX}
                autoComplete="off"
              />
              <button type="submit" className="thread-create-btn" aria-label="Start a thread">
                <Icon src="/assets/threads/chat.svg" size={28} />
              </button>
            </form>
          )}

          {threads.length ? (
            threads.map((thread) => (
              <ThreadCard
                key={thread.id}
                thread={thread}
                hasProfile={hasProfile}
                returnTo={`${listHref}#thread-${thread.id}`}
              />
            ))
          ) : (
            <section className="match-empty">
              <h2>{page > 1 ? "No more threads" : "No threads yet"}</h2>
              <p>
                {category === "all"
                  ? "Be the first to start a conversation."
                  : `Nobody has posted in ${THREAD_CATEGORY_LABELS[category]} yet.`}
              </p>
              {hasProfile && (
                <a className="finder-btn finder-btn-primary" href={newHref}>
                  Start a thread
                </a>
              )}
            </section>
          )}

          {(page > 1 || hasMore) && (
            <nav className="match-pages" aria-label="More threads">
              {page > 1 && (
                <a className="match-more" href={threadsHref({ category, page: page - 1 })}>
                  Newer threads
                </a>
              )}
              {hasMore && (
                <a className="match-more" href={threadsHref({ category, page: page + 1 })}>
                  Older threads
                  <Icon src="/assets/study/chevron.svg" size={18} />
                </a>
              )}
            </nav>
          )}
        </>
      )}
    </ThreadsShell>
  );
}

// ---------- One thread ----------

function ReplyItem({ reply, threadId }: { reply: ThreadReply; threadId: number }) {
  return (
    <li className="thread-reply" id={`reply-${reply.id}`}>
      <Avatar author={reply.author} small />
      <div className="thread-reply-content">
        <p className="thread-name">
          <AuthorName author={reply.author} />{" "}
          <span className="thread-meta">
            · <time dateTime={reply.createdAt}>{reply.createdLabel}</time>
          </span>
        </p>
        <p className="thread-reply-body">{reply.body}</p>
        {reply.canDelete && (
          <ConfirmDelete
            action={`/threads/${threadId}/replies/${reply.id}/delete`}
            label="Remove"
            confirmLabel="Remove reply"
            description="This permanently removes the reply."
          />
        )}
      </div>
    </li>
  );
}

export function ThreadPage(props: PageProps) {
  const detail = props.thread;
  const errors = props.errors ?? {};
  if (!detail) return null;
  const { thread, replies, hasProfile } = detail;
  const href = `/threads/${thread.id}`;

  return (
    <ThreadsShell props={props} category={thread.category}>
      <div className="profile-bar">
        <a className="profile-back" href={threadsHref({ category: thread.category })}>
          <Icon src="/assets/profile/back.svg" size={20} />
          Back to {THREAD_CATEGORY_LABELS[thread.category]} threads
        </a>
      </div>

      <Notice notice={props.notice} />

      <ThreadCard thread={thread} full hasProfile={hasProfile} returnTo={href} />

      <section className="thread-card thread-replies-card" id="replies" aria-labelledby="replies-heading">
        <h2 className="thread-section-title" id="replies-heading">
          {replies.length ? replyCount(replies.length) : "No replies yet"}
        </h2>
        {replies.length > 0 && (
          <ul className="thread-replies">
            {replies.map((reply) => (
              <ReplyItem key={reply.id} reply={reply} threadId={thread.id} />
            ))}
          </ul>
        )}

        {hasProfile ? (
          <form className="thread-reply-form" method="post" action={`${href}/replies`} noValidate>
            {errors.body && (
              <p className="alert alert-error" role="alert">
                {errors.body}
              </p>
            )}
            <label htmlFor="reply-body" className="sr-only">
              Write a reply
            </label>
            <textarea
              id="reply-body"
              name="body"
              rows={3}
              maxLength={REPLY_BODY_MAX}
              placeholder={replies.length ? "Add to the conversation…" : "Be the first to reply…"}
              defaultValue={props.values?.body ?? ""}
              aria-invalid={errors.body ? true : undefined}
              required
            />
            <button type="submit" className="finder-btn finder-btn-primary">
              Reply
            </button>
          </form>
        ) : (
          <ProfilePrompt action="reply" />
        )}
      </section>
    </ThreadsShell>
  );
}

// ---------- New and edit ----------

export function ThreadFormPage(props: PageProps) {
  const form = props.threadForm ?? { mode: "new" as const, hasProfile: false };
  const values = props.values ?? {};
  const errors = props.errors ?? {};
  const editing = form.mode === "edit" && form.threadId;
  const action = editing ? `/threads/${form.threadId}/edit` : "/threads";
  const cancel = editing ? `/threads/${form.threadId}` : "/threads";
  const category: ThreadCategory | "all" = isThreadCategory(values.category)
    ? values.category
    : "all";
  const fieldClass = (name: string, wide = false) =>
    `field${wide ? " field-wide" : ""}${errors[name] ? " has-error" : ""}`;

  return (
    <ThreadsShell props={props} category={category}>
      <div className="profile-bar">
        <a className="profile-back" href={cancel}>
          <Icon src="/assets/profile/back.svg" size={20} />
          {editing ? "Back to the thread" : "Back to threads"}
        </a>
      </div>

      {!form.hasProfile ? (
        <ProfilePrompt action="start a thread" />
      ) : (
        <section className="thread-card thread-form-card">
          <p className="finder-eyebrow">{editing ? "EDIT THREAD" : "NEW THREAD"}</p>
          <h1 className="thread-title">
            {editing ? "Edit your thread" : "What do you want to talk about?"}
          </h1>
          {!!Object.keys(errors).length && (
            <p className="alert alert-error" role="alert">
              {errors.form ?? "Please fix the highlighted fields."}
            </p>
          )}
          <form className="form thread-form" method="post" action={action} noValidate>
            <div className={fieldClass("category")}>
              <label htmlFor="category">Category</label>
              <select
                id="category"
                name="category"
                required
                defaultValue={values.category ?? ""}
                aria-invalid={errors.category ? true : undefined}
                aria-describedby={errors.category ? "category-error" : undefined}
              >
                <option value="">Choose a category</option>
                {THREAD_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {THREAD_CATEGORY_LABELS[category]}
                  </option>
                ))}
              </select>
              {errors.category && (
                <p className="field-error" id="category-error">
                  {errors.category}
                </p>
              )}
            </div>

            <div className={fieldClass("title", true)}>
              <label htmlFor="title">Title</label>
              <input
                id="title"
                name="title"
                type="text"
                required
                maxLength={THREAD_TITLE_MAX}
                placeholder="Anyone want to form an ITSC 2214 study group?"
                defaultValue={values.title ?? ""}
                aria-invalid={errors.title ? true : undefined}
                aria-describedby={errors.title ? "title-error" : undefined}
              />
              {errors.title && (
                <p className="field-error" id="title-error">
                  {errors.title}
                </p>
              )}
            </div>

            <div className={fieldClass("body", true)}>
              <label htmlFor="body">Details</label>
              <textarea
                id="body"
                name="body"
                rows={8}
                required
                maxLength={THREAD_BODY_MAX}
                placeholder="Share the when, where, and what. Don't post phone numbers or addresses."
                defaultValue={values.body ?? ""}
                aria-invalid={errors.body ? true : undefined}
                aria-describedby={errors.body ? "body-error" : "body-hint"}
              />
              {errors.body ? (
                <p className="field-error" id="body-error">
                  {errors.body}
                </p>
              ) : (
                <p className="field-hint" id="body-hint">
                  Everyone signed in can read this. Follow the{" "}
                  <a href="/guidelines">Community Guidelines</a>.
                </p>
              )}
            </div>

            <div className="profile-form-actions">
              <button type="submit" className="finder-btn finder-btn-primary">
                {editing ? "Save changes" : "Post thread"}
              </button>
              <a className="finder-btn finder-btn-secondary" href={cancel}>
                Cancel
              </a>
            </div>
          </form>
        </section>
      )}
    </ThreadsShell>
  );
}
