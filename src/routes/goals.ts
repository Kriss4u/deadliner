import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { csrfProtection, currentUser, fullAuth, requireOnboarded } from '../auth/middleware.js';
import { canVote, deadlineError, parseRepo, type Eligibility } from '../domain/goals.js';
import { RULES } from '../domain/rules.js';
import type { Deps } from '../deps.js';
import { parseLocalDateTime } from '../lib/time.js';
import { HttpError } from '../middleware/errors.js';
import type { FeedTab, Goal, GoalInput } from '../repos/goals.js';
import { AlreadyVotedError } from '../repos/votes.js';
import { noticeFromQuery } from '../views/components.js';
import { feed, goalFormPage, goalPage, type GoalFormValues } from '../views/goals.js';
import { homePage } from '../views/pages.js';

/**
 * Optional link. Only http(s) is allowed: a `javascript:` URL in an href
 * would run code when someone clicks it.
 */
const OptionalHttpUrl = z
  .string()
  .trim()
  .max(300, 'must be at most 300 characters')
  .refine((v) => v === '' || /^https?:\/\/[^\s]+$/i.test(v), 'must start with http:// or https://')
  .optional()
  .default('');

const GoalForm = z.object({
  title: z.string().trim().min(5, 'Title: at least 5 characters.').max(120, 'Title: at most 120 characters.'),
  description: z
    .string()
    .trim()
    .min(20, 'Definition of done: at least 20 characters.')
    .max(5000, 'Definition of done: at most 5000 characters.'),
  repo: z.string().trim().min(1, 'Repository is required.'),
  demo_url: OptionalHttpUrl,
  deadline: z.string().trim(),
  tz_offset: z.coerce.number().int().min(-840).max(840).catch(0),
});

const Submission = z.object({
  note: z.string().trim().min(10, 'Describe what you shipped (at least 10 characters).').max(2000),
  url: OptionalHttpUrl,
});

const FEED_TABS: FeedTab[] = ['voting', 'active', 'finished'];

export function goalsRouter(deps: Deps): Router {
  const router = Router();
  const csrf = csrfProtection(deps.config.APP_URL);

  async function loadGoal(id: string): Promise<Goal> {
    const goal = await deps.goals.findById(id);
    if (!goal) throw new HttpError(404, 'This goal does not exist or was deleted.');
    return goal;
  }

  /** Validates the form. Returns either a clean input or the list of problems. */
  async function validateGoal(
    body: unknown,
    login: string,
  ): Promise<{ input: GoalInput; values: GoalFormValues } | { errors: string[]; values: GoalFormValues }> {
    const raw = (body ?? {}) as Record<string, string>;
    const values: GoalFormValues = {
      title: String(raw.title ?? ''),
      description: String(raw.description ?? ''),
      repo: String(raw.repo ?? ''),
      demoUrl: String(raw.demo_url ?? ''),
      deadline: null,
      deadlineRaw: String(raw.deadline ?? ''),
    };
    const parsed = GoalForm.safeParse(raw);
    if (!parsed.success) {
      return { errors: parsed.error.issues.map((i) => (i.path[0] === 'demo_url' ? `Demo link ${i.message}.` : i.message)), values };
    }
    const f = parsed.data;
    const errors: string[] = [];

    const deadline = parseLocalDateTime(f.deadline, f.tz_offset);
    const deadlineProblem = deadlineError(deadline);
    if (deadlineProblem) errors.push(deadlineProblem);
    else values.deadline = deadline;

    const repo = parseRepo(f.repo);
    let repoOwner = '';
    let repoName = '';
    if (!repo) {
      errors.push('Repository: use the form owner/name or paste the GitHub URL.');
    } else if (repo.owner.toLowerCase() !== login.toLowerCase()) {
      errors.push(`Repository must belong to you (${login}/...).`);
    } else {
      const check = await deps.githubRepos.checkRepo(repo.owner, repo.name);
      if (check.status === 'not_found') {
        errors.push(`Repository ${repo.owner}/${repo.name} was not found or is private.`);
      } else {
        repoOwner = check.status === 'ok' ? check.owner : repo.owner;
        repoName = check.status === 'ok' ? check.name : repo.name;
      }
    }

    if (errors.length) return { errors, values };
    return {
      values,
      input: {
        title: f.title,
        description: f.description,
        repoOwner,
        repoName,
        demoUrl: f.demo_url || null,
        deadlineAt: deadline,
      },
    };
  }

  // ---- Home / feed ---------------------------------------------------------

  router.get('/', async (req, res) => {
    await deps.lifecycle.maybeAdvance();
    const tab = FEED_TABS.includes(req.query.tab as FeedTab) ? (req.query.tab as FeedTab) : 'voting';
    const goals = await deps.goals.feed(tab);
    const auth = fullAuth(req);
    const canCreate = Boolean(auth?.user.onboardingCompletedAt);
    res.type('html').send(homePage(res.locals.view, noticeFromQuery(req.query), feed(tab, goals, new Date(), canCreate)).value);
  });

  // ---- Create --------------------------------------------------------------

  router.get('/goals/new', requireOnboarded, (req, res) => {
    const user = currentUser(req);
    res.type('html').send(
      goalFormPage(res.locals.view, {
        mode: 'new',
        csrfToken: req.auth!.session.csrfToken,
        login: user.login,
        values: { title: '', description: '', repo: '', demoUrl: '', deadline: null },
      }).value,
    );
  });

  router.post('/goals', requireOnboarded, csrf, async (req, res) => {
    const user = currentUser(req);
    const result = await validateGoal(req.body, user.login);
    if ('errors' in result) {
      return res.status(422).type('html').send(
        goalFormPage(res.locals.view, {
          mode: 'new',
          csrfToken: req.auth!.session.csrfToken,
          login: user.login,
          values: result.values,
          errors: result.errors,
        }).value,
      );
    }
    const id = await deps.goals.create(user.id, result.input);
    res.redirect(`/goals/${id}?notice=goal_created`);
  });

  // ---- View ----------------------------------------------------------------

  async function renderGoal(req: Request, res: Response, goal: Goal, error?: string, status = 200) {
    const auth = fullAuth(req);
    const viewer = auth?.user ?? null;
    const isAuthor = viewer?.id === goal.userId;
    const myVote = viewer ? await deps.votes.find(goal.id, viewer.id) : null;
    const showTally = goal.status === 'voting' && myVote !== null;

    let eligibility: Eligibility | null = null;
    if (viewer && goal.status === 'voting' && !isAuthor && !myVote) {
      eligibility = canVote(
        {
          userId: viewer.id,
          githubCreatedAt: viewer.githubCreatedAt,
          accountCreatedAt: viewer.createdAt,
          submittedGoals: await deps.goals.countSubmittedBy(viewer.id),
        },
        { authorId: goal.userId, status: goal.status, votingEndsAt: goal.votingEndsAt },
      );
    }
    const resolved = goal.resolvedAt !== null;

    res.status(status).type('html').send(
      goalPage(res.locals.view, {
        goal,
        now: new Date(),
        isAuthor,
        csrfToken: auth?.session.csrfToken ?? null,
        myVote,
        tally: showTally ? await deps.votes.tally(goal.id) : null,
        eligibility,
        reasons: resolved ? await deps.votes.notDoneReasons(goal.id) : [],
        canDelete:
          isAuthor &&
          goal.status === 'active' &&
          Date.now() - goal.createdAt.getTime() < RULES.deleteWindowMinutes * 60_000,
        notice: noticeFromQuery(req.query),
        ...(error ? { error } : {}),
      }).value,
    );
  }

  router.get('/goals/:id', async (req, res) => {
    await deps.lifecycle.maybeAdvance();
    await renderGoal(req, res, await loadGoal(req.params.id!));
  });

  // ---- Edit (author, before the deadline) ----------------------------------

  router.get('/goals/:id/edit', requireOnboarded, async (req, res) => {
    const user = currentUser(req);
    const goal = await loadGoal(req.params.id!);
    if (goal.userId !== user.id) throw new HttpError(403, 'Only the author can edit this goal.');
    if (goal.status !== 'active' || goal.deadlineAt <= new Date()) {
      throw new HttpError(409, 'The deadline has passed, this goal is frozen.');
    }
    res.type('html').send(
      goalFormPage(res.locals.view, {
        mode: 'edit',
        goalId: goal.id,
        csrfToken: req.auth!.session.csrfToken,
        login: user.login,
        values: {
          title: goal.title,
          description: goal.description,
          repo: `${goal.repoOwner}/${goal.repoName}`,
          demoUrl: goal.demoUrl ?? '',
          deadline: goal.deadlineAt,
        },
      }).value,
    );
  });

  router.post('/goals/:id/edit', requireOnboarded, csrf, async (req, res) => {
    const user = currentUser(req);
    const goal = await loadGoal(req.params.id!);
    if (goal.userId !== user.id) throw new HttpError(403, 'Only the author can edit this goal.');
    const result = await validateGoal(req.body, user.login);
    if ('errors' in result) {
      return res.status(422).type('html').send(
        goalFormPage(res.locals.view, {
          mode: 'edit',
          goalId: goal.id,
          csrfToken: req.auth!.session.csrfToken,
          login: user.login,
          values: result.values,
          errors: result.errors,
        }).value,
      );
    }
    if (!(await deps.goals.update(goal.id, user.id, result.input))) {
      throw new HttpError(409, 'The deadline has passed, this goal is frozen.');
    }
    res.redirect(`/goals/${goal.id}?notice=goal_updated`);
  });

  router.post('/goals/:id/delete', requireOnboarded, csrf, async (req, res) => {
    const user = currentUser(req);
    const ok = await deps.goals.delete(req.params.id!, user.id, RULES.deleteWindowMinutes);
    if (!ok) {
      throw new HttpError(409, `Goals can only be deleted within ${RULES.deleteWindowMinutes} minutes of creating them.`);
    }
    res.redirect('/?notice=goal_deleted');
  });

  // ---- Submit (author, before the deadline) --------------------------------

  router.post('/goals/:id/submit', requireOnboarded, csrf, async (req, res) => {
    const user = currentUser(req);
    const goal = await loadGoal(req.params.id!);
    if (goal.userId !== user.id) throw new HttpError(403, 'Only the author can submit this goal.');
    const parsed = Submission.safeParse(req.body ?? {});
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const message = issue?.path[0] === 'url' ? `Link ${issue.message}.` : (issue?.message ?? 'Invalid submission.');
      return renderGoal(req, res, goal, message, 422);
    }
    const snapshot = await deps.githubRepos.snapshot(goal.repoOwner, goal.repoName, goal.createdAt);
    const ok = await deps.goals.submit(goal.id, user.id, {
      note: parsed.data.note,
      url: parsed.data.url || null,
      sha: snapshot?.sha ?? null,
      commits: snapshot?.commitsSince ?? null,
    });
    if (!ok) throw new HttpError(409, 'The deadline has passed, this goal is frozen.');
    res.redirect(`/goals/${goal.id}?notice=goal_submitted`);
  });

  // ---- Vote ----------------------------------------------------------------

  router.post('/goals/:id/vote', requireOnboarded, csrf, async (req, res) => {
    const user = currentUser(req);
    await deps.lifecycle.maybeAdvance();
    const goal = await loadGoal(req.params.id!);

    const eligibility = canVote(
      {
        userId: user.id,
        githubCreatedAt: user.githubCreatedAt,
        accountCreatedAt: user.createdAt,
        submittedGoals: await deps.goals.countSubmittedBy(user.id),
      },
      { authorId: goal.userId, status: goal.status, votingEndsAt: goal.votingEndsAt },
    );
    if (!eligibility.ok) return renderGoal(req, res, goal, eligibility.reason, 403);

    const done = req.body?.verdict === 'done';
    const reason = String(req.body?.reason ?? '').trim();
    if (!done && (reason.length < 10 || reason.length > 500)) {
      return renderGoal(req, res, goal, 'Explain what is missing (10 to 500 characters).', 422);
    }
    try {
      await deps.votes.cast(goal.id, user.id, done, done ? null : reason);
    } catch (err) {
      if (err instanceof AlreadyVotedError) return renderGoal(req, res, goal, 'You have already voted on this goal.', 409);
      throw err;
    }
    res.redirect(`/goals/${goal.id}?notice=vote_cast#vote`);
  });

  return router;
}
