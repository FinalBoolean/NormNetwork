# Norm's Network
## Description
Welcome to Norm's Network, a hub for UNCC Students who are looking for people to talk to. Whether it be as a study buddy, a gaming partner, or a friend, NormsNetwork allows UNCC students to create a main profile for finding friends and navigate other parts of app to find the specific part they want and add information depending on the section they chose. Unlike other UNCC social networks, NormsNetwork seamlessly blends everything in one place so UNCC students don't have to go searching through tons of different apps to try and find people to communicate with.

## Source layout

Each directory in `src/features/` groups a feature's React pages, Express routes, and supporting TypeScript. For example, `src/features/threads/` contains the thread pages, router, database queries, and shared types. The finder groups its friend, study, and gaming searches in separate subdirectories. Profile preferences live in `src/features/profile/companions/`.

`src/app/routes.ts` mounts the feature routers and `src/app/App.tsx` selects the React page for each view. `src/main.tsx` hydrates the page in the browser.

## Sprint 4 Progress
Sprint 4 finished the last two features that showed sample data, added account settings and the policy pages that sign-up already promised, added demo data for presentations, and hardened the app as if real students would use it.
### Completed this sprint
**Public Threads** (`/threads`; migration 020)
- Post a thread under Study, Gaming, Friends, or General, with a title and details
- Read the newest threads first, filter by category, and page through older ones
- Reply, like or unlike, edit your own threads (marked "edited"), and delete your threads and replies; a thread's author can also remove replies on it
- Threads are only shown to signed-in students; posting needs a profile
- Author names link to their profile, and show their photo, only when their privacy settings allow it
- Limits: 10 new threads and 60 replies per student per hour
**Friend Finder** (`/finder/friends`, `/profile/friends`; migration 021)
- New friend profile: pick interests from quick picks or add your own, and list places you like to go
- Search by interest, major, class, or favorite place, and filter by any of your interests
- Students with the most interests in common come first; cards show where they like to hang out
**Direct messages** (`/messages`, `/messages/:username`; migration 023)
- Send private messages to your accepted friends; the inbox lists your conversations, newest first, with unread counts, and friends you haven't messaged yet
- Opening a conversation marks it read and shows the latest 50 messages, with a link to older ones
- You can only start or send messages to friends, and both of you need an active profile: you can't send while your profile is paused, or to a student who paused theirs
- After unfriending or pausing, the conversation history stays readable; only sending is blocked
- Delete your own messages; deleting a profile or account deletes its messages and conversations
- Names always show; photos and profile links follow the other student's privacy settings
- Limits: messages up to 2000 characters, and 120 messages per student per hour
**Account settings** (`/account`)
- Change your password (signs out every other device)
- Sign out everywhere else
- Delete your whole account, not just your profile, after confirming your username and password
**Demo data for presentations** (`npm run db:seed`)
- Ten sample students from the designs (Maya, Aisha, Jordan, Leo, and more), four with profile photos, each with friend, study, and gaming profiles
- Seven threads across every category, with replies and likes
- A demo account, **norm**, with two friends, two requests to answer, one sent request, and conversations with both friends (two unread messages from jordan_ellis)
- With `DEMO_MODE=1`, the log-in and sign-up pages show a **Log in as norm** button
**Policy pages**: Community Guidelines (`/guidelines`), Privacy Policy (`/privacy`), and Terms of Service (`/terms`), linked from sign-up and every sidebar
**Production hardening**
- Security headers on every response, including a strict Content-Security-Policy (only the site's own scripts run) and HSTS in production
- Log-in attempts are limited per network and per account (10 wrong passwords locks that account for 15 minutes); sign-ups, friend requests, posts, and direct messages are limited too
- Malformed or oversized request bodies get a 400 or 413 instead of a 500
- The database pool survives dropped connections instead of crashing the server, and slow queries time out after 15 seconds
- Graceful shutdown on deploys, hourly cleanup of expired sessions, one log line per request (no query strings)
- Built JavaScript is cached for a year (its file name changes with each build); other static files for an hour
- `robots.txt` keeps signed-in pages out of search engines
**Testing**: 255 automated tests in 18 files, all passing on PGlite and on a real PostgreSQL server
## Sprint 3 recap
Sprint 1 set up the database, the Express server, and placeholder pages. Sprint 2 added accounts, profiles, and a finished design for every page. Sprint 3 connected students to each other: they can say what kind of companion they're looking for, find real students on Discover and the Study Buddy and Gaming Partner finders, send and answer friend requests, open each other's profiles, and choose who can see their own profile.
### Completed in Sprint 3
**What you're looking for, and partner profiles** (PR #41; issues #18, #19, #20, #21)
- Choose any mix of Friends, Study partners, Gaming partners, and Dating at `/profile/companions`
- Study partner profile: subject, up to 5 courses, what you need help with, when you can meet, and a favorite study spot
- Gaming partner profile: games, platforms, rank, main role, main character, play style, comms, and when you play
- Dating preferences, for students 18 and older only
**Study Buddy and Gaming Partner finders** (PR #43; issue #23)
- Both finders show real students instead of sample cards
- Study Buddy Finder: search, a course filter, and students who share the most courses with you listed first
- Gaming Partner Finder: search, game and platform filters, and students who play the most of your games listed first
**Discover and connections** (PRs #44, #45, #46; issues #22, #25, #26, #27, #29)
- Discover (`/discover`) lists other students' profiles, with search and 12 profiles per page
- **Connect** sends a friend request; the other student can accept or decline it
- The Friends page (`/friends`) shows incoming requests, sent requests, and accepted friends
- The database now rejects invalid request statuses, requests to yourself, and duplicate pending requests (migration 016)
**Profile privacy and student profile pages** (PRs #47, #48; issues #24, #28)
- Every student has a profile page at `/users/:username`
- Names on Discover, the Friends page, and the Study Buddy and Gaming Partner finders link to that page
- Choose who can open your profile: **Only me** (the default), **Campus**, or **Friends**
- Hide your age, gender, or bio from everyone except yourself (migration 017)
**Friend Finder** (branch `friend-finder-profile-link`, PR pending)
- Signed-in students see a real student whose profile they're allowed to see, instead of sample data
- **View profile** opens that student's page; it no longer opens your own profile
**Testing**
- More than 170 automated tests in 12 test files, now also covering companions, partner profiles, both finders, discovery, friend requests, connections, and privacy
- GitHub Actions still builds the app and runs every test against PostgreSQL 17 on each push and pull request
### Sprint 2 recap
- **Accounts and authentication** (PR #35): sign up with a UNC Charlotte email, log in with your email or username, and stay signed in for 7 days
- **React and TypeScript migration** (PR #36): strict TypeScript, and React pages rendered on the server
- **App screens and design** (PR #37): sign-up, log-in, and home screens, plus designs for every main page
- **Profiles** (PRs #38, #40): create, edit, and delete your profile; upload a profile photo; pick your major from UNC Charlotte's official program list
### Feature status
| Page | Route | Status |
|---|---|---|
| Sign up / Log in | `/signup`, `/login` | Working |
| Home | `/` | Working |
| Profile | `/profile` | Working, including privacy settings, pausing, and deleting your profile (login required) |
| What you're looking for | `/profile/companions` | Working (login required) |
| Friend profile | `/profile/friends` | Working: interests and favorite places (login required) |
| Study partner profile | `/profile/study` | Working (login required) |
| Gaming partner profile | `/profile/gaming` | Working (login required) |
| Dating preferences | `/profile/dating` | Working, 18+ only (login required) |
| Student profile | `/users/:username` | Working, follows the student's privacy settings; Connect, Accept/Decline, or your current status (login required) |
| Discover | `/discover` | Search student profiles and send connection requests; follows each student's privacy settings (login required) |
| Friend Finder | `/finder/friends` | Working: real students one at a time, search, interest filters, and Connect; follows privacy settings (login required to see students) |
| Study Buddy Finder | `/finder/study` | Working: real students, search, course filters, and Connect on each card; follows privacy settings (login required) |
| Gaming Partner Finder | `/finder/gaming` | Working: real students, search, game and platform filters, and Connect on each card; follows privacy settings (login required) |
| Public Threads | `/threads`, `/threads/:id` | Working: post, filter by category, reply, like, edit, and delete (login required to read) |
| Friends | `/friends` | Incoming and sent requests, accept/decline, and accepted friends; private profiles show only a username (login required) |
| Messages | `/messages` | Working: your conversations with unread counts, and friends you can start a conversation with (login required) |
| Conversation | `/messages/:username` | Working: read, send, and delete your own messages; sending only to friends (login required) |
| Account settings | `/account` | Change password, sign out other devices, delete account (login required) |
| Policies | `/guidelines`, `/privacy`, `/terms` | Working (public) |
### Still to build
- **Email verification.** Sign-up checks for a UNC Charlotte address but doesn't yet confirm the student owns it, so someone could register with another student's email. This needs an email provider (for example Resend or SendGrid) and is the most important item before a wide launch. Password reset needs the same provider.
- **Reporting and blocking.** The guidelines ask students to report problems by email (`CONTACT_EMAIL`); there is no in-app report button, block list, or moderator view yet.
- Emoji reactions on threads (likes are done)
- Concentration on the main profile
## Intended Features
 ### Account & Verification
 - Sign-up with your verified UNC Charlotte email to ensure that only real UNCC students can join
 - Create a unique username and secure password.
 ### Main Profile
 - Profile picture
 - Personal Bio
 - Age, Gender, Pronouns
 - Class Standing
 - Major (option for concentration as well, if applicable)
 ### Finders for specialized interests (e.g. Study, Friend, Gaming)
 - Study Buddy finder: Input your subject, course, and additional info about what you need help with.
 - Gaming Partner finder: Input games you play, rank (or unranked), main character, main role, along with other important info for finding points of connection with other gamers. 
 - Friend Finder: Input hobbies/interests you have, places you like to go, and have the ability to filter by interests when looking for friends to make.
 ### Public Threads
 - Post public threads under a category (Study, Gaming, Friends, etc.) with a title and body.
 - Other students reply with thread posts, so you can find someone even if you don't know exactly where to look.
 - Ability to react to threads with likes and emoji reactions.
 - Threads track when they were created and last updated.
 ### Friend System
 - Send a friend request to another student.
 - Requests have a status (e.g., pending, accepted, declined) so senders and receivers can keep track.
 - Accepted requests will be added to your friends list.
## Technology Stack
- **Node.js 22.12+ and TypeScript (strict mode)**
- **React server-rendered pages with browser hydration; Vite for frontend assets**
- **Express 5 for routing and authentication**
- **PostgreSQL 17**
- **Kysely**
- **Docker Compose for local PostgreSQL**
- **Node's test runner + PGLite for local testing**
- **GitHub Actions for automated tests against PostgreSQL, and deploys to Render**
- **Render for hosting (web service + managed PostgreSQL)**
## Database
The database has seventeen tables, created by the 23 migrations in `migrations/`:
| Table | Purpose |
|---|---|
| `users` | Accounts: username, email, and password hash |
| `profiles` | Each student's main profile, including who can see it |
| `profile_photos` | Validated profile photo uploads |
| `companion_types` | What each student is looking for: friends, study, gaming, dating |
| `friend_finder` | Friend profiles: interests and favorite places |
| `study_finder` | Study partner profiles |
| `gaming_finder` | Gaming partner profiles |
| `dating_preferences` | Dating preferences (18+ only) |
| `dating_likes` | Likes and passes in the dating finder; two likes make a match |
| `threads` | Public threads |
| `threads_reply` | Replies to threads |
| `thread_likes` | Who liked each thread (added in Sprint 4) |
| `friend_request` | Friend requests and their status |
| `friends` | Accepted friendships |
| `conversations` | One private conversation per pair of students, with each student's last-read message (added in Sprint 4) |
| `messages` | Direct messages in a conversation (added in Sprint 4) |
| `sessions` | Login sessions (added in Sprint 2) |
![Entity relationship diagram](erd.png)
The diagram was made in Sprint 1, so it doesn't show the `sessions`, `profile_photos`, `companion_types`, or `dating_preferences` tables,
the columns migrations 013 and 014 added to `study_finder` and `gaming_finder`, the friend request rules from migration 016,
the columns migrations 017, 018, and 019 added to `profiles` (privacy, pronouns, and pausing),
the `thread_likes` table and thread rules from migration 020, the friend profile changes from migration 021,
or the `conversations` and `messages` tables from migration 023.
## Setup/Run Instructions
You need Node.js 22.12 or newer and Docker (for the local PostgreSQL database).
### 1. Clone the repository
```bash
git clone https://github.com/FinalBoolean/NormNetwork.git
cd NormNetwork
```
### 2. Install dependencies and configure
```bash
npm ci
cp .env.example .env
```
To sign up locally with a non-campus address, add its domain to `ALLOWED_EMAIL_DOMAINS` in `.env`.
### 3. Start the database and run migrations
```bash
npm run db:up       # PostgreSQL 17 in Docker, on localhost:5432
npm run db:migrate  # creates every table
```
`npm run db:status` lists applied migrations, `npm run db:rollback` undoes the last one, and `npm run db:down` stops the database.
### 4. Add the demo data (for presenting)
```bash
npm run db:seed
```
This adds the sample students, threads, connections, and messages. With `DEMO_MODE=1` in `.env` (the default in `.env.example`), the log-in page has a **Log in as norm** button; the password for every demo account is `niners-demo`.

Before presenting, run `npm run db:seed -- --reset` to undo anything you changed while practicing: it deletes the demo accounts and everything they made, then adds them again with fresh timestamps. `npm run db:seed -- --clear` removes them without adding them back. Accounts you made yourself are never touched; demo accounts are the ones with an `@demo.test` email.
### 5. Run the app
```bash
npm run dev
```
Open <http://localhost:3000>. Pages reload as you edit. <http://localhost:3000/health> shows whether the database is connected.
### 6. Test and build
```bash
npm test        # every test, on an in-memory PostgreSQL (PGlite); no Docker needed
npm run build   # type-checks, then bundles the browser code into dist/
```
To run the tests against a real PostgreSQL database like CI does, set `TEST_DATABASE_URL` to an empty database first. This also runs two concurrency tests that PGlite skips.

To try the production build locally: `npm run build`, then `NODE_ENV=production npm start`. Production sets Secure cookies, so log-in only works over HTTPS (or on `localhost` in most browsers).

## Deployment
The app deploys to Render (Node web service and managed PostgreSQL 17) from `render.yaml`. Every push to `main` is built and tested by GitHub Actions, and deployed only if the tests pass; migrations run automatically on deploy. See [DEPLOYMENT.md](DEPLOYMENT.md) for the one-time setup, required secrets, and why Render was chosen over Vercel.
