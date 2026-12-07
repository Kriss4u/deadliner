import { pathToFileURL } from 'node:url';
import { createPool, transaction, type Db } from './pool.js';

/**
 * Development data: a few demo users and goals in every state, so the feed,
 * goal pages and voting can be tried locally.
 *
 *   npm run seed                     create / reset demo data
 *   npm run seed -- --eligible you   also let user "you" vote right away
 *
 * Demo users have logins starting with "demo-" and cannot sign in.
 */
const DAY = 86_400_000;
const HOUR = 3_600_000;

const DEMO_USERS = ['alice', 'bob', 'carol', 'dan', 'erin', 'frank'];

interface DemoGoal {
  author: string;
  title: string;
  description: string;
  repo: string;
  status: 'active' | 'voting' | 'done' | 'failed' | 'unverified';
  created: number;
  deadline: number;
  submitted?: boolean;
  votes?: Array<[voter: string, done: boolean, reason?: string]>;
}

const GOALS: DemoGoal[] = [
  {
    author: 'alice',
    title: 'Ship a CLI weather app with offline cache',
    description:
      'A command line tool that shows the forecast for any city.\n\n- `sky <city>` prints today and the next 3 days\n- results are cached for 1 hour and work offline\n- installable with npm i -g',
    repo: 'skycli',
    status: 'voting',
    created: -16 * DAY,
    deadline: -2 * DAY,
    submitted: true,
    votes: [['bob', true], ['erin', true]],
  },
  {
    author: 'bob',
    title: 'Finish the multiplayer lobby for my Unity game',
    description:
      'Players can create and join rooms.\n\n- room list refreshes every 5 seconds\n- host can kick players\n- game starts when everyone is ready',
    repo: 'lobby-unity',
    status: 'voting',
    created: -10 * DAY,
    deadline: -6 * DAY,
    submitted: true,
    votes: [['alice', false, 'Kick button does nothing in the build I tried.']],
  },
  {
    author: 'carol',
    title: 'Launch my portfolio site with a blog',
    description: 'Personal site with projects, about page and a markdown blog. Deployed with a custom domain and Lighthouse score above 90.',
    repo: 'portfolio',
    status: 'active',
    created: -4 * DAY,
    deadline: 3 * DAY,
  },
  {
    author: 'dan',
    title: 'Write a Telegram bot that tracks gym sessions',
    description: 'The bot records sets and reps from simple messages and sends a weekly summary every Sunday.',
    repo: 'gymbot',
    status: 'active',
    created: -6 * DAY,
    deadline: 12 * HOUR,
    submitted: true,
  },
  {
    author: 'erin',
    title: 'Release v1.0 of my Markdown to PDF converter',
    description: 'Supports tables, code highlighting and a table of contents. Published on npm with docs.',
    repo: 'md2pdf',
    status: 'done',
    created: -30 * DAY,
    deadline: -9 * DAY,
    submitted: true,
    votes: [['alice', true], ['bob', true], ['carol', true], ['dan', false, 'Table of contents breaks with nested headings.']],
  },
  {
    author: 'frank',
    title: 'Build a habit tracker PWA',
    description: 'Installable web app with daily check-ins, streaks and offline support.',
    repo: 'habits',
    status: 'failed',
    created: -20 * DAY,
    deadline: -5 * DAY,
  },
];

export async function seed(db: Db, eligibleLogin?: string): Promise<void> {
  const now = Date.now();
  await transaction(db, async (c) => {
    await c.query(`DELETE FROM users WHERE github_login LIKE 'demo-%'`);

    const ids: Record<string, string> = {};
    for (const [i, name] of DEMO_USERS.entries()) {
      const { rows } = await c.query(
        `INSERT INTO users (github_id, github_login, display_name, github_created_at, github_public_repos,
                            email, email_verified_at, rules_accepted_at, onboarding_completed_at,
                            reputation, current_streak, best_streak, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, now(), now(), now(), $7, $8, $8, $9)
         RETURNING id`,
        [
          990_000_001 + i,
          `demo-${name}`,
          name[0]!.toUpperCase() + name.slice(1),
          new Date('2019-03-01'),
          5 + i * 3,
          `demo-${name}@example.invalid`,
          [420, 260, 180, 90, 310, 40][i],
          [3, 2, 1, 0, 4, 0][i],
          new Date(now - 60 * DAY),
        ],
      );
      ids[name] = String(rows[0].id);
    }

    for (const g of GOALS) {
      const deadline = new Date(now + g.deadline);
      const resolved = ['done', 'failed', 'unverified'].includes(g.status);
      const { rows } = await c.query(
        `INSERT INTO goals (user_id, title, description, repo_owner, repo_name, deadline_at, status,
                            submitted_at, submission_note, pinned_commit_sha, commits_during_goal,
                            voting_ends_at, resolved_at, votes_done, votes_not_done, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
         RETURNING id`,
        [
          ids[g.author],
          g.title,
          g.description,
          `demo-${g.author}`,
          g.repo,
          deadline,
          g.status,
          g.submitted ? new Date(deadline.getTime() - 3 * HOUR) : null,
          g.submitted ? 'Everything from the definition of done is in. Try it with the commands in the README.' : null,
          g.submitted ? 'a41f9c2d8e7b6a5f4c3d2e1f0a9b8c7d6e5f4a3b' : null,
          g.submitted ? 23 : null,
          g.status === 'active' ? null : new Date(deadline.getTime() + 7 * DAY),
          resolved ? new Date(deadline.getTime() + 7 * DAY) : null,
          resolved && g.votes ? g.votes.filter((v) => v[1]).length : null,
          resolved && g.votes ? g.votes.filter((v) => !v[1]).length : null,
          new Date(now + g.created),
        ],
      );
      for (const [voter, done, reason] of g.votes ?? []) {
        await c.query('INSERT INTO votes (goal_id, user_id, done, reason) VALUES ($1, $2, $3, $4)', [
          rows[0].id,
          ids[voter],
          done,
          reason ?? null,
        ]);
      }
    }

    if (eligibleLogin) {
      const { rows } = await c.query('SELECT id FROM users WHERE github_login = $1', [eligibleLogin]);
      if (!rows[0]) throw new Error(`User "${eligibleLogin}" not found. Sign in once before seeding.`);
      const id = rows[0].id;
      // Old enough to vote, with one finished goal of their own.
      await c.query(`UPDATE users SET created_at = now() - interval '30 days' WHERE id = $1`, [id]);
      await c.query(
        `INSERT INTO goals (user_id, title, description, repo_owner, repo_name, deadline_at, status,
                            submitted_at, submission_note, resolved_at, created_at)
         VALUES ($1, 'Demo: my first finished goal', 'Created by npm run seed so you can try voting locally.',
                 $2, 'demo', now() - interval '20 days', 'unverified', now() - interval '21 days',
                 'Seeded submission.', now() - interval '10 days', now() - interval '29 days')`,
        [id, eligibleLogin],
      );
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to seed demo data in production.');
    process.exit(1);
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is not set.');
    process.exit(1);
  }
  const flag = process.argv.indexOf('--eligible');
  const login = flag > -1 ? process.argv[flag + 1] : undefined;
  const db = createPool(url);
  seed(db, login)
    .then(() => console.log(`Demo data created${login ? `, ${login} can now vote` : ''}.`))
    .catch((err: Error) => {
      console.error('Seeding failed:', err.message);
      process.exitCode = 1;
    })
    .finally(() => db.end());
}
