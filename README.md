# Family Hub

A wall-screen family planner: kids' chores and stars, rewards, meals, groceries, calendar, and a photo frame.
Next.js 14 (App Router) + Turso (libSQL) via Drizzle. Many families can share one deployment; every row is scoped by family.

## Run it locally

```bash
npm install
npm run db:migrate   # creates ./data/hub.db
npm run dev
```

With no environment variables, local development uses `file:./data/hub.db`. Open http://localhost:3000, choose "Create a family", and set a PIN.

## Environment variables

| Variable | Needed | Purpose |
|---|---|---|
| `TURSO_DATABASE_URL` | production | e.g. `libsql://your-db-yourorg.turso.io` |
| `TURSO_AUTH_TOKEN` | production | token for that database |
| `AUTH_SECRET` | production | long random string (`openssl rand -hex 32`); signs parent-mode cookies |
| `SIGNUP_CODE` | optional | if set, new families must enter this code to sign up (keeps strangers out) |
| `APP_URL` | optional | public URL, used for the Google redirect |
| `PIXABAY_API_KEY` | optional | picture search |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | optional | photo frame import from Google Photos |

## Database and migrations

Schema lives in `src/db/schema.ts`. After changing it:

```bash
npm run db:generate   # writes a SQL file into ./drizzle
npm run db:migrate    # applies pending migrations
```

`npm run build` runs migrations first, so every deploy migrates itself. Keep changes additive (new tables or columns) and old versions keep working during a deploy.

### Turso setup

```bash
turso db create family-hub
turso db show family-hub --url
turso db tokens create family-hub
```

Put the URL and token in your host's environment variables (Vercel: Project → Settings → Environment Variables).

## Google Photos for the photo frame

Google only lets apps read photos the person picks themselves, so this copies the pictures you choose into your own storage (it is not a live album sync).

1. Create a project at https://console.cloud.google.com and enable the **Google Photos Picker API**.
2. Create an OAuth client (type: Web application).
3. Add the redirect URI `https://YOUR-DOMAIN/api/google/callback` (and `http://localhost:3000/api/google/callback` for testing).
4. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
5. In the app: Admin → Photo frame → Add from Google Photos.

Uploading photos directly works without any of this.

## Importing from Airtable

Export each table as CSV into a folder, then:

```bash
npm run import:airtable -- --dir ./airtable-export --email you@example.com --dry-run
npm run import:airtable -- --dir ./airtable-export --email you@example.com
```

## How the pieces work

- **Shared screens** (the kitchen iPad) connect with a 6-character code from Admin → Screens. They can tick off chores, claim up-for-grabs chores, and move stars into rewards. Anything else asks for the family PIN, which unlocks "parent mode" for 5 minutes of inactivity.
- **Parents** sign in with email and password and get the Admin page: set stars, edit reward jars, revoke earned rewards, undo chores from the last 3 days, manage photos, screens, people, and settings.
- **Up for grabs**: chores with no owner. Whoever picks one gets it assigned and completed (and the stars, if a kid).
- **Parent reminders**: Mom and Dad appear in a strip on the Today tab. Their items never earn stars, can have a "show starting on" date, stay until done, and can be marked private (hidden on shared screens until a parent unlocks).

## Before opening this to other families

- Add email verification and password reset (not built yet).
- Open-Meteo's free tier is for non-commercial use, and Vercel Hobby is non-commercial. Use paid plans if you charge.
- Use `SIGNUP_CODE` until you are ready for public signups.
