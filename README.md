# Family Hub

A wall-screen family planner: kids' chores and stars, rewards, meals, groceries, calendar, and a photo frame.
Built with Next.js 14 (App Router), Tailwind, and Turso (libSQL) through Drizzle. Many families can share one
deployment; every row is scoped to its family.

## Architecture Highlights

- **Airtable → Turso/Drizzle migration.** The app moved off Airtable's rate-limited API to a libSQL database with a typed Drizzle schema and automatic migrations (`npm run build` applies them on every deploy). A CSV importer (`npm run import:airtable`) moves an existing Airtable base across without using its API.
- **SSRF-safe external fetching.** Calendar links are typed in by families and fetched by the server, so they must be public `https://` addresses: private, loopback, and link-local ranges are rejected, and DNS results are checked before connecting. Picture downloads are limited to known hosts.
- **iPadOS 15.8 kiosk support.** Targets Safari 15 (`browserslist`) so old iPads can run it full-time: a home-screen layout with no browser toolbar, an idle photo frame and sleep schedule, tap-through protection when the screen wakes, and shared screens that connect with a one-time code instead of a login.

## Run it locally

```bash
npm install
npm run db:migrate   # creates ./data/hub.db
npm run dev
```

Open http://localhost:3000 and choose "Create a family". With no environment variables, local development uses a SQLite file at `data/hub.db`.

## Configuration

Copy [`.env.example`](.env.example) to `.env.local`. Only these matter in production:

| Variable | Required | Purpose |
|---|---|---|
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | production | your Turso database (`turso db show <name> --url`, `turso db tokens create <name>`) |
| `AUTH_SECRET` | production | signs parent-mode cookies (`openssl rand -hex 32`) |
| `SIGNUP_CODE` | optional | if set, new families must enter it to sign up |
| `APP_URL` | optional | public URL, used for the Google redirect |
| `PIXABAY_API_KEY` | optional | picture search |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | optional | photo frame import from Google Photos |

## Database and migrations

The schema lives in `src/db/schema.ts`. After changing it:

```bash
npm run db:generate   # writes a SQL file into ./drizzle
npm run db:migrate    # applies pending migrations
```

Keep changes additive (new tables or columns) so an older version keeps working during a deploy.

## Deploying

1. Create the database: `turso db create family-hub`, then copy its URL and a token.
2. Import the repo into Vercel and add the variables above (tick both Production and Preview).
3. Deploy. The build runs the migrations against Turso first.

Variables only reach builds that start after you add them, so redeploy after changing one.

## Testing

```bash
npm test
```

37 tests run against a throwaway SQLite database, with no network or Turso account needed:

- **`server.test.ts` (27):** accounts and sign-in, shared-screen pairing and lockouts, chores and star accounting, up-for-grabs chores, rewards and shared jars, admin undo of recent chores, permission levels, isolation between families, and meals/shopping/people.
- **`google.test.ts` (7):** signed values and the Google Photos picker import, against a stand-in Google.
- **`import.test.ts` (3):** the Airtable CSV importer.

## Importing from Airtable

Export each table as CSV into a folder (for example `./airtable-export`, which is git-ignored), then:

```bash
npm run import:airtable -- --dir ./airtable-export --email you@example.com --dry-run
npm run import:airtable -- --dir ./airtable-export --email you@example.com
```

Create your account in the app first. The script prints which database it is using; to import into Turso, set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` on the command line.

## Google Photos for the photo frame

Google only lets apps read photos a person picks, so this copies the chosen pictures into your own storage; it is not a live album sync.

1. Create a project at https://console.cloud.google.com and enable the **Google Photos Picker API**.
2. Create an OAuth client (type: Web application).
3. Add the redirect URI `https://YOUR-DOMAIN/api/google/callback` (and `http://localhost:3000/api/google/callback` for testing).
4. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
5. In the app: Admin → Photo frame → Add from Google Photos.

Uploading photos directly works without any of this.

## How it works

- **Shared screens** (the kitchen iPad) connect with a 6-character code from Admin → Screens. They can tick off chores, claim up-for-grabs chores, and move stars into rewards. Anything else asks for the family PIN, which unlocks "parent mode" until the screen is idle for 5 minutes.
- **Parents** sign in with email and password and get the Admin page: set stars, edit reward jars, revoke earned rewards, undo chores from the last 3 days, and manage photos, screens, people, and settings.
- **Up for grabs:** chores with no owner. Whoever picks one gets it assigned and completed, plus the stars if they're a kid.
- **Parent reminders:** Mom and Dad appear in a strip on the Today tab. Their items never earn stars, can start on a date and stay until done, and can be private (hidden on shared screens until a parent unlocks).

## Before opening this to other families

- Email verification and password reset are not built yet.
- Open-Meteo's free tier and Vercel Hobby are for non-commercial use; use paid plans if you charge.
- Keep `SIGNUP_CODE` set until you want public signups.
