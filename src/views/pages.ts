import { html, type SafeHtml } from '../lib/html.js';
import type { ViewContext } from './context.js';
import { layout } from './layout.js';

const STEPS = [
  {
    title: 'Commit to a goal',
    text: 'Describe what you will ship, link the repository and pick a deadline. Once it passes, the goal is frozen.',
  },
  {
    title: 'Ship before the deadline',
    text: 'Submit the result: a live demo, the repo and a short write-up. The latest commit is pinned when you submit.',
  },
  {
    title: 'Let developers vote',
    text: 'For seven days other developers review it and vote done or not done. Majority decides your reputation.',
  },
] as const;

function steps(): SafeHtml {
  return html`<ol class="steps">
    ${STEPS.map(
      (step, i) => html`<li class="step">
        <span class="step-num" aria-hidden="true">${i + 1}</span>
        <h3>${step.title}</h3>
        <p>${step.text}</p>
      </li>`,
    )}
  </ol>`;
}

/** Illustrative goal card in the hero, so visitors see what a goal looks like. */
function heroPreview(): SafeHtml {
  return html`<figure class="hero-preview" aria-label="Example of a goal">
    <div class="preview-card">
      <div class="preview-top">
        <span class="badge badge-voting">Voting</span>
        <span class="preview-example">Example</span>
      </div>
      <h3>Ship a CLI weather app with offline cache</h3>
      <p class="preview-repo"><code>octo-dev/skycli</code> · pinned at <code>a41f9c2</code></p>
      <div class="preview-meter" role="img" aria-label="Voting closes in 4 days">
        <span></span>
      </div>
      <div class="preview-meta">
        <span>4 of 7 voting days left</span>
        <span>12 reviewers</span>
      </div>
    </div>
  </figure>`;
}

export function homePage(ctx: ViewContext, notice: SafeHtml, feedHtml: SafeHtml): SafeHtml {
  const noticeBar = notice.value ? html`<div class="container notice-bar">${notice}</div>` : '';
  if (ctx.user) {
    return layout({
      ctx,
      title: 'Deadliner',
      nav: 'feed',
      body: html`${noticeBar}
        <section class="container welcome-strip">
          <h1>Hi, ${ctx.user.displayName ?? ctx.user.login}</h1>
          <p class="muted">${ctx.user.reputation} reputation · ${ctx.user.currentStreak} goals in a row</p>
        </section>
        ${feedHtml}`,
    });
  }
  return layout({
    ctx,
    title: 'Deadliner',
    nav: 'feed',
    body: html`
      ${noticeBar}
      <section class="hero">
        <div class="container hero-inner">
          <div class="hero-copy">
            <h1>Finish what you start.</h1>
            <p class="lead">Set a deadline for your side project, ship it, and let other developers decide whether it is really done.</p>
            <div class="hero-actions">
              <a href="/login" class="btn btn-primary">Start a goal</a>
              <a href="/how-it-works" class="btn btn-ghost">How it works</a>
            </div>
          </div>
          ${heroPreview()}
        </div>
      </section>
      <section class="container section">
        ${steps()}
      </section>
      ${feedHtml}
    `,
  });
}

export function howItWorksPage(ctx: ViewContext): SafeHtml {
  return layout({
    ctx,
    title: 'How it works',
    nav: 'how',
    body: html`
      <section class="container section narrow prose">
        <h1>How it works</h1>
        <p class="lead">Deadliner turns "I'll finish it someday" into a public commitment with a date.</p>
        ${steps()}
        <h2>Voting rules</h2>
        <ul>
          <li>Voting lasts seven days after the deadline.</li>
          <li>The current score is hidden until you vote, so nobody just follows the crowd.</li>
          <li>A "not done" vote needs a short reason the author can read.</li>
          <li>Only accounts with an established GitHub history can vote.</li>
          <li>Reviewers who agree with the final verdict earn a little reputation.</li>
        </ul>
        <h2>After the deadline</h2>
        <p>The goal, its description and the pinned commit can no longer be changed. A goal without a submission by the deadline counts as failed.</p>
      </section>
    `,
  });
}

export function errorPage(ctx: ViewContext, status: number, message: string): SafeHtml {
  const title =
    status === 404 ? 'Page not found' : status < 500 ? 'That did not work' : 'Something went wrong';
  return layout({
    ctx,
    title,
    body: html`
      <section class="container section narrow error-page">
        <p class="error-code">${status}</p>
        <h1>${title}</h1>
        <p>${message}</p>
        <a href="/" class="btn btn-ghost">Back to the feed</a>
      </section>
    `,
  });
}
