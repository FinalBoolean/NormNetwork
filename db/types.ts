import type { ColumnType, Generated } from "kysely";

type Timestamp = ColumnType<Date, Date | string | undefined, Date | string>;

export interface Database {
  profile_photos: { profile_id: number; image: Buffer };
  sessions: {
    token_hash: string;
    user_id: number;
    created_at: Timestamp;
    expires_at: ColumnType<Date, Date | string, Date | string>;
  };
  users: {
    id: Generated<number>;
    username: string;
    password_hash: string;
    email: string;
    created_at: Timestamp;
    // Color theme (migration 024): THEMES in src/features/profile/theme.ts
    theme: Generated<"system" | "light" | "dark">;
  };
  profiles: {
    id: Generated<number>;
    user_id: number;
    profile_picture: string | null;
    bio: string | null;
    pronouns: string | null;
    age: number;
    class: string;
    gender: string;
    major: string;
    visibility: Generated<"campus" | "friends" | "private">;
    show_age: Generated<boolean>;
    show_gender: Generated<boolean>;
    show_bio: Generated<boolean>;
    // Hidden from every other student until resumed; settings are kept.
    paused: Generated<boolean>;
  };
  friend_finder: {
    user_id: number;
    // Comma-separated interests, e.g. "Hiking, Coffee"
    interest: string;
    // Comma-separated places they like to go (migration 021)
    hangouts: string | null;
    // Not asked for by the form; kept from the Sprint 1 schema
    preferred_gender: string | null;
  };
  companion_types: {
    user_id: number;
    type: string;
  };
  study_finder: {
    user_id: number;
    subject: string;
    // Comma-separated course codes, e.g. "ITSC 2214, ITSC 3155"
    course: string;
    additional_info: string | null;
    availability: string | null;
    meeting_place: string | null;
  };
  gaming_finder: {
    user_id: number;
    // Comma-separated game names
    games: string;
    rank: string | null;
    main_character: string | null;
    main_role: string | null;
    // Comma-separated, from PLATFORMS in src/features/profile/companions/companions.ts
    platforms: string | null;
    play_style: string | null;
    voice_chat: string | null;
    availability: string | null;
  };
  dating_preferences: {
    user_id: number;
    // Comma-separated, from DATING_INTERESTS in src/features/profile/companions/companions.ts
    interested_in: string;
    age_min: number;
    age_max: number;
    looking_for: string;
  };
  dating_likes: {
    from_user_id: number;
    to_user_id: number;
    // false is a pass; passing on a match unmatches
    liked: boolean;
    created_at: Timestamp;
  };
  threads: {
    id: Generated<number>;
    profile_id: number;
    // One of THREAD_CATEGORIES in src/features/threads/threads.ts (checked by migration 020)
    category: string;
    title: string;
    body: string;
    created_at: Timestamp;
    updated_at: Timestamp;
  };
  thread_likes: {
    thread_id: number;
    profile_id: number;
    created_at: Timestamp;
  };
  threads_reply: {
    id: Generated<number>;
    thread_id: number;
    profile_id: number;
    body: string;
    created_at: Timestamp;
  };
  friend_request: {
    id: Generated<number>;
    sender_id: number;
    receiver_id: number;
    status: Generated<string>;
    created_at: Timestamp;
  };
  // Direct messages (migration 023). One row per pair of profiles, a < b.
  conversations: {
    id: Generated<number>;
    profile_a_id: number;
    profile_b_id: number;
    /** Highest message id each side has seen; 0 = none. */
    profile_a_last_read: Generated<number>;
    profile_b_last_read: Generated<number>;
    created_at: Timestamp;
    last_message_at: Timestamp;
  };
  messages: {
    id: Generated<number>;
    conversation_id: number;
    sender_id: number;
    body: string;
    created_at: Timestamp;
  };
  friends: {
    profile_a_id: number;
    profile_b_id: number;
    created_at: Timestamp;
  };
}
