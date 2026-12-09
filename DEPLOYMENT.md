# Deploying Norm's Network

Production runs on [Render](https://render.com): one Node web service and one managed
PostgreSQL 17 database, both described in [`render.yaml`](render.yaml).

## Why Render and not Vercel

- **It is a long-running Express server.** `server.ts` calls `app.listen`, keeps a `pg`
  connection pool open, and shuts it down on `SIGTERM`. Vercel runs code as short-lived
  serverless functions, so the server would have to be rewritten, and every cold start
  would open new database connections.
- **It needs a real PostgreSQL database.** Render hosts Postgres 17 next to the app (same
  version as `compose.yaml` and CI) and connects them over a private network. Vercel has
  no database of its own; it would mean a third-party Postgres plus a pooler.
- **Migrations, sessions and photos live in Postgres.** Kysely migrations run on each
  deploy, login sessions are rows in `sessions`, and profile photos are `bytea` rows in
  `profile_photos`, so nothing is lost when Render replaces the server's disk.
- **`sharp` (photo processing) is a native module** that runs as-is on a normal Node host.

## How a deploy happens

1. A commit lands on `main` (a merged PR or a direct push).
2. `.github/workflows/database.yml` builds the app and runs every test against PostgreSQL 17.
3. If that passes, `.github/workflows/deploy.yml` calls the Render deploy hook for that exact commit.
4. Render runs `npm ci --include=dev && npm run build`, then starts the app with
   `npm run db:migrate && exec node --import tsx server.ts`, so pending migrations are
   applied before it serves traffic. `exec` makes Node the process Render sends `SIGTERM`
   to on the next deploy, so it finishes in-flight requests before stopping.
5. Render waits for `/health` to answer before switching traffic to the new version.
   With `RENDER_API_KEY` set, the workflow also waits for the deploy to go live and then
   checks that `/health` reports `"database": "connected"`.

Pull requests and other branches are tested but never deployed. To redeploy `main` by
hand, open **Actions > Deploy to Render > Run workflow**.

## One-time setup

### 1. Create the Render services

1. Sign up at <https://dashboard.render.com> with GitHub, and give Render access to this repository.
2. **New > Blueprint**, pick this repository, branch `main`. Render reads `render.yaml` and
   creates the `normnetwork` web service and the `normnetwork-db` database, and sets
   `DATABASE_URL` for you.
3. The first deploy runs right away. When it finishes, open
   `https://<your-service>.onrender.com/health`; it should say `"database":"connected"`.

### 2. Connect GitHub Actions

In Render, open the `normnetwork` service > **Settings > Deploy Hook** and copy the URL.

In GitHub, **Settings > Secrets and variables > Actions**:

| Name | Kind | Required | Value |
|---|---|---|---|
| `RENDER_DEPLOY_HOOK_URL` | Secret | Yes | The deploy hook URL (keep it secret: anyone with it can deploy) |
| `RENDER_API_KEY` | Secret | Recommended | Render **Account Settings > API Keys**. Lets the workflow wait for the deploy and fail if it fails |
| `RENDER_APP_URL` | Variable | Recommended | e.g. `https://normnetwork.onrender.com`, used for the health check and shown on the Actions run |

## Environment variables

Set by `render.yaml`; change them in the Render dashboard under **Environment**.

| Variable | Value | Notes |
|---|---|---|
| `DATABASE_URL` | From `normnetwork-db` | Private internal connection string |
| `NODE_ENV` | `production` | Secure (HTTPS-only) cookies, hides error details, serves the built assets |
| `NODE_VERSION` | `24` | Same as CI |
| `ALLOWED_EMAIL_DOMAINS` | `charlotte.edu,uncc.edu` | Sign-up email domains |
| `CONTACT_EMAIL` | You choose | Shown on the guidelines, privacy, and terms pages as how to reach the team and report problems. Render asks for it when the Blueprint is applied; without it those pages link to GitHub issues |
| `PORT` | Set by Render | Read by `server.ts` |

Optional, with defaults that suit one Render instance:

| Variable | Default | Notes |
|---|---|---|
| `DATABASE_POOL_MAX` | `5` | Database connections per server. Keep it under the database plan's connection limit |
| `DATABASE_STATEMENT_TIMEOUT_MS` | `15000` | Longest a page's query may run. Migrations have no limit |
| `TRUST_PROXY` | `1` in production | Proxies in front of the app. Render has one; it lets rate limits see each visitor's address |
| `LOG_REQUESTS` | on in production | One line per request: method, path, status, time, user number. Never query strings |

## Plans and costs

`render.yaml` uses the **free** plans so you can try it without paying:

- The free web service sleeps after 15 minutes without traffic; the next visit takes
  about a minute to wake it.
- **The free database expires 30 days after it is created and has no backups.**
  Before real students sign up, change the database `plan` to `basic-256mb` (or higher)
  in `render.yaml` or in the dashboard, and the web service to `starter` if you want it
  always on.

## For the class demo

`render.yaml` turns on `DEMO_MODE`, so the first deploy adds the demo students and
threads, and the log-in page shows **Log in as norm** (password `niners-demo`).

- To reset the demo before presenting, run `npm run db:seed -- --reset` from the
  service's **Shell** (paid plans), or locally with `DATABASE_URL` set to the database's
  **External** connection string.
- The free database is **deleted 30 days after it's created**. If the presentation is
  more than 30 days after you set up Render, upgrade the database or recreate it (the
  next deploy adds the demo data again).
- The free web service sleeps after 15 minutes without traffic. Open the site a minute
  before presenting so it's awake.

## If it were ever opened to real students

- [ ] **Upgrade the database plan.** The free database is deleted after 30 days and has
      no backups. Change `normnetwork-db` to `basic-256mb` or higher.
- [ ] **Upgrade the web service** to `starter` so the first visit after 15 idle minutes
      doesn't take a minute. Optional, but students notice.
- [ ] **Set `CONTACT_EMAIL`** to an inbox the team reads. The Community Guidelines tell
      students to report problems there.
- [ ] **Read the policy pages** (`/guidelines`, `/privacy`, `/terms`, in
      `src/features/site/LegalPage.tsx`) and make sure they're accurate for your team. In particular, the
      terms say Norm's Network is run by students and isn't an official UNC Charlotte
      service; confirm that, and have someone at the university review the pages if the
      app will be promoted to students.
- [ ] **Decide on email verification.** Sign-up only checks the email's domain. Anyone can
      register with another student's address. See "Still to build" in the README.
- [ ] Optionally add a custom domain in Render (**Settings > Custom Domains**). HTTPS and
      HSTS work on it automatically.

## What production does differently

With `NODE_ENV=production`:

- Session cookies are `Secure` (HTTPS only), and HSTS tells browsers to always use HTTPS.
- The Content-Security-Policy only allows the site's own script (`script-src 'self'`).
  Adding an analytics or chat widget means adding its host to `middleware/security.ts`.
- Error pages say "Something went wrong" instead of showing the error; details go to the
  Render logs.
- Every request is logged, and expired sessions are cleaned up every hour.

Rate limits (log-in, sign-up, posts, friend requests) are kept in memory, in
`lib/rate-limit.ts`. That is correct for one instance. If you ever run more than one
instance, move the counters to Postgres or Redis, or each instance will allow the full
limit.

## Migrations

`npm run db:migrate` runs at every start and does nothing when the database is already
current. A migration that fails stops the new version from starting, and Render keeps
the previous version serving. To roll back the last migration, open the service's
**Shell** in Render (paid plans) and run `npm run db:rollback`, or run it locally with
`DATABASE_URL` set to the database's **External** connection string.
