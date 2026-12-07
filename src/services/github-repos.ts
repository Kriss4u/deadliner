import { z } from 'zod';

const RepoResponse = z.object({
  full_name: z.string(),
  private: z.boolean(),
  html_url: z.string(),
  owner: z.object({ login: z.string() }),
});

const CommitsResponse = z.array(z.object({ sha: z.string() }));

export type RepoCheck =
  | { status: 'ok'; owner: string; name: string }
  | { status: 'not_found' }
  /** GitHub is down or rate-limited: don't block the user, skip the check. */
  | { status: 'unavailable' };

export interface CommitSnapshot {
  sha: string;
  /** Commits between `since` and now, capped at 100. */
  commitsSince: number;
}

/** Reads public repository data from the GitHub REST API. */
export class GitHubRepos {
  private readonly http: typeof fetch;

  constructor(options: { fetch?: typeof fetch; token?: string } = {}) {
    this.http = options.fetch ?? fetch;
    this.token = options.token;
  }

  private readonly token: string | undefined;

  private get(path: string): Promise<Response> {
    return this.http(`https://api.github.com${path}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'deadliner',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      },
      signal: AbortSignal.timeout(8_000),
    });
  }

  async checkRepo(owner: string, name: string): Promise<RepoCheck> {
    try {
      const res = await this.get(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`);
      if (res.status === 404) return { status: 'not_found' };
      if (!res.ok) return { status: 'unavailable' };
      const repo = RepoResponse.parse(await res.json());
      if (repo.private) return { status: 'not_found' };
      const [repoOwner, repoName] = repo.full_name.split('/');
      return { status: 'ok', owner: repoOwner ?? owner, name: repoName ?? name };
    } catch {
      return { status: 'unavailable' };
    }
  }

  /** Latest commit on the default branch and how many commits were made since `since`. */
  async snapshot(owner: string, name: string, since: Date): Promise<CommitSnapshot | null> {
    try {
      const base = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/commits`;
      const latestRes = await this.get(`${base}?per_page=1`);
      if (!latestRes.ok) return null;
      const latest = CommitsResponse.parse(await latestRes.json())[0];
      if (!latest) return null;
      const sinceRes = await this.get(`${base}?per_page=100&since=${encodeURIComponent(since.toISOString())}`);
      const commitsSince = sinceRes.ok ? CommitsResponse.parse(await sinceRes.json()).length : 0;
      return { sha: latest.sha, commitsSince };
    } catch {
      return null;
    }
  }
}
