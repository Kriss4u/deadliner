# Deadliner

Set a goal with a deadline, ship it, and let other developers vote on whether it's really done.

> Work in progress.

## Features

- Sign in with GitHub (only the public profile is read)
- Email confirmation and mandatory two-factor authentication (TOTP) with recovery codes
- Secure sessions: hashed tokens, HttpOnly cookies, CSRF protection, rate limiting
- Goals with a deadline, linked to the author's public GitHub repository
- Submission before the deadline pins the latest commit; the goal is frozen afterwards
- Community review: done / not done votes (a reason is required), hidden tally, one vote per person
- Automatic resolution: minimum 3 votes, 60% threshold, one extension; reputation and streaks

## Stack

- **Node.js 22+**, **TypeScript**, **Express 5** — server-rendered HTML, no frontend framework
- **PostgreSQL** with plain SQL migrations
- **zod** for validating configuration and input
- `node:test` for unit and integration tests

## Getting started

### 1. Database

Create a database and a user for the app (in `psql` as the `postgres` superuser):

```sql
CREATE ROLE deadliner WITH LOGIN PASSWORD 'choose-a-password';
CREATE DATABASE deadliner OWNER deadliner;
CREATE DATABASE deadliner_test OWNER deadliner;
```

### 2. Configuration

```bash
cp .env.example .env
```

Set in `.env`:

- `DATABASE_URL`, e.g. `postgres://deadliner:choose-a-password@localhost:5432/deadliner`
- `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` from a GitHub OAuth app
  (Settings → Developer settings → OAuth Apps, callback URL `http://localhost:3000/auth/github/callback`)

In development, confirmation emails are not sent: they are saved to `var/mail/` and the link is printed in the terminal.

### 3. Run

```bash
npm install
npm run migrate   # create / update tables
npm run dev       # http://localhost:3000, restarts on file changes
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server with auto-reload |
| `npm run migrate` | Apply new SQL migrations from `migrations/` |
| `npm run seed` | Add demo users and goals (development only). `npm run seed -- --eligible <login>` also lets that user vote right away |
| `npm test` | Run tests (integration tests need `TEST_DATABASE_URL` in `.env.test`) |
| `npm run typecheck` | Type-check without building |
| `npm run build` / `npm start` | Compile to `dist/` and run it (production) |

## Project structure

```
src/
  app.ts            Express app: middleware and routes
  server.ts         Entry point: config, database, HTTP server
  config.ts         Environment variables, validated with zod
  auth/             Session loading, CSRF, access guards
  db/               Connection pool, transactions, migration runner
  domain/           Product rules (limits, timeouts)
  repos/            Database access, one class per table
  services/         GitHub OAuth, email delivery
  lib/              Shared helpers: HTML templating, crypto, TOTP, rate limiting
  middleware/       Security headers, error handling
  routes/           HTTP routes
  views/            Server-rendered pages
migrations/         SQL migrations, applied in order
public/             CSS, icons
test/               Tests
```
