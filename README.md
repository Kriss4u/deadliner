# Deadliner

Set a goal with a deadline, ship it, and let other developers vote on whether it's really done.

> Work in progress.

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

Set `DATABASE_URL` in `.env`, e.g. `postgres://deadliner:choose-a-password@localhost:5432/deadliner`.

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
| `npm test` | Run tests (integration tests need `TEST_DATABASE_URL` in `.env.test`) |
| `npm run typecheck` | Type-check without building |
| `npm run build` / `npm start` | Compile to `dist/` and run it (production) |

## Project structure

```
src/
  app.ts            Express app: middleware and routes
  server.ts         Entry point: config, database, HTTP server
  config.ts         Environment variables, validated with zod
  db/               Connection pool, transactions, migration runner
  lib/              Small shared helpers (HTML templating)
  middleware/       Security headers, error handling
  routes/           HTTP routes
  views/            Server-rendered pages
migrations/         SQL migrations, applied in order
public/             CSS, icons
test/               Tests
```
