import type { Db } from '../db/pool.js';
import type { GoalStatus } from '../domain/goals.js';

export interface Goal {
  id: string;
  userId: string;
  title: string;
  description: string;
  repoOwner: string;
  repoName: string;
  demoUrl: string | null;
  deadlineAt: Date;
  status: GoalStatus;
  submittedAt: Date | null;
  submissionNote: string | null;
  submissionUrl: string | null;
  pinnedCommitSha: string | null;
  commitsDuringGoal: number | null;
  votingEndsAt: Date | null;
  votingExtended: boolean;
  votesDone: number | null;
  votesNotDone: number | null;
  resolvedAt: Date | null;
  createdAt: Date;
  author: { login: string; avatarUrl: string | null };
}

export interface GoalInput {
  title: string;
  description: string;
  repoOwner: string;
  repoName: string;
  demoUrl: string | null;
  deadlineAt: Date;
}

export type FeedTab = 'voting' | 'active' | 'finished';

const SELECT = `
  SELECT g.*, u.github_login AS author_login, u.avatar_url AS author_avatar
    FROM goals g JOIN users u ON u.id = g.user_id`;

function toGoal(row: Record<string, any>): Goal {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    title: row.title,
    description: row.description,
    repoOwner: row.repo_owner,
    repoName: row.repo_name,
    demoUrl: row.demo_url,
    deadlineAt: row.deadline_at,
    status: row.status,
    submittedAt: row.submitted_at,
    submissionNote: row.submission_note,
    submissionUrl: row.submission_url,
    pinnedCommitSha: row.pinned_commit_sha,
    commitsDuringGoal: row.commits_during_goal,
    votingEndsAt: row.voting_ends_at,
    votingExtended: row.voting_extended,
    votesDone: row.votes_done,
    votesNotDone: row.votes_not_done,
    resolvedAt: row.resolved_at,
    createdAt: row.created_at,
    author: { login: row.author_login, avatarUrl: row.author_avatar },
  };
}

export class GoalsRepo {
  constructor(private readonly db: Db) {}

  async create(userId: string, input: GoalInput): Promise<string> {
    const { rows } = await this.db.query<{ id: string }>(
      `INSERT INTO goals (user_id, title, description, repo_owner, repo_name, demo_url, deadline_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [userId, input.title, input.description, input.repoOwner, input.repoName, input.demoUrl, input.deadlineAt],
    );
    return String(rows[0]!.id);
  }

  async findById(id: string): Promise<Goal | null> {
    if (!/^\d{1,18}$/.test(id)) return null;
    const { rows } = await this.db.query(`${SELECT} WHERE g.id = $1`, [id]);
    return rows[0] ? toGoal(rows[0]) : null;
  }

  /** Only the author, only before the deadline. Returns false if nothing was updated. */
  async update(id: string, userId: string, input: GoalInput): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `UPDATE goals
          SET title = $3, description = $4, repo_owner = $5, repo_name = $6,
              demo_url = $7, deadline_at = $8, updated_at = now()
        WHERE id = $1 AND user_id = $2 AND status = 'active' AND deadline_at > now()`,
      [id, userId, input.title, input.description, input.repoOwner, input.repoName, input.demoUrl, input.deadlineAt],
    );
    return (rowCount ?? 0) > 0;
  }

  async submit(
    id: string,
    userId: string,
    s: { note: string; url: string | null; sha: string | null; commits: number | null },
  ): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `UPDATE goals
          SET submitted_at = now(), submission_note = $3, submission_url = $4,
              pinned_commit_sha = $5, commits_during_goal = $6, updated_at = now()
        WHERE id = $1 AND user_id = $2 AND status = 'active' AND deadline_at > now()`,
      [id, userId, s.note, s.url, s.sha, s.commits],
    );
    return (rowCount ?? 0) > 0;
  }

  async delete(id: string, userId: string, windowMinutes: number): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `DELETE FROM goals
        WHERE id = $1 AND user_id = $2 AND status = 'active'
          AND created_at > now() - make_interval(mins => $3)`,
      [id, userId, windowMinutes],
    );
    return (rowCount ?? 0) > 0;
  }

  async feed(tab: FeedTab, limit = 30): Promise<Goal[]> {
    const where: Record<FeedTab, string> = {
      voting: `g.status = 'voting' ORDER BY g.voting_ends_at ASC`,
      active: `g.status = 'active' ORDER BY g.deadline_at ASC`,
      finished: `g.resolved_at IS NOT NULL ORDER BY g.resolved_at DESC`,
    };
    const { rows } = await this.db.query(`${SELECT} WHERE ${where[tab]} LIMIT $1`, [limit]);
    return rows.map(toGoal);
  }

  async byUser(userId: string, limit = 50): Promise<Goal[]> {
    const { rows } = await this.db.query(`${SELECT} WHERE g.user_id = $1 ORDER BY g.created_at DESC LIMIT $2`, [
      userId,
      limit,
    ]);
    return rows.map(toGoal);
  }

  async countSubmittedBy(userId: string): Promise<number> {
    const { rows } = await this.db.query<{ n: string }>(
      'SELECT count(*) AS n FROM goals WHERE user_id = $1 AND submitted_at IS NOT NULL',
      [userId],
    );
    return Number(rows[0]?.n ?? 0);
  }
}
