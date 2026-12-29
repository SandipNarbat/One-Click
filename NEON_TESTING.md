# Testing on Neon Postgres (temporary)

Why: Render free has an ephemeral filesystem, so the SQLite file was wiped on
every restart/redeploy/spin-down. On this branch the database lives in Neon
Postgres (free), so test data survives Render restarts.

## Backup / rollback
- Backup branch: `backup/sqlite-before-neon-2026-12-29` (exact SQLite state,
  commit ce404307c83736dcf3272b8a3482c18c77171ed0).
- `main` was not changed by this work.
- To roll back after testing: point Render back at the backup/main branch and
  remove the Neon `DATABASE_URL` env var (SQLite default returns), or merge
  the backup branch. Data entered in Neon does not move back to SQLite
  automatically.

## What changed on this branch
- `prisma/schema.prisma`: datasource provider `sqlite` -> `postgresql`.
- `server/index.js`: no SQLite fallback; the app now fails fast if
  `DATABASE_URL` is missing instead of silently using a local file.
- `package.json`: `postinstall: prisma generate` so Render builds the client.
- `.env.example`: documents the required variable (no real secret).

## One-time setup
1. Create a free project at neon.com and copy the connection string.
2. Render > backend service > Environment: set `DATABASE_URL` to that string.
3. Render > Settings: set the branch to `testing/neon-postgres` and deploy.
   The existing boot-time `prisma db push` creates the tables in Neon.
   Do NOT run `prisma migrate deploy` — the old migrations are SQLite SQL.
4. Add test data from the Vercel frontend, restart the Render service, and
   confirm the data is still there.

Never commit the real Neon connection string to GitHub.
