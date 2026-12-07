// Shared by the browser and the server: what Public Threads show and accept.

export const THREAD_CATEGORIES = ["study", "gaming", "friends", "general"] as const;
export type ThreadCategory = (typeof THREAD_CATEGORIES)[number];

export const THREAD_CATEGORY_LABELS: Record<ThreadCategory, string> = {
  study: "Study",
  gaming: "Gaming",
  friends: "Friends",
  general: "General",
};

export const THREAD_TITLE_MAX = 100;
export const THREAD_BODY_MAX = 5000;
export const REPLY_BODY_MAX = 2000;
/** Threads shown per page of the list. */
export const THREADS_PAGE_SIZE = 20;
/** Characters of each thread's body shown in the list; the thread page shows it all. */
export const THREAD_PREVIEW_LENGTH = 280;

/**
 * Who wrote a thread or reply. `href` and `photo` are only set when the
 * viewer may open the author's profile; otherwise the page shows initials.
 */
export interface ThreadAuthor {
  username: string;
  href: string | null;
  photo: string | null;
}

export interface ThreadSummary {
  id: number;
  category: ThreadCategory;
  title: string;
  /** The whole body on the thread page, a preview in the list. */
  body: string;
  truncated: boolean;
  author: ThreadAuthor;
  createdAt: string;
  /** "3h ago", worked out on the server so the browser renders the same text. */
  createdLabel: string;
  edited: boolean;
  replyCount: number;
  likeCount: number;
  likedByMe: boolean;
  /** The viewer wrote it, so they can edit or delete it. */
  mine: boolean;
}

export interface ThreadReply {
  id: number;
  body: string;
  author: ThreadAuthor;
  createdAt: string;
  createdLabel: string;
  /** The viewer wrote the reply or the thread, so they can remove it. */
  canDelete: boolean;
}

export interface ThreadListData {
  signedIn: boolean;
  /** False when the viewer has no main profile, so they can read but not post. */
  hasProfile: boolean;
  category: ThreadCategory | "all";
  page: number;
  hasMore: boolean;
  threads: ThreadSummary[];
  /** Threads in each category, plus "all". */
  counts: Record<ThreadCategory | "all", number>;
}

export interface ThreadDetailData {
  hasProfile: boolean;
  thread: ThreadSummary;
  replies: ThreadReply[];
}

/** Link to the thread list with the given filters. */
export function threadsHref({
  category = "all",
  page = 1,
}: {
  category?: ThreadCategory | "all";
  page?: number;
}) {
  const params = new URLSearchParams();
  if (category !== "all") params.set("category", category);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/threads?${query}` : "/threads";
}

export const isThreadCategory = (value: unknown): value is ThreadCategory =>
  typeof value === "string" && (THREAD_CATEGORIES as readonly string[]).includes(value);
