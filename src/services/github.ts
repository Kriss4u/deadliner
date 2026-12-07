import { z } from 'zod';

/** The parts of a GitHub profile Deadliner uses. */
export interface GitHubProfile {
  id: number;
  login: string;
  name: string | null;
  avatarUrl: string;
  createdAt: Date;
  publicRepos: number;
}

const TokenResponse = z.object({
  access_token: z.string().optional(),
  error: z.string().optional(),
  error_description: z.string().optional(),
});

const UserResponse = z.object({
  id: z.number(),
  login: z.string(),
  name: z.string().nullable(),
  avatar_url: z.string(),
  created_at: z.string(),
  public_repos: z.number(),
});

export class GitHubAuthError extends Error {}

export interface GitHubOAuthOptions {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** Injectable for tests. */
  fetch?: typeof fetch;
}

/**
 * "Sign in with GitHub" via the OAuth web flow:
 * 1. redirect the user to GitHub (authorizeUrl)
 * 2. GitHub redirects back with a one-time `code`
 * 3. exchange the code for an access token, then read the profile
 */
export class GitHubOAuth {
  private readonly http: typeof fetch;

  constructor(private readonly options: GitHubOAuthOptions) {
    this.http = options.fetch ?? fetch;
  }

  authorizeUrl(state: string): string {
    const params = new URLSearchParams({
      client_id: this.options.clientId,
      redirect_uri: this.options.redirectUri,
      // Only public profile data. We never ask for access to repositories.
      scope: 'read:user',
      state,
      allow_signup: 'true',
    });
    return `https://github.com/login/oauth/authorize?${params.toString()}`;
  }

  async fetchProfile(code: string): Promise<GitHubProfile> {
    const tokenRes = await this.http('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: this.options.clientId,
        client_secret: this.options.clientSecret,
        code,
        redirect_uri: this.options.redirectUri,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const token = TokenResponse.parse(await tokenRes.json());
    if (!token.access_token) {
      throw new GitHubAuthError(token.error_description ?? token.error ?? 'GitHub did not return a token');
    }

    const userRes = await this.http('https://api.github.com/user', {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token.access_token}`,
        'User-Agent': 'deadliner',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!userRes.ok) throw new GitHubAuthError(`GitHub API responded with ${userRes.status}`);
    const user = UserResponse.parse(await userRes.json());

    return {
      id: user.id,
      login: user.login,
      name: user.name,
      avatarUrl: user.avatar_url,
      createdAt: new Date(user.created_at),
      publicRepos: user.public_repos,
    };
  }
}
