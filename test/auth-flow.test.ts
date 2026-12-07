import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Db } from '../src/db/pool.js';
import { createDeps, type Deps } from '../src/deps.js';
import { decrypt } from '../src/lib/crypto.js';
import { timeStep, totpCode } from '../src/lib/totp.js';
import { GitHubOAuth } from '../src/services/github.js';
import { OutboxMailer } from '../src/services/mailer.js';
import { createTestDb } from './helpers/db.js';

/** A tiny browser: keeps cookies between requests and never follows redirects. */
class Browser {
  cookies = new Map<string, string>();
  constructor(private readonly base: string) {}

  async request(path: string, form?: Record<string, string>) {
    const res = await fetch(this.base + path, {
      method: form ? 'POST' : 'GET',
      redirect: 'manual',
      headers: {
        cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
        ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
      },
      ...(form ? { body: new URLSearchParams(form).toString() } : {}),
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split(';');
      const [name, value = ''] = pair!.split('=');
      if (attrs.some((a) => /max-age=0\b/i.test(a.trim())) || value === '') this.cookies.delete(name!.trim());
      else this.cookies.set(name!.trim(), value);
    }
    const body = await res.text();
    return { status: res.status, location: res.headers.get('location'), body };
  }

  get = (path: string) => this.request(path);
  post = (path: string, form: Record<string, string>) => this.request(path, form);
}

function csrfFrom(body: string): string {
  const m = body.match(/name="_csrf" value="([^"]+)"/);
  assert.ok(m, 'page has a CSRF field');
  return m[1]!;
}

const PROFILE = {
  id: 9001,
  login: 'tester',
  name: 'Test User',
  avatar_url: 'https://avatars.githubusercontent.com/u/9001',
  created_at: '2019-05-01T10:00:00Z',
  public_repos: 12,
};

describe('sign-up and sign-in flow', { skip: !process.env.TEST_DATABASE_URL && 'TEST_DATABASE_URL not set' }, () => {
  let db: Db;
  let deps: Deps;
  let server: Server;
  let browser: Browser;
  const mailer = new OutboxMailer(null);

  before(async () => {
    db = (await createTestDb())!;
    const config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: process.env.TEST_DATABASE_URL,
      GITHUB_CLIENT_ID: 'test-client',
      GITHUB_CLIENT_SECRET: 'test-secret',
      APP_SECRET: 'test-secret-that-is-long-enough-1234567890',
    });
    const github = new GitHubOAuth({
      clientId: 'test-client',
      clientSecret: 'test-secret',
      redirectUri: 'http://localhost/auth/github/callback',
      fetch: (async (input: string | URL | Request) =>
        new Response(
          JSON.stringify(String(input).includes('access_token') ? { access_token: 'gho_test' } : PROFILE),
        )) as typeof fetch,
    });
    deps = createDeps(config, db, { github, mailer });
    server = createApp(deps).listen(0);
    await new Promise((r) => server.once('listening', r));
    browser = new Browser(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  });

  after(async () => {
    server?.close();
    await db?.end();
  });

  async function signInWithGitHub(b: Browser) {
    const start = await b.get('/auth/github');
    assert.equal(start.status, 302);
    const state = new URL(start.location!).searchParams.get('state')!;
    return b.get(`/auth/github/callback?code=abc&state=${state}`);
  }

  async function totpSecretOf(login: string): Promise<string> {
    const user = (await deps.users.findByLogin(login))!;
    return decrypt(deps.keys.totp, user.totpSecretEnc!);
  }

  it('rejects a callback with a wrong state', async () => {
    const b = new Browser(browser['base']);
    await b.get('/auth/github');
    const res = await b.get('/auth/github/callback?code=abc&state=forged');
    assert.equal(res.location, '/login?error=state');
  });

  it('onboards a new user: email, 2FA, rules', async () => {
    const callback = await signInWithGitHub(browser);
    assert.equal(callback.status, 302);
    assert.equal(callback.location, '/onboarding');

    // Step 1: email
    const emailPage = await browser.get('/onboarding');
    assert.match(emailPage.body, /Welcome, tester!/);
    const csrf = csrfFrom(emailPage.body);
    const sent = await browser.post('/onboarding/email', { _csrf: csrf, email: 'Tester@Example.com' });
    assert.equal(sent.status, 302);
    assert.match((await browser.get('/onboarding')).body, /Check your inbox/);

    const link = new URL(mailer.sent.at(-1)!.text.match(/https?:\/\/\S+/)![0]);
    const confirm = await browser.get(link.pathname + link.search);
    assert.match(confirm.body, /Confirm your email/);
    const verified = await browser.post('/verify-email', { token: link.searchParams.get('token')! });
    assert.equal(verified.location, '/onboarding/2fa');
    assert.equal((await browser.post('/verify-email', { token: link.searchParams.get('token')! })).status, 400, 'link works once');

    // Step 2: 2FA
    const setup = await browser.get('/onboarding/2fa');
    assert.equal(setup.status, 200);
    assert.match(setup.body, /<svg/);
    const secret = await totpSecretOf('tester');
    const bad = await browser.post('/onboarding/2fa', { _csrf: csrf, code: '000000' });
    assert.equal(bad.status, 422);
    const enabled = await browser.post('/onboarding/2fa', { _csrf: csrf, code: totpCode(secret, timeStep()) });
    assert.equal(enabled.status, 200);
    const codes = [...enabled.body.matchAll(/<code>([a-z2-7]{5}-[a-z2-7]{5})<\/code>/g)].map((m) => m[1]!);
    assert.equal(codes.length, 10);
    (browser as unknown as { codes: string[] }).codes = codes;

    // Step 3: rules quiz
    const wrong = await browser.post('/onboarding/rules', { _csrf: csrf, q1: 'edit', q2: 'after', q3: 'reason' });
    assert.equal(wrong.status, 422);
    const right = await browser.post('/onboarding/rules', { _csrf: csrf, q1: 'frozen', q2: 'after', q3: 'reason' });
    assert.equal(right.location, '/?notice=welcome');

    const home = await browser.get('/?notice=welcome');
    assert.match(home.body, /class="user-login">tester</);
    assert.match(home.body, /Welcome to Deadliner/);
    assert.equal((await browser.get('/settings')).status, 200);
  });

  it('blocks forms without a valid CSRF token', async () => {
    const res = await browser.post('/settings/sessions/revoke', { _csrf: 'nope' });
    assert.equal(res.status, 403);
  });

  it('asks for the 2FA code on the next sign-in', async () => {
    const home = await browser.get('/');
    const out = await browser.post('/logout', { _csrf: csrfFrom(home.body) });
    assert.equal(out.location, '/?notice=signed_out');
    assert.equal((await browser.get('/settings')).location, '/login');

    const callback = await signInWithGitHub(browser);
    assert.equal(callback.location, '/login/2fa');
    assert.equal((await browser.get('/settings')).location, '/login', 'half signed-in is not signed in');

    const mfa = await browser.get('/login/2fa');
    const csrf = csrfFrom(mfa.body);
    const wrong = await browser.post('/login/2fa', { _csrf: csrf, code: '123456' });
    assert.equal(wrong.status, 422);
    assert.match(wrong.body, /4 attempts left/);

    const recovery = (browser as unknown as { codes: string[] }).codes[0]!;
    const ok = await browser.post('/login/2fa', { _csrf: csrf, code: recovery });
    assert.equal(ok.location, '/');
    assert.equal((await browser.get('/settings')).status, 200);
  });

  it('locks the 2FA step after too many wrong codes', async () => {
    const b = new Browser(browser['base']);
    await signInWithGitHub(b);
    const csrf = csrfFrom((await b.get('/login/2fa')).body);
    let last;
    for (let i = 0; i < 5; i++) last = await b.post('/login/2fa', { _csrf: csrf, code: '000000' });
    assert.equal(last!.location, '/login?error=too_many_attempts');
    assert.equal((await b.get('/login/2fa')).location, '/login');
  });

  it('deletes the account with username and a fresh 2FA code', async () => {
    const settings = await browser.get('/settings');
    const csrf = csrfFrom(settings.body);
    const secret = await totpSecretOf('tester');
    const wrongName = await browser.post('/settings/delete', { _csrf: csrf, confirm: 'someone', code: '000000' });
    assert.equal(wrongName.status, 422);
    const res = await browser.post('/settings/delete', {
      _csrf: csrf,
      confirm: 'Tester',
      code: totpCode(secret, timeStep() + 1),
    });
    assert.equal(res.location, '/?notice=account_deleted');
    assert.equal(await deps.users.findByLogin('tester'), null);
  });
});
