import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Db } from '../src/db/pool.js';
import { createDeps, type Deps } from '../src/deps.js';
import type { User } from '../src/repos/users.js';
import { GitHubRepos } from '../src/services/github-repos.js';
import { OutboxMailer } from '../src/services/mailer.js';
import { Browser, csrfFrom } from './helpers/browser.js';
import { createTestDb } from './helpers/db.js';

const DAY = 86_400_000;

/** Fake GitHub API: only owner/real-repo exists. */
const fakeGitHub = (async (input: string | URL | Request) => {
  const url = String(input);
  if (url.includes('/commits')) return new Response(JSON.stringify([{ sha: 'f00dbabe'.repeat(5) }]));
  const m = url.match(/\/repos\/([^/]+)\/([^/?]+)$/);
  if (m && m[2] === 'real-repo') {
    return new Response(
      JSON.stringify({ full_name: `${m[1]}/real-repo`, private: false, html_url: '', owner: { login: m[1] } }),
    );
  }
  return new Response('{}', { status: 404 });
}) as typeof fetch;

describe('goals: create, submit, vote', { skip: !process.env.TEST_DATABASE_URL && 'TEST_DATABASE_URL not set' }, () => {
  let db: Db;
  let deps: Deps;
  let server: Server;
  let base: string;
  let author: Browser;
  let reviewer: Browser;
  let goalPath = '';

  /** Creates a fully onboarded user and a signed-in browser for them. */
  async function signedIn(login: string, githubId: number, ageDays: number): Promise<{ user: User; browser: Browser }> {
    let user = await deps.users.createFromGitHub(
      { id: githubId, login, name: null, avatarUrl: 'x', createdAt: new Date('2018-01-01'), publicRepos: 4 },
      Buffer.alloc(32, githubId % 255),
    );
    await db.query(
      `UPDATE users SET email = $2, email_verified_at = now(), totp_enabled_at = now(),
              rules_accepted_at = now(), onboarding_completed_at = now(),
              created_at = now() - make_interval(days => $3)
        WHERE id = $1`,
      [user.id, `${login}@example.com`, ageDays],
    );
    user = (await deps.users.findById(user.id))!;
    const { token } = await deps.sessions.create(user.id, 'full', DAY);
    const browser = new Browser(base);
    browser.cookies.set('sid', token);
    return { user, browser };
  }

  before(async () => {
    db = (await createTestDb())!;
    const config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: process.env.TEST_DATABASE_URL,
      GITHUB_CLIENT_ID: 'x',
      GITHUB_CLIENT_SECRET: 'y',
      APP_SECRET: 'test-secret-that-is-long-enough-1234567890',
    });
    deps = createDeps(config, db, { githubRepos: new GitHubRepos({ fetch: fakeGitHub }), mailer: new OutboxMailer(null) });
    server = createApp(deps).listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    author = (await signedIn('maker', 1, 1)).browser;
  });

  after(async () => {
    server?.close();
    await db?.end();
  });

  it('validates the goal form', async () => {
    const form = await author.get('/goals/new');
    assert.equal(form.status, 200);
    const res = await author.post('/goals', {
      _csrf: csrfFrom(form.body),
      title: 'Hi',
      description: 'too short',
      repo: 'someone-else/real-repo',
      demo_url: 'javascript:alert(1)',
      deadline: '2020-01-01T10:00',
      tz_offset: '0',
    });
    assert.equal(res.status, 422);
    assert.match(res.body, /Title: at least 5 characters/);
    assert.match(res.body, /Demo link must start with http/);
  });

  it('checks that the repository exists and belongs to the author', async () => {
    const form = await author.get('/goals/new');
    const deadline = new Date(Date.now() + 2 * DAY).toISOString().slice(0, 16);
    const base_ = {
      _csrf: csrfFrom(form.body),
      title: 'Ship the real thing',
      description: 'Everything listed here must work at the deadline.',
      demo_url: '',
      deadline,
      tz_offset: '0',
    };
    const other = await author.post('/goals', { ...base_, repo: 'someone-else/real-repo' });
    assert.match(other.body, /must belong to you/);
    const missing = await author.post('/goals', { ...base_, repo: 'maker/nope' });
    assert.match(missing.body, /was not found or is private/);

    const ok = await author.post('/goals', { ...base_, repo: 'https://github.com/maker/real-repo' });
    assert.equal(ok.status, 302);
    assert.match(ok.location!, /^\/goals\/\d+\?notice=goal_created$/);
    goalPath = ok.location!.split('?')[0]!;
  });

  it('lets the author edit and submit before the deadline', async () => {
    const page = await author.get(goalPath);
    assert.match(page.body, /Ship the real thing/);
    assert.match(page.body, /Submit your result/);
    const csrf = csrfFrom(page.body);

    const tooShort = await author.post(`${goalPath}/submit`, { _csrf: csrf, note: 'meh', url: '' });
    assert.equal(tooShort.status, 422);
    assert.match(tooShort.body, /Describe what you shipped/);

    const submitted = await author.post(`${goalPath}/submit`, {
      _csrf: csrf,
      note: 'All features work, see the README for a quick start.',
      url: 'https://example.com/demo',
    });
    assert.equal(submitted.location, `${goalPath}?notice=goal_submitted`);
    const after = await author.get(goalPath);
    assert.match(after.body, /f00dbab/, 'pinned commit is shown');
  });

  it('opens voting after the deadline and freezes the goal', async () => {
    const id = goalPath.split('/').pop();
    await db.query(`UPDATE goals SET deadline_at = now() - interval '1 minute' WHERE id = $1`, [id]);
    await deps.lifecycle.advance();
    const page = await author.get(goalPath);
    assert.match(page.body, /Voting ends in/);
    assert.match(page.body, /Votes stay hidden until voting ends/);
    assert.doesNotMatch(page.body, /href="\/goals\/\d+\/edit"/);
    const edit = await author.get(`${goalPath}/edit`);
    assert.equal(edit.status, 409);
  });

  it('lets eligible reviewers vote once, with a reason for "not done"', async () => {
    const newbie = (await signedIn('newbie', 2, 1)).browser;
    const newbiePage = await newbie.get(goalPath);
    assert.match(newbiePage.body, /New accounts can vote after 7 days/);

    const r = await signedIn('reviewer', 3, 30);
    reviewer = r.browser;
    await db.query(
      `INSERT INTO goals (user_id, title, description, repo_owner, repo_name, deadline_at, submitted_at)
       VALUES ($1, 'Reviewer goal', 'A description that is long enough.', 'reviewer', 'x', now() + interval '1 day', now())`,
      [r.user.id],
    );

    const page = await reviewer.get(goalPath);
    assert.match(page.body, /Is the goal really done/);
    const csrf = csrfFrom(page.body);

    const noReason = await reviewer.post(`${goalPath}/vote`, { _csrf: csrf, verdict: 'not_done', reason: 'no' });
    assert.equal(noReason.status, 422);

    const voted = await reviewer.post(`${goalPath}/vote`, {
      _csrf: csrf,
      verdict: 'not_done',
      reason: 'The demo link shows an empty page.',
    });
    assert.equal(voted.location, `${goalPath}?notice=vote_cast#vote`);
    const after = await reviewer.get(goalPath);
    assert.match(after.body, /You voted <strong>not done<\/strong>/);
    assert.match(after.body, /<strong>1<\/strong> not done/, 'tally is visible after voting');

    const again = await reviewer.post(`${goalPath}/vote`, { _csrf: csrf, verdict: 'done' });
    assert.equal(again.status, 409);

    const own = await author.post(`${goalPath}/vote`, { _csrf: csrfFrom((await author.get(goalPath)).body), verdict: 'done' });
    assert.equal(own.status, 403);
  });

  it('shows goals in the feed', async () => {
    const home = await reviewer.get('/?tab=voting');
    assert.match(home.body, /Ship the real thing/);
    const active = await reviewer.get('/?tab=active');
    assert.match(active.body, /Reviewer goal/);
  });
});
