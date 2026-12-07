import type { Eligibility, GoalStatus } from '../domain/goals.js';
import { RULES } from '../domain/rules.js';
import { html, type SafeHtml } from '../lib/html.js';
import { formatDuration, formatUtc, toDatetimeLocalUtc } from '../lib/time.js';
import type { FeedTab, Goal } from '../repos/goals.js';
import type { Vote } from '../repos/votes.js';
import { alert, avatar, csrfField } from './components.js';
import type { ViewContext } from './context.js';
import { layout } from './layout.js';

/* ------------------------------------------------------------------ */
/* Small pieces                                                        */
/* ------------------------------------------------------------------ */

const STATUS_LABEL: Record<GoalStatus, string> = {
  active: 'In progress',
  voting: 'Voting',
  done: 'Done',
  failed: 'Failed',
  unverified: 'Unverified',
};

const STATUS_CLASS: Record<GoalStatus, string> = {
  active: 'badge-active',
  voting: 'badge-voting',
  done: 'badge-done',
  failed: 'badge-failed',
  unverified: 'badge-active',
};

export function statusBadge(status: GoalStatus): SafeHtml {
  return html`<span class="badge ${STATUS_CLASS[status]}">${STATUS_LABEL[status]}</span>`;
}

function localTime(date: Date): SafeHtml {
  return html`<time datetime="${date.toISOString()}" data-local>${formatUtc(date)}</time>`;
}

function countdown(target: Date, now: Date): SafeHtml {
  return html`<span data-countdown="${target.toISOString()}">${formatDuration(target.getTime() - now.getTime())}</span>`;
}

function repoUrl(goal: Goal): string {
  return `https://github.com/${goal.repoOwner}/${goal.repoName}`;
}

/** One-line summary of where the goal stands, used on cards. */
function timeline(goal: Goal, now: Date): SafeHtml {
  switch (goal.status) {
    case 'active':
      return html`Deadline in ${countdown(goal.deadlineAt, now)}`;
    case 'voting':
      return html`Voting ends in ${countdown(goal.votingEndsAt!, now)}`;
    default:
      return html`Resolved ${goal.resolvedAt ? localTime(goal.resolvedAt) : ''}`;
  }
}

/** Progress bar: share of the goal period (or voting period) already used. */
function progressPct(goal: Goal, now: Date): number {
  const [start, end] =
    goal.status === 'voting'
      ? [goal.deadlineAt.getTime(), goal.votingEndsAt!.getTime()]
      : [goal.createdAt.getTime(), goal.deadlineAt.getTime()];
  if (goal.status !== 'active' && goal.status !== 'voting') return 100;
  return Math.round(Math.min(1, Math.max(0, (now.getTime() - start) / (end - start || 1))) * 100);
}

/** Progress bars use classes in 5% steps, because the CSP blocks inline styles. */
function meter(goal: Goal, now: Date): SafeHtml {
  const step = Math.round(progressPct(goal, now) / 5) * 5;
  return html`<div class="meter meter-${goal.status}" aria-hidden="true"><span class="w-${step}"></span></div>`;
}

export function goalCard(goal: Goal, now: Date): SafeHtml {
  return html`<article class="goal-card">
    <div class="goal-card-top">
      <span class="author">${avatar(goal.author.avatarUrl, goal.author.login, 22)}${goal.author.login}</span>
      ${statusBadge(goal.status)}
    </div>
    <h3><a href="/goals/${goal.id}" class="stretched">${goal.title}</a></h3>
    <p class="repo"><code>${goal.repoOwner}/${goal.repoName}</code></p>
    ${meter(goal, now)}
    <p class="goal-card-meta">${timeline(goal, now)}</p>
  </article>`;
}

/* ------------------------------------------------------------------ */
/* Feed                                                                */
/* ------------------------------------------------------------------ */

const TABS: Array<{ id: FeedTab; label: string; empty: string }> = [
  { id: 'voting', label: 'Waiting for votes', empty: 'No goals are being voted on right now.' },
  { id: 'active', label: 'In progress', empty: 'Nobody is racing a deadline at the moment.' },
  { id: 'finished', label: 'Finished', empty: 'No goals have been resolved yet.' },
];

export function feed(tab: FeedTab, goals: Goal[], now: Date, canCreate: boolean): SafeHtml {
  const current = TABS.find((t) => t.id === tab)!;
  return html`<section class="container section" id="feed">
    <div class="section-head">
      <nav class="tabs" aria-label="Feed">
        ${TABS.map(
          (t) => html`<a href="/?tab=${t.id}#feed" class="tab" ${t.id === tab ? html`aria-current="page"` : ''}>${t.label}</a>`,
        )}
      </nav>
      ${canCreate ? html`<a href="/goals/new" class="btn btn-accent btn-sm">New goal</a>` : ''}
    </div>
    ${goals.length
      ? html`<div class="goal-grid">${goals.map((g) => goalCard(g, now))}</div>`
      : html`<div class="empty-state"><p class="empty-title">${current.empty}</p>
          <p>${canCreate ? html`<a href="/goals/new">Set a goal</a> and be the first.` : 'Check back soon.'}</p></div>`}
  </section>`;
}

/* ------------------------------------------------------------------ */
/* Create / edit form                                                  */
/* ------------------------------------------------------------------ */

export interface GoalFormValues {
  title: string;
  description: string;
  repo: string;
  demoUrl: string;
  deadline: Date | null;
  deadlineRaw?: string;
}

export function goalFormPage(
  ctx: ViewContext,
  opts: {
    mode: 'new' | 'edit';
    goalId?: string;
    csrfToken: string;
    values: GoalFormValues;
    errors?: string[];
    login: string;
  },
): SafeHtml {
  const v = opts.values;
  const action = opts.mode === 'new' ? '/goals' : `/goals/${opts.goalId}/edit`;
  return layout({
    ctx,
    title: opts.mode === 'new' ? 'New goal' : 'Edit goal',
    body: html`
      <section class="container section narrow">
        <a href="${opts.mode === 'new' ? '/' : `/goals/${opts.goalId}`}" class="back">← Back</a>
        <h1>${opts.mode === 'new' ? 'Set a new goal' : 'Edit goal'}</h1>
        <p class="lead">Be specific: reviewers will compare your result with this description.</p>
        ${opts.errors?.length
          ? html`<div class="alert alert-error" role="alert"><ul class="error-list">${opts.errors.map((e) => html`<li>${e}</li>`)}</ul></div>`
          : ''}
        <form method="post" action="${action}" class="card stack goal-form">
          ${csrfField(opts.csrfToken)}
          <label class="field">
            <span>What will you ship?</span>
            <input class="input" name="title" required minlength="5" maxlength="120" value="${v.title}"
                   placeholder="Ship a CLI weather app with offline cache">
          </label>
          <label class="field">
            <span>Definition of done</span>
            <textarea class="input" name="description" required minlength="20" maxlength="5000" rows="7"
                      placeholder="What exactly must work at the deadline? List the features reviewers should check.">${v.description}</textarea>
          </label>
          <div class="grid-2">
            <label class="field">
              <span>Your GitHub repository</span>
              <input class="input" name="repo" required value="${v.repo}" placeholder="${opts.login}/my-project">
              <small class="hint">Must be a public repository owned by you.</small>
            </label>
            <label class="field">
              <span>Live demo <span class="muted">(optional)</span></span>
              <input class="input" name="demo_url" type="url" maxlength="300" value="${v.demoUrl}" placeholder="https://...">
            </label>
          </div>
          <label class="field field-deadline">
            <span>Deadline</span>
            <input class="input" type="datetime-local" name="deadline" required data-min-now
                   ${v.deadline ? html`value="${toDatetimeLocalUtc(v.deadline)}" data-utc="${v.deadline.toISOString()}"` : html`value="${v.deadlineRaw ?? ''}"`}>
            <input type="hidden" name="tz_offset" value="0">
            <small class="hint">Your local time. Between 1 hour and ${RULES.maxDeadlineDays} days from now. After it passes, the goal can no longer be changed.</small>
          </label>
          <div class="row-actions">
            <button class="btn btn-primary" type="submit">${opts.mode === 'new' ? 'Commit to this goal' : 'Save changes'}</button>
          </div>
        </form>
      </section>
    `,
  });
}

/* ------------------------------------------------------------------ */
/* Goal page                                                           */
/* ------------------------------------------------------------------ */

export interface GoalPageData {
  goal: Goal;
  now: Date;
  isAuthor: boolean;
  csrfToken: string | null;
  myVote: Vote | null;
  /** Shown only when the viewer may see it (voted, or voting is over). */
  tally: { done: number; notDone: number } | null;
  eligibility: Eligibility | null;
  reasons: string[];
  canDelete: boolean;
  notice?: SafeHtml;
  error?: string;
}

function resultBar(done: number, notDone: number): SafeHtml {
  const total = done + notDone;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const step = Math.round(pct / 5) * 5;
  return html`<div class="result">
    <div class="result-bar" role="img" aria-label="${pct}% voted done"><span class="w-${step}"></span></div>
    <div class="result-legend"><span><strong>${done}</strong> done</span><span><strong>${notDone}</strong> not done</span></div>
  </div>`;
}

function submissionBlock(d: GoalPageData): SafeHtml {
  const g = d.goal;
  if (g.submittedAt) {
    return html`<div class="card block">
      <h2>Submission</h2>
      <p class="muted">Submitted ${localTime(g.submittedAt)}</p>
      <p class="prewrap">${g.submissionNote}</p>
      <dl class="kv">
        ${g.submissionUrl ? html`<dt>Result</dt><dd><a href="${g.submissionUrl}" rel="nofollow noopener" target="_blank">${g.submissionUrl}</a></dd>` : ''}
        ${g.pinnedCommitSha
          ? html`<dt>Pinned commit</dt><dd><a href="${repoUrl(g)}/commit/${g.pinnedCommitSha}" rel="noopener" target="_blank"><code>${g.pinnedCommitSha.slice(0, 7)}</code></a>
              ${g.commitsDuringGoal != null ? html`<span class="muted">· ${g.commitsDuringGoal}${g.commitsDuringGoal === 100 ? '+' : ''} commits since the goal was set</span>` : ''}</dd>`
          : ''}
      </dl>
      ${d.isAuthor && g.status === 'active' ? html`<p class="hint">You can update your submission until the deadline.</p>${submitForm(d)}` : ''}
    </div>`;
  }
  if (d.isAuthor && g.status === 'active') {
    return html`<div class="card block">
      <h2>Submit your result</h2>
      <p class="muted">Submit before the deadline, otherwise the goal fails automatically. The latest commit of the repository is pinned when you submit.</p>
      ${submitForm(d)}
    </div>`;
  }
  return html``;
}

function submitForm(d: GoalPageData): SafeHtml {
  const g = d.goal;
  return html`<form method="post" action="/goals/${g.id}/submit" class="stack">
    ${csrfField(d.csrfToken)}
    <label class="field"><span>What did you ship?</span>
      <textarea class="input" name="note" required minlength="10" maxlength="2000" rows="4"
                placeholder="Short summary for reviewers: what works, how to try it.">${g.submissionNote ?? ''}</textarea></label>
    <label class="field"><span>Link to the result <span class="muted">(demo, release, video)</span></span>
      <input class="input" name="url" type="url" maxlength="300" value="${g.submissionUrl ?? g.demoUrl ?? ''}" placeholder="https://..."></label>
    <button class="btn btn-accent" type="submit">${g.submittedAt ? 'Update submission' : 'Submit result'}</button>
  </form>`;
}

function votingBlock(d: GoalPageData): SafeHtml {
  const g = d.goal;
  if (g.status === 'active') return html``;

  if (g.status !== 'voting') {
    return html`<div class="card block" id="vote">
      <h2>Result</h2>
      ${g.votesDone != null && g.votesNotDone != null
        ? resultBar(g.votesDone, g.votesNotDone)
        : html`<p class="muted">${g.submittedAt ? 'Not enough reviewers voted.' : 'Nothing was submitted before the deadline.'}</p>`}
      ${d.reasons.length ? reasonsList(d.reasons) : ''}
    </div>`;
  }

  let body: SafeHtml;
  if (d.myVote) {
    body = html`<p>You voted <strong>${d.myVote.done ? 'done' : 'not done'}</strong>. Thanks for reviewing!</p>
      ${d.tally ? resultBar(d.tally.done, d.tally.notDone) : ''}`;
  } else if (d.isAuthor) {
    body = html`<p class="muted">Votes stay hidden until voting ends, so nobody just follows the crowd.</p>`;
  } else if (!d.eligibility || !d.eligibility.ok) {
    body = html`<p class="muted">${d.eligibility && !d.eligibility.ok ? d.eligibility.reason : html`<a href="/login">Sign in</a> to review this goal.`}</p>`;
  } else {
    body = html`
      <p class="muted">Check the definition of done, the repository and the result. Is the goal really done?</p>
      <div class="vote-grid">
        <form method="post" action="/goals/${g.id}/vote" class="vote-option">
          ${csrfField(d.csrfToken)}
          <input type="hidden" name="verdict" value="done">
          <button class="btn btn-vote-done" type="submit">✓ Done</button>
          <p class="hint">Everything in the definition of done works.</p>
        </form>
        <form method="post" action="/goals/${g.id}/vote" class="vote-option">
          ${csrfField(d.csrfToken)}
          <input type="hidden" name="verdict" value="not_done">
          <label class="field"><span>What is missing?</span>
            <textarea class="input" name="reason" required minlength="10" maxlength="500" rows="3"
                      placeholder="The author will read this."></textarea></label>
          <button class="btn btn-vote-not" type="submit">✗ Not done</button>
        </form>
      </div>`;
  }

  return html`<div class="card block" id="vote">
    <h2>Review</h2>
    ${alert('error', d.error)}
    ${body}
  </div>`;
}

function reasonsList(reasons: string[]): SafeHtml {
  return html`<h3 class="reasons-title">Why reviewers said "not done"</h3>
    <ul class="reasons">${reasons.map((r) => html`<li>${r}</li>`)}</ul>`;
}

export function goalPage(ctx: ViewContext, d: GoalPageData): SafeHtml {
  const g = d.goal;
  const frozen = g.status !== 'active';
  return layout({
    ctx,
    title: g.title,
    description: g.description.slice(0, 160),
    body: html`
      <section class="container section goal-page">
        ${d.notice ?? ''}
        <a href="/" class="back">← Feed</a>
        <div class="goal-head">
          <div>
            <div class="goal-meta-top">${statusBadge(g.status)}
              <span class="author">${avatar(g.author.avatarUrl, g.author.login, 22)}${g.author.login}</span></div>
            <h1>${g.title}</h1>
          </div>
          ${d.isAuthor && !frozen
            ? html`<div class="row-actions">
                <a class="btn btn-ghost btn-sm" href="/goals/${g.id}/edit">Edit</a>
                ${d.canDelete
                  ? html`<form method="post" action="/goals/${g.id}/delete" data-confirm="Delete this goal?">
                      ${csrfField(d.csrfToken)}<button class="btn btn-ghost btn-sm" type="submit">Delete</button></form>`
                  : ''}
              </div>`
            : ''}
        </div>

        <div class="goal-layout">
          <div class="goal-main">
            ${g.status === 'active' ? alert('error', d.error) : ''}
            <div class="card block">
              <h2>Definition of done</h2>
              <p class="prewrap">${g.description}</p>
            </div>
            ${submissionBlock(d)}
            ${votingBlock(d)}
          </div>

          <aside class="goal-side">
            <div class="card block">
              <div class="big-countdown">
                ${g.status === 'active'
                  ? html`<span class="label">Deadline in</span><strong>${countdown(g.deadlineAt, d.now)}</strong>`
                  : g.status === 'voting'
                    ? html`<span class="label">Voting ends in</span><strong>${countdown(g.votingEndsAt!, d.now)}</strong>`
                    : html`<span class="label">Final status</span><strong>${STATUS_LABEL[g.status]}</strong>`}
              </div>
              ${meter(g, d.now)}
              <dl class="kv kv-stacked">
                <dt>Deadline</dt><dd>${localTime(g.deadlineAt)}</dd>
                ${g.votingEndsAt ? html`<dt>Voting ends</dt><dd>${localTime(g.votingEndsAt)}${g.votingExtended ? html` <span class="muted">(extended)</span>` : ''}</dd>` : ''}
                <dt>Repository</dt><dd><a href="${repoUrl(g)}" rel="noopener" target="_blank"><code>${g.repoOwner}/${g.repoName}</code></a></dd>
                ${g.demoUrl ? html`<dt>Demo</dt><dd><a href="${g.demoUrl}" rel="nofollow noopener" target="_blank">${g.demoUrl.replace(/^https?:\/\//, '')}</a></dd>` : ''}
                <dt>Created</dt><dd>${localTime(g.createdAt)}</dd>
              </dl>
              ${frozen ? html`<p class="hint frozen">Frozen: this goal can no longer be changed.</p>` : ''}
            </div>
          </aside>
        </div>
      </section>
    `,
  });
}
