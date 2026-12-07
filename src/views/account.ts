import { html, raw, type SafeHtml } from '../lib/html.js';
import { alert, avatar, csrfField } from './components.js';
import type { ViewContext } from './context.js';
import { githubIcon, layout } from './layout.js';

/* ------------------------------------------------------------------ */
/* Sign in                                                             */
/* ------------------------------------------------------------------ */

export function loginPage(ctx: ViewContext, notice: SafeHtml): SafeHtml {
  return layout({
    ctx,
    title: 'Sign in',
    body: html`
      <section class="container section auth-wrap">
        <div class="card auth-card">
          <h1>Sign in</h1>
          <p class="muted">Deadliner is for developers, so your GitHub account is your identity. We only read your public profile.</p>
          ${notice}
          <a href="/auth/github" class="btn btn-primary btn-block">${githubIcon()} Continue with GitHub</a>
          <ul class="auth-facts">
            <li>New accounts confirm an email and set up two-factor authentication.</li>
            <li>We never get access to your repositories or code.</li>
          </ul>
        </div>
      </section>
    `,
  });
}

export function mfaPage(ctx: ViewContext, csrfToken: string, error?: string): SafeHtml {
  return layout({
    ctx,
    title: 'Two-factor authentication',
    body: html`
      <section class="container section auth-wrap">
        <form class="card auth-card" method="post" action="/login/2fa">
          <h1>Enter your code</h1>
          <p class="muted">Open your authenticator app and enter the 6-digit code for Deadliner, or use one of your recovery codes.</p>
          ${alert('error', error)}
          ${csrfField(csrfToken)}
          <label class="field">
            <span>Code</span>
            <input name="code" inputmode="numeric" autocomplete="one-time-code" required autofocus
                   maxlength="12" class="input input-code" placeholder="123 456">
          </label>
          <button class="btn btn-primary btn-block" type="submit">Verify</button>
        </form>
      </section>
    `,
  });
}

/* ------------------------------------------------------------------ */
/* Onboarding                                                          */
/* ------------------------------------------------------------------ */

const ONBOARDING_STEPS = ['Email', 'Two-factor', 'Rules'] as const;

function onboarding(ctx: ViewContext, step: 1 | 2 | 3, title: string, body: SafeHtml): SafeHtml {
  return layout({
    ctx,
    title,
    body: html`
      <section class="container section onboarding">
        <ol class="progress" aria-label="Account setup">
          ${ONBOARDING_STEPS.map(
            (label, i) => html`<li class="${i + 1 < step ? 'done' : i + 1 === step ? 'current' : ''}"
                                   ${i + 1 === step ? html`aria-current="step"` : ''}>
                <span class="progress-dot">${i + 1 < step ? raw('&#10003;') : i + 1}</span>${label}
              </li>`,
          )}
        </ol>
        <div class="card onboarding-card">${body}</div>
      </section>
    `,
  });
}

export function emailStepPage(
  ctx: ViewContext,
  opts: { csrfToken: string; login: string; avatarUrl: string | null; value?: string; error?: string; notice?: SafeHtml },
): SafeHtml {
  return onboarding(
    ctx,
    1,
    'Confirm your email',
    html`
      <div class="welcome-row">${avatar(opts.avatarUrl, opts.login, 44)}<div><strong>Welcome, ${opts.login}!</strong><br><span class="muted">Let's finish setting up your account.</span></div></div>
      <h1>Confirm your email</h1>
      <p class="muted">We use it for deadline reminders and account security. It is never shown publicly.</p>
      ${opts.notice ?? ''}
      ${alert('error', opts.error)}
      <form method="post" action="/onboarding/email" class="stack">
        ${csrfField(opts.csrfToken)}
        <label class="field">
          <span>Email address</span>
          <input class="input" type="email" name="email" required maxlength="254" autocomplete="email"
                 value="${opts.value ?? ''}" placeholder="you@example.com">
        </label>
        <button class="btn btn-primary" type="submit">Send confirmation link</button>
      </form>
    `,
  );
}

export function checkInboxPage(ctx: ViewContext, opts: { csrfToken: string; email: string; error?: string }): SafeHtml {
  return onboarding(
    ctx,
    1,
    'Check your inbox',
    html`
      <h1>Check your inbox</h1>
      <p>We sent a confirmation link to <strong>${opts.email}</strong>. It is valid for 24 hours.</p>
      ${alert('error', opts.error)}
      <div class="row-actions">
        <form method="post" action="/onboarding/email">
          ${csrfField(opts.csrfToken)}
          <input type="hidden" name="email" value="${opts.email}">
          <button class="btn btn-ghost" type="submit">Send again</button>
        </form>
        <a class="btn btn-ghost" href="/onboarding?change=1">Use another email</a>
      </div>
    `,
  );
}

export function confirmEmailPage(ctx: ViewContext, token: string): SafeHtml {
  return layout({
    ctx,
    title: 'Confirm email',
    body: html`
      <section class="container section auth-wrap">
        <form class="card auth-card" method="post" action="/verify-email">
          <h1>Confirm your email</h1>
          <p class="muted">Click the button to finish confirming your email address.</p>
          <input type="hidden" name="token" value="${token}">
          <button class="btn btn-primary btn-block" type="submit">Confirm email</button>
        </form>
      </section>
    `,
  });
}

function formatSecret(secret: string): string {
  return secret.match(/.{1,4}/g)?.join(' ') ?? secret;
}

export function totpSetupPage(
  ctx: ViewContext,
  opts: { csrfToken: string; qrSvg: string; secret: string; error?: string },
): SafeHtml {
  return onboarding(
    ctx,
    2,
    'Set up two-factor authentication',
    html`
      <h1>Set up two-factor authentication</h1>
      <p class="muted">Every sign-in will also ask for a code from your phone, so a stolen GitHub session alone is not enough to get into your account.</p>
      <div class="totp-grid">
        <div class="qr">${raw(opts.qrSvg)}</div>
        <ol class="totp-steps">
          <li>Install an authenticator app: Google Authenticator, Microsoft Authenticator, Authy or 1Password.</li>
          <li>Scan the QR code. Can't scan? Enter this key manually:
            <code class="secret">${formatSecret(opts.secret)}</code>
          </li>
          <li>Enter the 6-digit code the app shows.</li>
        </ol>
      </div>
      ${alert('error', opts.error)}
      <form method="post" action="/onboarding/2fa" class="inline-form">
        ${csrfField(opts.csrfToken)}
        <label class="field">
          <span>Code from the app</span>
          <input class="input input-code" name="code" inputmode="numeric" autocomplete="one-time-code"
                 pattern="[0-9 ]{6,7}" maxlength="7" required placeholder="123 456">
        </label>
        <button class="btn btn-primary" type="submit">Turn on 2FA</button>
      </form>
    `,
  );
}

export function recoveryCodesBody(codes: string[], continueHref: string, continueLabel: string): SafeHtml {
  return html`
    <h1>Save your recovery codes</h1>
    <p>If you lose your phone, each of these codes lets you sign in <strong>once</strong>. They are shown only now. Store them in a password manager or print them.</p>
    <ul class="codes">${codes.map((c) => html`<li><code>${c}</code></li>`)}</ul>
    <a class="btn btn-primary" href="${continueHref}">${continueLabel}</a>
  `;
}

export function recoveryCodesOnboardingPage(ctx: ViewContext, codes: string[]): SafeHtml {
  return onboarding(
    ctx,
    2,
    'Recovery codes',
    recoveryCodesBody(codes, '/onboarding/rules', "I've saved them, continue"),
  );
}

export interface QuizQuestion {
  id: string;
  question: string;
  options: Array<{ value: string; label: string }>;
  answer: string;
}

export const RULES_QUIZ: QuizQuestion[] = [
  {
    id: 'q1',
    question: 'What happens to a goal once its deadline passes?',
    options: [
      { value: 'edit', label: 'I can still edit it while voting runs' },
      { value: 'frozen', label: 'It is frozen: description, links and pinned commit can no longer change' },
      { value: 'deleted', label: 'It is deleted if I did not submit it' },
    ],
    answer: 'frozen',
  },
  {
    id: 'q2',
    question: 'When can you see how a goal is being rated?',
    options: [
      { value: 'always', label: 'Any time, the score is public' },
      { value: 'after', label: 'After I cast my vote, or when voting ends' },
      { value: 'never', label: 'Never, only the author sees it' },
    ],
    answer: 'after',
  },
  {
    id: 'q3',
    question: 'What does a "not done" vote require?',
    options: [
      { value: 'nothing', label: 'Nothing, one click is enough' },
      { value: 'reason', label: 'A short reason the author can read' },
      { value: 'screenshot', label: 'A screenshot of the problem' },
    ],
    answer: 'reason',
  },
];

export function rulesPage(
  ctx: ViewContext,
  opts: { csrfToken: string; answers?: Record<string, string>; error?: string },
): SafeHtml {
  return onboarding(
    ctx,
    3,
    'House rules',
    html`
      <h1>Three quick questions</h1>
      <p class="muted">Deadliner only works if everyone plays fair. Check that the rules are clear (see <a href="/how-it-works" target="_blank" rel="noopener">How it works</a>).</p>
      ${alert('error', opts.error)}
      <form method="post" action="/onboarding/rules" class="quiz">
        ${csrfField(opts.csrfToken)}
        ${RULES_QUIZ.map(
          (q, qi) => html`<fieldset class="quiz-q">
            <legend><span class="quiz-num">${qi + 1}</span>${q.question}</legend>
            ${q.options.map(
              (o) => html`<label class="choice">
                <input type="radio" name="${q.id}" value="${o.value}" required
                       ${opts.answers?.[q.id] === o.value ? html`checked` : ''}>
                <span>${o.label}</span>
              </label>`,
            )}
          </fieldset>`,
        )}
        <button class="btn btn-primary" type="submit">Finish setup</button>
      </form>
    `,
  );
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

export function settingsPage(
  ctx: ViewContext,
  opts: { csrfToken: string; sessions: number; recoveryLeft: number; notice?: SafeHtml; error?: string },
): SafeHtml {
  const user = ctx.user!;
  return layout({
    ctx,
    title: 'Settings',
    body: html`
      <section class="container section narrow">
        <h1>Settings</h1>
        ${opts.notice ?? ''}
        ${alert('error', opts.error)}

        <div class="card settings-block">
          <div class="settings-head">
            ${avatar(user.avatarUrl, user.login, 48)}
            <div>
              <strong>${user.displayName ?? user.login}</strong>
              <div class="muted">@${user.login} · GitHub account since ${user.githubCreatedAt.getFullYear()}</div>
            </div>
          </div>
          <dl class="kv">
            <dt>Email</dt><dd>${user.email} <span class="badge badge-done">Verified</span></dd>
            <dt>Two-factor</dt><dd><span class="badge badge-done">On</span> · ${opts.recoveryLeft} recovery codes left</dd>
            <dt>Signed in on</dt><dd>${opts.sessions} ${opts.sessions === 1 ? 'device' : 'devices'}</dd>
          </dl>
        </div>

        <div class="card settings-block">
          <h2>Recovery codes</h2>
          <p class="muted">Create a new set of codes. The old ones stop working.</p>
          <form method="post" action="/settings/recovery-codes" class="inline-form">
            ${csrfField(opts.csrfToken)}
            <label class="field"><span>Current 2FA code</span>
              <input class="input input-code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required></label>
            <button class="btn btn-ghost" type="submit">Generate new codes</button>
          </form>
        </div>

        <div class="card settings-block">
          <h2>Sessions</h2>
          <p class="muted">Signed in somewhere you don't recognise? Sign out everywhere except this browser.</p>
          <form method="post" action="/settings/sessions/revoke">
            ${csrfField(opts.csrfToken)}
            <button class="btn btn-ghost" type="submit">Sign out other devices</button>
          </form>
        </div>

        <div class="card settings-block danger-zone">
          <h2>Delete account</h2>
          <p class="muted">Permanently deletes your account, goals and votes. This cannot be undone.</p>
          <form method="post" action="/settings/delete" class="stack">
            ${csrfField(opts.csrfToken)}
            <label class="field"><span>Type your GitHub username <strong>${user.login}</strong> to confirm</span>
              <input class="input" name="confirm" autocomplete="off" required></label>
            <label class="field"><span>Current 2FA code</span>
              <input class="input input-code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required></label>
            <button class="btn btn-danger" type="submit">Delete my account</button>
          </form>
        </div>
      </section>
    `,
  });
}

export function settingsCodesPage(ctx: ViewContext, codes: string[]): SafeHtml {
  return layout({
    ctx,
    title: 'New recovery codes',
    body: html`<section class="container section narrow"><div class="card onboarding-card">
      ${recoveryCodesBody(codes, '/settings', 'Back to settings')}
    </div></section>`,
  });
}

export function tooManySignupsPage(ctx: ViewContext): SafeHtml {
  return layout({
    ctx,
    title: 'Try again later',
    body: html`<section class="container section narrow error-page">
      <p class="error-code">429</p>
      <h1>Too many new accounts</h1>
      <p>Several accounts were created from this network today. Please try again tomorrow.</p>
    </section>`,
  });
}
