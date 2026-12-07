import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { Db } from '../src/db/pool.js';
import { GoalsRepo } from '../src/repos/goals.js';
import { UsersRepo, type User } from '../src/repos/users.js';
import { AlreadyVotedError, VotesRepo } from '../src/repos/votes.js';
import { GoalLifecycle } from '../src/services/lifecycle.js';
import { createTestDb } from './helpers/db.js';

const DAY = 86_400_000;

describe('goal lifecycle', { skip: !process.env.TEST_DATABASE_URL && 'TEST_DATABASE_URL not set' }, () => {
  let db: Db;
  let users: UsersRepo;
  let goals: GoalsRepo;
  let votes: VotesRepo;
  let lifecycle: GoalLifecycle;
  let author: User;
  const voters: User[] = [];

  async function makeUser(n: number): Promise<User> {
    return users.createFromGitHub(
      { id: 5000 + n, login: `user${n}`, name: null, avatarUrl: 'x', createdAt: new Date('2018-01-01'), publicRepos: 3 },
      Buffer.alloc(32, n),
    );
  }

  async function makeGoal(deadlineInDays: number, submitted: boolean): Promise<string> {
    const id = await goals.create(author.id, {
      title: 'Ship the thing',
      description: 'A description that is long enough to pass the check.',
      repoOwner: 'user0',
      repoName: 'thing',
      demoUrl: null,
      deadlineAt: new Date(Date.now() + 2 * DAY),
    });
    if (submitted) await goals.submit(id, author.id, { note: 'Done!', url: null, sha: 'abc123', commits: 7 });
    // Move the deadline into the past directly, as time passing would.
    await db.query('UPDATE goals SET deadline_at = $2 WHERE id = $1', [id, new Date(Date.now() + deadlineInDays * DAY)]);
    return id;
  }

  async function reputation(user: User) {
    return (await users.findById(user.id))!;
  }

  before(async () => {
    db = (await createTestDb())!;
    users = new UsersRepo(db);
    goals = new GoalsRepo(db);
    votes = new VotesRepo(db);
    lifecycle = new GoalLifecycle(db);
    author = await makeUser(0);
    for (let i = 1; i <= 4; i++) voters.push(await makeUser(i));
  });
  after(async () => {
    await db?.end();
  });

  it('fails a goal that was not submitted by the deadline', async () => {
    const id = await makeGoal(-1, false);
    await lifecycle.advance();
    const goal = (await goals.findById(id))!;
    assert.equal(goal.status, 'failed');
    assert.equal((await reputation(author)).reputation, 0, 'reputation never goes below zero');
  });

  it('opens voting after the deadline and resolves it by majority', async () => {
    const id = await makeGoal(-1, true);
    await lifecycle.advance();
    let goal = (await goals.findById(id))!;
    assert.equal(goal.status, 'voting');
    assert.ok(goal.votingEndsAt);

    await votes.cast(id, voters[0]!.id, true, null);
    await votes.cast(id, voters[1]!.id, true, null);
    await votes.cast(id, voters[2]!.id, true, null);
    await votes.cast(id, voters[3]!.id, false, 'The demo link returns a 404 page.');
    await assert.rejects(votes.cast(id, voters[0]!.id, false, 'changed my mind!!'), AlreadyVotedError);

    await lifecycle.advance(new Date(Date.now() + 8 * DAY));
    goal = (await goals.findById(id))!;
    assert.equal(goal.status, 'done');
    assert.equal(goal.votesDone, 3);
    assert.equal(goal.votesNotDone, 1);

    const a = await reputation(author);
    assert.equal(a.reputation, 100);
    assert.equal(a.currentStreak, 1);
    assert.equal(a.bestStreak, 1);
    assert.equal((await reputation(voters[0]!)).reputation, 5, 'agreeing reviewer earns reputation');
    assert.equal((await reputation(voters[3]!)).reputation, 0, 'disagreeing reviewer does not');
    assert.deepEqual(await votes.notDoneReasons(id), ['The demo link returns a 404 page.']);
  });

  it('extends voting once when there are too few votes, then marks it unverified', async () => {
    const id = await makeGoal(-1, true);
    await lifecycle.advance();
    await votes.cast(id, voters[0]!.id, true, null);

    await lifecycle.advance(new Date(Date.now() + 8 * DAY));
    let goal = (await goals.findById(id))!;
    assert.equal(goal.status, 'voting');
    assert.equal(goal.votingExtended, true);

    await lifecycle.advance(new Date(Date.now() + 11 * DAY));
    goal = (await goals.findById(id))!;
    assert.equal(goal.status, 'unverified');
    assert.equal((await reputation(author)).reputation, 150);
    assert.equal((await reputation(author)).currentStreak, 1, 'unverified does not break the streak');
  });

  it('is safe to run twice', async () => {
    const result = await lifecycle.advance(new Date(Date.now() + 30 * DAY));
    assert.equal(result.resolved, 0);
  });

  it('only lets the author edit or delete before the deadline', async () => {
    const id = await goals.create(author.id, {
      title: 'Another goal',
      description: 'A description that is long enough to pass the check.',
      repoOwner: 'user0',
      repoName: 'x',
      demoUrl: null,
      deadlineAt: new Date(Date.now() + DAY),
    });
    assert.equal(await goals.delete(id, voters[0]!.id, 60), false);
    assert.equal(await goals.delete(id, author.id, 60), true);
  });
});
