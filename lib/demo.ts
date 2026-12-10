import { readFile } from "node:fs/promises";
import type { Kysely } from "kysely";
import type { Database } from "../db/types.js";
import { orderedPair } from "../src/features/friends/queries.js";
import { hashPassword } from "../src/features/auth/passwords.js";
import { PHOTO_URL, processPhoto } from "../src/features/profile/photo.js";

// Demo data for class presentations: students from the original designs,
// their partner profiles, friendships, friend requests, threads, replies,
// likes, and direct messages. Run with `npm run db:seed` (see scripts/seed.ts).
//
// Every demo account uses an @demo.test email (.test is reserved, so it can
// never be a real address), which is how --reset finds and removes them.

type Db = Kysely<Database>;

export const DEMO_EMAIL_DOMAIN = "demo.test";
/** The account to present from. It has friends, a request to answer, and one sent. */
export const DEMO_USERNAME = "norm";
export const demoPassword = () => process.env.DEMO_PASSWORD?.trim() || "niners-demo";
/** True when the log-in page should offer the one-click demo log-in. */
export const demoMode = () => process.env.DEMO_MODE === "1";

type Visibility = "campus" | "friends" | "private";

interface DemoStudent {
  username: string;
  /** Portrait from public/assets, uploaded as the profile photo. */
  photo?: string;
  age: number;
  class: string;
  gender: string;
  pronouns?: string;
  major: string;
  bio: string;
  visibility?: Visibility;
  friends?: { interest: string; hangouts?: string };
  study?: {
    subject: string;
    course: string;
    additional_info?: string;
    availability?: string;
    meeting_place?: string;
  };
  gaming?: {
    games: string;
    platforms: string;
    rank?: string;
    main_role?: string;
    main_character?: string;
    play_style?: string;
    voice_chat?: string;
    availability?: string;
  };
  dating?: { interested_in: string; age_min: number; age_max: number; looking_for: string };
}

export const DEMO_STUDENTS: DemoStudent[] = [
  {
    username: DEMO_USERNAME,
    age: 21,
    class: "Senior",
    gender: "Man",
    pronouns: "he/him",
    major: "Computer Science",
    bio: "Demo account for presenting Norm's Network. Always looking for a study group or a duo partner.",
    friends: { interest: "Coffee, Video games, Hiking, Board games", hangouts: "Atkins Library, Student Union" },
    study: {
      subject: "Software engineering",
      course: "ITSC 3155, ITSC 2214",
      additional_info: "Reviewing design patterns and practicing for the data structures final.",
      availability: "Mon & Wed after 3 PM",
      meeting_place: "Atkins Library, 2nd floor",
    },
    gaming: {
      games: "VALORANT, Minecraft",
      platforms: "PC",
      rank: "Gold 3",
      main_role: "Sentinel",
      main_character: "Killjoy",
      play_style: "Either",
      voice_chat: "Mic on",
      availability: "Weekends",
    },
    dating: { interested_in: "Women", age_min: 18, age_max: 24, looking_for: "Still figuring it out" },
  },
  {
    username: "maya_patel",
    photo: "friends/maya.png",
    age: 20,
    class: "Junior",
    gender: "Woman",
    pronouns: "she/her",
    major: "Computer Science",
    bio: "Coffee first, code second. Always down for a study session at Atkins.",
    friends: { interest: "Coffee, Hiking, Live music, Photography", hangouts: "Atkins Library, NoDa, The Greenway" },
    study: {
      subject: "Data structures",
      course: "ITSC 2214, ITSC 2175",
      additional_info: "Linked lists and trees for the midterm. I make good flashcards.",
      availability: "Tue & Thu, 4–6 PM",
      meeting_place: "Atkins Library, 3rd floor",
    },
    dating: { interested_in: "Men", age_min: 19, age_max: 24, looking_for: "Long-term relationship" },
  },
  {
    username: "aisha_rahman",
    photo: "friends/aisha.png",
    age: 19,
    class: "Sophomore",
    gender: "Woman",
    pronouns: "she/her",
    major: "Data Science",
    bio: "Midterm season survivor. Let's make a study plan and actually stick to it.",
    friends: { interest: "Reading, Coffee, Art, Movies", hangouts: "Atkins Library, Popp Martin Student Union" },
    study: {
      subject: "Data structures",
      course: "ITSC 2214, STAT 2122",
      additional_info: "Want a weekly group to quiz each other before exams.",
      availability: "Tue & Thu afternoons",
      meeting_place: "Atkins Library",
    },
    dating: { interested_in: "Everyone", age_min: 18, age_max: 23, looking_for: "Still figuring it out" },
  },
  {
    username: "jordan_ellis",
    photo: "friends/jordan.png",
    age: 21,
    class: "Junior",
    gender: "Man",
    pronouns: "he/him",
    major: "Information Technology",
    bio: "Controller main. Good comms, no tilt.",
    friends: { interest: "Video games, Sports, Movies", hangouts: "Student Union game room" },
    gaming: {
      games: "VALORANT, Rocket League",
      platforms: "PC, PlayStation",
      rank: "Diamond 2",
      main_role: "Controller",
      main_character: "Omen",
      play_style: "Competitive",
      voice_chat: "Mic on",
      availability: "Evenings after 8 PM",
    },
  },
  {
    username: "leo_chen",
    photo: "friends/leo.png",
    age: 20,
    class: "Sophomore",
    gender: "Man",
    pronouns: "he/him",
    major: "Mechanical Engineering",
    bio: "Engineering by day, Smash by night. Ask me for a cooking recommendation.",
    friends: { interest: "Board games, Cooking, Outdoors, Video games", hangouts: "The Greenway, Student Union" },
    study: {
      subject: "Calculus",
      course: "MATH 2171, MEGR 2144",
      additional_info: "Working through practice problems before each quiz.",
      availability: "Weeknights",
      meeting_place: "Duke Centennial Hall",
    },
    gaming: {
      games: "Super Smash Bros. Ultimate, Minecraft",
      platforms: "Nintendo Switch, PC",
      play_style: "Casual",
      voice_chat: "Either",
      availability: "Thursday nights",
    },
  },
  {
    username: "priya_s",
    age: 22,
    class: "Senior",
    gender: "Woman",
    major: "Biology",
    bio: "Pre-med, plant parent, and always training for the next 5K.",
    // Shows the Friends setting: only friends see her age, gender, and bio.
    visibility: "friends",
    friends: { interest: "Fitness, Music, Outdoors", hangouts: "UREC, The Greenway" },
    study: { subject: "Organic chemistry", course: "CHEM 2131", meeting_place: "Woodward Hall" },
  },
  {
    username: "marcus_j",
    age: 19,
    class: "Freshman",
    gender: "Man",
    major: "Business Administration",
    bio: "New to Charlotte. Looking for people to play pickup and Rocket League with.",
    friends: { interest: "Sports, Fitness, Video games" },
    gaming: {
      games: "Rocket League, Fortnite",
      platforms: "Xbox",
      rank: "Platinum 3",
      play_style: "Either",
      voice_chat: "Mic on",
      availability: "Afternoons",
    },
  },
  {
    username: "sam_rivera",
    age: 20,
    class: "Junior",
    gender: "Non-binary",
    pronouns: "they/them",
    major: "Art",
    bio: "Painter and film photographer. Will talk your ear off about thrift finds.",
    friends: { interest: "Art, Photography, Anime, Thrifting", hangouts: "Rowe Arts Building, Plaza Midwood" },
  },
  {
    username: "emily_nguyen",
    age: 18,
    class: "Freshman",
    gender: "Woman",
    pronouns: "she/her",
    major: "Psychology",
    bio: "First year! Trying to say yes to more things.",
    friends: { interest: "Music, Movies, Reading, Coffee", hangouts: "Atkins Library" },
    study: {
      subject: "Intro psychology",
      course: "PSYC 1101",
      additional_info: "Keeping up with the readings and quizzing before exams.",
      availability: "Weekday mornings",
    },
    dating: { interested_in: "Men", age_min: 18, age_max: 22, looking_for: "Something casual" },
  },
  {
    username: "devon_w",
    age: 24,
    class: "Graduate",
    gender: "Man",
    major: "Data Science and Business Analytics",
    bio: "Grad student. Happy to help with stats or Python.",
    friends: { interest: "Board games, Coffee, Reading" },
    study: {
      subject: "Statistics",
      course: "DSBA 6100, STAT 2122",
      additional_info: "Can help undergrads with stats and Python.",
      availability: "Fridays",
      meeting_place: "Popp Martin Student Union",
    },
  },
];

/** Friendships, as pairs of usernames. */
const FRIENDS: [string, string][] = [
  [DEMO_USERNAME, "maya_patel"],
  [DEMO_USERNAME, "jordan_ellis"],
  ["maya_patel", "aisha_rahman"],
  ["maya_patel", "priya_s"],
  ["jordan_ellis", "marcus_j"],
  ["leo_chen", "jordan_ellis"],
  ["sam_rivera", "emily_nguyen"],
];

/** Pending friend requests: [sender, receiver]. */
const REQUESTS: [string, string][] = [
  ["leo_chen", DEMO_USERNAME], // shows Accept / Decline on norm's Friends page
  [DEMO_USERNAME, "aisha_rahman"], // shows a sent request
  ["devon_w", DEMO_USERNAME],
];

/** Dating likes: [from, to]. Liking maya back on the Dating finder makes a match. */
const DATING_LIKES: [string, string][] = [["maya_patel", DEMO_USERNAME]];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Threads, newest first. `ago` is how long before seeding it was posted. */
const THREADS: {
  author: string;
  category: "study" | "gaming" | "friends" | "general";
  title: string;
  body: string;
  ago: number;
  replies: { author: string; body: string; ago: number }[];
  likes: string[];
}[] = [
  {
    author: "aisha_rahman",
    category: "study",
    title: "Anyone want to form an ITSC 2214 study group for the midterm?",
    body: "Thinking Tuesdays and Thursdays at Atkins Library. Bring your notes — we'll quiz each other on linked lists and trees.",
    ago: 2 * HOUR,
    replies: [
      { author: "maya_patel", body: "I'm in! Free Tuesday and Thursday after 4 — Atkins works for me.", ago: HOUR },
      { author: "leo_chen", body: "Count me in too. I can bring practice problems from the textbook.", ago: 45 * MINUTE },
    ],
    likes: ["maya_patel", "leo_chen", "devon_w", "emily_nguyen", "priya_s"],
  },
  {
    author: "jordan_ellis",
    category: "gaming",
    title: "Looking for a Diamond+ duo, evenings only",
    body: "Chill comms, no tilt. Drop your rank and main below.",
    ago: 4 * HOUR,
    replies: [
      { author: "marcus_j", body: "Plat 3 in Rocket League, but I'm learning VALORANT. Down to watch and learn.", ago: 3 * HOUR },
    ],
    likes: ["marcus_j", "leo_chen"],
  },
  {
    author: "sam_rivera",
    category: "friends",
    title: "Thrifting trip to Plaza Midwood this Saturday?",
    body: "Planning to hit a few shops around noon and grab food after. Anyone want to come along? Reply and I'll start a group chat.",
    ago: DAY + 3 * HOUR,
    replies: [
      { author: "emily_nguyen", body: "Yes please! I've been wanting to go.", ago: DAY },
      { author: "priya_s", body: "I'm in if we can get coffee too.", ago: 20 * HOUR },
    ],
    likes: ["emily_nguyen", "priya_s", "maya_patel"],
  },
  {
    author: "devon_w",
    category: "general",
    title: "Best quiet study spots that aren't Atkins?",
    body: "Atkins is packed every finals week. Where do you go when you really need to focus?",
    ago: 2 * DAY,
    replies: [
      { author: "maya_patel", body: "The Student Union early in the morning is almost empty.", ago: 2 * DAY - 2 * HOUR },
      { author: "aisha_rahman", body: "Empty classrooms in Woodward after 6 PM.", ago: 2 * DAY - 5 * HOUR },
      { author: "leo_chen", body: "Duke Centennial Hall lobby. Big tables, good outlets.", ago: DAY + 12 * HOUR },
    ],
    likes: ["maya_patel", "aisha_rahman", "emily_nguyen", "leo_chen", "jordan_ellis", "sam_rivera"],
  },
  {
    author: "leo_chen",
    category: "gaming",
    title: "Smash Ultimate meetup in the Union on Thursday",
    body: "Bringing a Switch and two extra controllers at 7 PM. All skill levels welcome.",
    ago: 3 * DAY,
    replies: [{ author: "jordan_ellis", body: "I'll bring my GameCube controller.", ago: 3 * DAY - 4 * HOUR }],
    likes: ["jordan_ellis", "marcus_j"],
  },
  {
    author: "emily_nguyen",
    category: "study",
    title: "First year here — how do you keep up with readings?",
    body: "I'm falling behind in PSYC 1101. Any tips for staying on top of readings without spending all night on them?",
    ago: 5 * DAY,
    replies: [
      { author: "priya_s", body: "Skim the headings and summary first, then read for the answers to the review questions.", ago: 5 * DAY - 6 * HOUR },
      { author: "aisha_rahman", body: "Block 30 minutes right after class. It adds up fast.", ago: 4 * DAY },
    ],
    likes: ["priya_s", "aisha_rahman", "sam_rivera"],
  },
  {
    author: "marcus_j",
    category: "friends",
    title: "Who's going to the basketball game Saturday?",
    body: "Looking for people to sit with in the student section. Freshman, don't know many people yet!",
    ago: 6 * DAY,
    replies: [{ author: "jordan_ellis", body: "We'll be there. Meet outside the Halton Arena entrance.", ago: 6 * DAY - 3 * HOUR }],
    likes: ["jordan_ellis"],
  },
];

async function portrait(file: string) {
  const bytes = await readFile(new URL(`../public/assets/${file}`, import.meta.url));
  return processPhoto(bytes);
}

/** Removes every demo account; deleting a user removes everything they made. */
export async function clearDemo(db: Db) {
  const result = await db
    .deleteFrom("users")
    .where("email", "like", `%@${DEMO_EMAIL_DOMAIN}`)
    .executeTakeFirst();
  return Number(result.numDeletedRows ?? 0);
}

export async function demoLoaded(db: Db) {
  return Boolean(
    await db
      .selectFrom("users")
      .select("id")
      .where("email", "like", `%@${DEMO_EMAIL_DOMAIN}`)
      .executeTakeFirst(),
  );
}

/**
 * Adds the demo data. Does nothing when it's already there, unless `reset`
 * is set, which deletes the demo accounts (and everything they made) first.
 */
export async function seedDemo(
  db: Db,
  { reset = false, now = new Date() }: { reset?: boolean; now?: Date } = {},
) {
  if (reset) await clearDemo(db);
  else if (await demoLoaded(db)) return { created: false };

  // Every demo account shares one password, so hash it once.
  const passwordHash = await hashPassword(demoPassword());
  const photos = new Map<string, Buffer>();
  for (const student of DEMO_STUDENTS)
    if (student.photo) photos.set(student.username, await portrait(student.photo));
  const at = (ago: number) => new Date(now.getTime() - ago);

  await db.transaction().execute(async (trx) => {
    const profileIds = new Map<string, number>();
    const userIds = new Map<string, number>();
    for (const [index, student] of DEMO_STUDENTS.entries()) {
      const user = await trx
        .insertInto("users")
        .values({
          username: student.username,
          email: `${student.username}@${DEMO_EMAIL_DOMAIN}`,
          password_hash: passwordHash,
          // Joined over the past few weeks, in list order.
          created_at: at((30 - index) * DAY),
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      const photo = photos.get(student.username);
      const profile = await trx
        .insertInto("profiles")
        .values({
          user_id: user.id,
          age: student.age,
          class: student.class,
          gender: student.gender,
          pronouns: student.pronouns ?? null,
          major: student.major,
          bio: student.bio,
          visibility: student.visibility ?? "campus",
          profile_picture: photo ? PHOTO_URL : null,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      profileIds.set(student.username, profile.id);
      userIds.set(student.username, user.id);
      if (photo)
        await trx.insertInto("profile_photos").values({ profile_id: profile.id, image: photo }).execute();

      const types: string[] = [];
      if (student.friends) {
        types.push("friends");
        await trx
          .insertInto("friend_finder")
          .values({ user_id: user.id, interest: student.friends.interest, hangouts: student.friends.hangouts ?? null })
          .execute();
      }
      if (student.study) {
        types.push("study");
        const { additional_info = null, availability = null, meeting_place = null, ...rest } = student.study;
        await trx
          .insertInto("study_finder")
          .values({ user_id: user.id, ...rest, additional_info, availability, meeting_place })
          .execute();
      }
      if (student.gaming) {
        types.push("gaming");
        const g = student.gaming;
        await trx
          .insertInto("gaming_finder")
          .values({
            user_id: user.id,
            games: g.games,
            platforms: g.platforms,
            rank: g.rank ?? null,
            main_role: g.main_role ?? null,
            main_character: g.main_character ?? null,
            play_style: g.play_style ?? null,
            voice_chat: g.voice_chat ?? null,
            availability: g.availability ?? null,
          })
          .execute();
      }
      if (student.dating) {
        types.push("dating");
        await trx
          .insertInto("dating_preferences")
          .values({ user_id: user.id, ...student.dating })
          .execute();
      }
      if (types.length)
        await trx
          .insertInto("companion_types")
          .values(types.map((type) => ({ user_id: user.id, type })))
          .execute();
    }

    const id = (username: string) => {
      const profileId = profileIds.get(username);
      if (!profileId) throw new Error(`Demo data names an unknown student: ${username}`);
      return profileId;
    };
    for (const [a, b] of FRIENDS) {
      const [first, second] = orderedPair(id(a), id(b));
      await trx
        .insertInto("friends")
        .values({ profile_a_id: first, profile_b_id: second, created_at: at(10 * DAY) })
        .execute();
    }
    for (const [sender, receiver] of REQUESTS)
      await trx
        .insertInto("friend_request")
        .values({ sender_id: id(sender), receiver_id: id(receiver), created_at: at(3 * HOUR) })
        .execute();

    for (const [from, to] of DATING_LIKES) {
      const fromId = userIds.get(from);
      const toId = userIds.get(to);
      if (!fromId || !toId) throw new Error(`Demo data names an unknown student: ${from} or ${to}`);
      await trx
        .insertInto("dating_likes")
        .values({ from_user_id: fromId, to_user_id: toId, liked: true, created_at: at(2 * HOUR) })
        .execute();
    }

    for (const thread of THREADS) {
      const created = at(thread.ago);
      const row = await trx
        .insertInto("threads")
        .values({
          profile_id: id(thread.author),
          category: thread.category,
          title: thread.title,
          body: thread.body,
          created_at: created,
          updated_at: created,
        })
        .returning("id")
        .executeTakeFirstOrThrow();
      for (const reply of thread.replies)
        await trx
          .insertInto("threads_reply")
          .values({ thread_id: row.id, profile_id: id(reply.author), body: reply.body, created_at: at(reply.ago) })
          .execute();
      if (thread.likes.length)
        await trx
          .insertInto("thread_likes")
          .values(thread.likes.map((username) => ({ thread_id: row.id, profile_id: id(username) })))
          .execute();
    }
  });
  return { created: true };
}

/**
 * Direct messages between norm and two friends, oldest first. `ago` is how
 * long before seeding each was sent. `unread` marks where norm stopped
 * reading, so the inbox has something to show as new.
 */
const CONVERSATIONS: {
  with: string;
  messages: { from: string; body: string; ago: number; unread?: boolean }[];
}[] = [
  {
    with: "maya_patel",
    messages: [
      { from: "maya_patel", body: "Are you still coming to the ITSC 2214 study group Tuesday?", ago: 26 * HOUR },
      { from: DEMO_USERNAME, body: "Yes! Atkins after 4 works for me.", ago: 25 * HOUR },
      { from: "maya_patel", body: "Perfect. I'll grab a table on the third floor.", ago: 24 * HOUR },
      { from: DEMO_USERNAME, body: "I'll bring the practice exam from last year.", ago: 23 * HOUR },
    ],
  },
  {
    with: "jordan_ellis",
    messages: [
      { from: DEMO_USERNAME, body: "Smash night at the Union this Friday?", ago: 3 * HOUR },
      { from: "jordan_ellis", body: "Definitely. I'll bring my GameCube controller.", ago: 2 * HOUR },
      { from: "jordan_ellis", body: "Leo's coming too, so we can do doubles.", ago: 90 * MINUTE, unread: true },
      { from: "jordan_ellis", body: "Meet by the game room at 7?", ago: 80 * MINUTE, unread: true },
    ],
  },
];

/**
 * Adds norm's demo conversations. Does nothing when norm already has one (so
 * it's safe to run again), or when the demo students aren't loaded.
 * Deleting the demo accounts removes these too (ON DELETE CASCADE).
 */
export async function seedDemoMessages(
  db: Db,
  { now = new Date() }: { now?: Date } = {},
) {
  const at = (ago: number) => new Date(now.getTime() - ago);
  return db.transaction().execute(async (trx) => {
    const usernames = [DEMO_USERNAME, ...CONVERSATIONS.map((c) => c.with)];
    const rows = await trx
      .selectFrom("users")
      .innerJoin("profiles", "profiles.user_id", "users.id")
      .select(["users.username", "profiles.id as profileId"])
      .where("users.username", "in", usernames)
      .execute();
    const profileIds = new Map(rows.map((row) => [row.username, row.profileId]));
    const norm = profileIds.get(DEMO_USERNAME);
    if (norm === undefined) return { created: false };

    const existing = await trx
      .selectFrom("conversations")
      .select("id")
      .where((eb) => eb.or([eb("profile_a_id", "=", norm), eb("profile_b_id", "=", norm)]))
      .executeTakeFirst();
    if (existing) return { created: false };

    const id = (username: string) => {
      const profileId = profileIds.get(username);
      if (profileId === undefined) throw new Error(`Demo messages name an unknown student: ${username}`);
      return profileId;
    };
    for (const conversation of CONVERSATIONS) {
      const [first, second] = orderedPair(norm, id(conversation.with));
      const { messages } = conversation;
      const row = await trx
        .insertInto("conversations")
        .values({
          profile_a_id: first,
          profile_b_id: second,
          created_at: at(messages[0].ago),
          last_message_at: at(messages[messages.length - 1].ago),
        })
        .returning("id")
        .executeTakeFirstOrThrow();

      // Norm has read everything before the first unread message; the
      // friend has read the whole conversation.
      let normRead = 0;
      let lastId = 0;
      for (const message of messages) {
        const inserted = await trx
          .insertInto("messages")
          .values({
            conversation_id: row.id,
            sender_id: id(message.from),
            body: message.body,
            created_at: at(message.ago),
          })
          .returning("id")
          .executeTakeFirstOrThrow();
        lastId = inserted.id;
        if (!message.unread) normRead = inserted.id;
      }
      const normIsA = first === norm;
      await trx
        .updateTable("conversations")
        .set({
          profile_a_last_read: normIsA ? normRead : lastId,
          profile_b_last_read: normIsA ? lastId : normRead,
        })
        .where("id", "=", row.id)
        .execute();
    }
    return { created: true };
  });
}
