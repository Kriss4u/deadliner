import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GitHubAuthError, GitHubOAuth } from '../src/services/github.js';

function fakeFetch(responses: Record<string, unknown>): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    const body = Object.entries(responses).find(([prefix]) => url.startsWith(prefix))?.[1];
    return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 404 });
  }) as typeof fetch;
}

const options = { clientId: 'id', clientSecret: 'secret', redirectUri: 'http://localhost:3000/cb' };

describe('GitHubOAuth', () => {
  it('builds the authorize URL with state and minimal scope', () => {
    const url = new URL(new GitHubOAuth(options).authorizeUrl('xyz'));
    assert.equal(url.origin + url.pathname, 'https://github.com/login/oauth/authorize');
    assert.equal(url.searchParams.get('state'), 'xyz');
    assert.equal(url.searchParams.get('scope'), 'read:user');
    assert.equal(url.searchParams.get('redirect_uri'), 'http://localhost:3000/cb');
  });

  it('exchanges the code and maps the profile', async () => {
    const gh = new GitHubOAuth({
      ...options,
      fetch: fakeFetch({
        'https://github.com/login/oauth/access_token': { access_token: 'tok' },
        'https://api.github.com/user': {
          id: 42,
          login: 'octocat',
          name: 'The Octocat',
          avatar_url: 'https://avatars.githubusercontent.com/u/42',
          created_at: '2015-01-02T03:04:05Z',
          public_repos: 8,
        },
      }),
    });
    const profile = await gh.fetchProfile('code');
    assert.equal(profile.login, 'octocat');
    assert.equal(profile.publicRepos, 8);
    assert.equal(profile.createdAt.toISOString(), '2015-01-02T03:04:05.000Z');
  });

  it('reports a rejected code', async () => {
    const gh = new GitHubOAuth({
      ...options,
      fetch: fakeFetch({
        'https://github.com/login/oauth/access_token': {
          error: 'bad_verification_code',
          error_description: 'The code passed is incorrect or expired.',
        },
      }),
    });
    await assert.rejects(gh.fetchProfile('old'), GitHubAuthError);
  });
});
