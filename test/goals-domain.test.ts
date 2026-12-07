import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { authorReputationDelta, canVote, deadlineError, parseRepo, voteOutcome } from '../src/domain/goals.js';

const DAY = 86_400_000;
const now = new Date('2026-12-07T12:00:00Z');

describe('voteOutcome', () => {
  it('needs the minimum number of votes', () => {
    assert.equal(voteOutcome(2, 0, false), 'extend');
    assert.equal(voteOutcome(2, 0, true), 'unverified');
  });
  it('uses the 60% threshold', () => {
    assert.equal(voteOutcome(3, 2, false), 'done'); // 60%
    assert.equal(voteOutcome(1, 2, false), 'failed');
    assert.equal(voteOutcome(5, 4, true), 'failed'); // 55%
  });
});

describe('authorReputationDelta', () => {
  it('adds a weekly bonus up to the cap', () => {
    const start = new Date(now.getTime() - 30 * DAY);
    assert.equal(authorReputationDelta('done', now, new Date(now.getTime() + 2 * DAY)), 100);
    assert.equal(authorReputationDelta('done', start, now), 140); // 4 weeks
    assert.equal(authorReputationDelta('done', new Date(0), now), 150); // capped
    assert.equal(authorReputationDelta('failed', start, now), -50);
    assert.equal(authorReputationDelta('unverified', start, now), 50);
  });
});

describe('canVote', () => {
  const goal = { authorId: '1', status: 'voting' as const, votingEndsAt: new Date(now.getTime() + DAY) };
  const voter = {
    userId: '2',
    githubCreatedAt: new Date('2020-01-01'),
    accountCreatedAt: new Date(now.getTime() - 30 * DAY),
    submittedGoals: 1,
  };

  it('allows an established reviewer', () => {
    assert.deepEqual(canVote(voter, goal, now), { ok: true });
  });
  it('rejects the author, new accounts and closed voting', () => {
    assert.equal(canVote({ ...voter, userId: '1' }, goal, now).ok, false);
    assert.equal(canVote({ ...voter, githubCreatedAt: new Date(now.getTime() - 10 * DAY) }, goal, now).ok, false);
    assert.equal(canVote({ ...voter, accountCreatedAt: new Date(now.getTime() - DAY) }, goal, now).ok, false);
    assert.equal(canVote({ ...voter, submittedGoals: 0 }, goal, now).ok, false);
    assert.equal(canVote(voter, { ...goal, votingEndsAt: new Date(now.getTime() - 1) }, now).ok, false);
    assert.equal(canVote(voter, { ...goal, status: 'active' }, now).ok, false);
  });
});

describe('deadlineError', () => {
  it('accepts a deadline between 1 hour and 365 days away', () => {
    assert.equal(deadlineError(new Date(now.getTime() + 2 * DAY), now), null);
    assert.ok(deadlineError(new Date(now.getTime() + 10 * 60_000), now));
    assert.ok(deadlineError(new Date(now.getTime() + 400 * DAY), now));
    assert.ok(deadlineError(new Date('nope'), now));
  });
});

describe('parseRepo', () => {
  it('parses owner/name and GitHub URLs', () => {
    assert.deepEqual(parseRepo('Kriss4u/deadliner'), { owner: 'Kriss4u', name: 'deadliner' });
    assert.deepEqual(parseRepo('https://github.com/Kriss4u/todo-app.git/'), { owner: 'Kriss4u', name: 'todo-app' });
    assert.equal(parseRepo('https://gitlab.com/a/b'), null);
    assert.equal(parseRepo('just-a-name'), null);
  });
});
