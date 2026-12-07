import { Router } from 'express';
import { RULES } from '../domain/rules.js';
import type { Deps } from '../deps.js';
import { hmacSha256, randomToken, safeEqual } from '../lib/crypto.js';
import { parseCookies } from '../lib/cookies.js';
import { RateLimiter } from '../lib/rate-limit.js';
import {
  clearSessionCookie,
  csrfProtection,
  fullAuth,
  nextOnboardingPath,
  setSessionCookie,
} from '../auth/middleware.js';
import { checkUserTotp } from '../auth/totp-check.js';
import { looksLikeRecoveryCode } from '../repos/recovery-codes.js';
import { GitHubAuthError } from '../services/github.js';
import { loginPage, mfaPage, tooManySignupsPage } from '../views/account.js';
import { noticeFromQuery } from '../views/components.js';

const STATE_COOKIE = 'oauth_state';
const DAY = 24 * 60 * 60 * 1000;

export function authRouter(deps: Deps): Router {
  const router = Router();
  const { config } = deps;
  const prod = config.isProduction;
  const oauthLimiter = new RateLimiter(30, 10 * 60_000);
  const mfaLimiter = new RateLimiter(10, 10 * 60_000);

  router.get('/login', (req, res) => {
    if (fullAuth(req)) return res.redirect('/');
    res.type('html').send(loginPage(res.locals.view, noticeFromQuery(req.query)).value);
  });

  // Step 1: send the user to GitHub with a random `state` we can check later.
  router.get('/auth/github', (req, res) => {
    if (!oauthLimiter.hit(req.ip ?? 'unknown')) return res.redirect('/login?error=github');
    const state = randomToken();
    res.cookie(STATE_COOKIE, state, {
      httpOnly: true,
      secure: prod,
      sameSite: 'lax',
      path: '/auth',
      maxAge: 10 * 60_000,
    });
    res.redirect(deps.github.authorizeUrl(state));
  });

  // Step 2: GitHub sends the user back with a one-time code.
  router.get('/auth/github/callback', async (req, res) => {
    const expectedState = parseCookies(req.headers.cookie)[STATE_COOKIE];
    res.clearCookie(STATE_COOKIE, { path: '/auth' });

    if (req.query.error) return res.redirect('/login?error=denied');
    const { code, state } = req.query;
    if (typeof code !== 'string' || typeof state !== 'string' || !expectedState || !safeEqual(state, expectedState)) {
      return res.redirect('/login?error=state');
    }

    let profile;
    try {
      profile = await deps.github.fetchProfile(code);
    } catch (err) {
      if (err instanceof GitHubAuthError) return res.redirect('/login?error=github');
      throw err;
    }

    let user = await deps.users.findByGithubId(profile.id);
    if (user) {
      user = await deps.users.updateFromGitHub(user.id, profile);
    } else {
      // Limit new accounts per network to slow down fake-account farms.
      // The IP itself is not stored, only a keyed hash of it.
      const ipHash = hmacSha256(deps.keys.ip, req.ip ?? 'unknown');
      if ((await deps.users.countRecentSignupsFromIp(ipHash)) >= RULES.maxSignupsPerIpPerDay) {
        return res.status(429).type('html').send(tooManySignupsPage(res.locals.view).value);
      }
      user = await deps.users.createFromGitHub(profile, ipHash);
    }

    // A fresh session on every sign-in (prevents session fixation).
    if (req.auth) await deps.sessions.delete(req.auth.session.id);

    if (user.totpEnabledAt) {
      const ttl = RULES.mfaSessionMinutes * 60_000;
      const { token } = await deps.sessions.create(user.id, 'mfa', ttl, req.get('user-agent'));
      setSessionCookie(res, prod, token, ttl);
      return res.redirect('/login/2fa');
    }

    const ttl = RULES.sessionDays * DAY;
    const { token } = await deps.sessions.create(user.id, 'full', ttl, req.get('user-agent'));
    setSessionCookie(res, prod, token, ttl);
    res.redirect(nextOnboardingPath(user) ?? '/');
  });

  // Step 3 (accounts with 2FA): ask for the code from the authenticator app.
  router.get('/login/2fa', (req, res) => {
    if (req.auth?.session.stage !== 'mfa') return res.redirect('/login');
    res.type('html').send(mfaPage(res.locals.view, req.auth.session.csrfToken).value);
  });

  router.post('/login/2fa', csrfProtection(config.APP_URL), async (req, res) => {
    const auth = req.auth;
    if (auth?.session.stage !== 'mfa') return res.redirect('/login');
    const code = String(req.body.code ?? '').trim();

    let ok = false;
    if (mfaLimiter.hit(req.ip ?? 'unknown')) {
      if (/^\d{3}\s?\d{3}$/.test(code)) {
        ok = await checkUserTotp(deps, auth.user, code);
      } else if (looksLikeRecoveryCode(code)) {
        ok = await deps.recoveryCodes.consume(auth.user.id, code);
      }
    }

    if (!ok) {
      const attempts = await deps.sessions.recordMfaFailure(auth.session.id);
      if (attempts >= RULES.maxMfaAttempts) {
        await deps.sessions.delete(auth.session.id);
        clearSessionCookie(res, prod);
        return res.redirect('/login?error=too_many_attempts');
      }
      const left = RULES.maxMfaAttempts - attempts;
      return res
        .status(422)
        .type('html')
        .send(mfaPage(res.locals.view, auth.session.csrfToken, `Wrong code. ${left} ${left === 1 ? 'attempt' : 'attempts'} left.`).value);
    }

    await deps.sessions.delete(auth.session.id);
    const ttl = RULES.sessionDays * DAY;
    const { token } = await deps.sessions.create(auth.user.id, 'full', ttl, req.get('user-agent'));
    setSessionCookie(res, prod, token, ttl);
    res.redirect(nextOnboardingPath(auth.user) ?? '/');
  });

  router.post('/logout', csrfProtection(config.APP_URL), async (req, res) => {
    if (req.auth) await deps.sessions.delete(req.auth.session.id);
    clearSessionCookie(res, prod);
    res.redirect('/?notice=signed_out');
  });

  return router;
}
