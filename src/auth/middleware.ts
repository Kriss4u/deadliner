import type { Request, RequestHandler, Response } from 'express';
import { parseCookies } from '../lib/cookies.js';
import { safeEqual } from '../lib/crypto.js';
import { HttpError } from '../middleware/errors.js';
import type { SessionsRepo } from '../repos/sessions.js';
import type { User } from '../repos/users.js';
import type { ViewContext } from '../views/context.js';
import type { AuthState } from './types.js';

const TOUCH_EVERY_MS = 5 * 60_000;

/**
 * In production the cookie uses the __Host- prefix: browsers then only accept it
 * over HTTPS, for this exact host and path "/", which blocks cookie injection
 * from subdomains.
 */
export function sessionCookieName(isProduction: boolean): string {
  return isProduction ? '__Host-sid' : 'sid';
}

export function setSessionCookie(res: Response, isProduction: boolean, token: string, maxAgeMs: number): void {
  res.cookie(sessionCookieName(isProduction), token, {
    httpOnly: true, // not readable from JavaScript, so XSS cannot steal it
    secure: isProduction,
    sameSite: 'lax', // not sent with cross-site POSTs
    path: '/',
    maxAge: maxAgeMs,
  });
}

export function clearSessionCookie(res: Response, isProduction: boolean): void {
  res.clearCookie(sessionCookieName(isProduction), { path: '/', secure: isProduction });
}

/** Reads the session cookie, loads the session and user, and prepares the view context. */
export function loadSession(sessions: SessionsRepo, isProduction: boolean): RequestHandler {
  const cookieName = sessionCookieName(isProduction);
  return async (req, res, next) => {
    req.auth = null;
    const token = parseCookies(req.headers.cookie)[cookieName];
    if (token) {
      const found = await sessions.findByToken(token);
      if (found) {
        req.auth = found;
        if (Date.now() - found.session.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
          sessions.touch(found.session.id).catch(() => {});
        }
      } else {
        clearSessionCookie(res, isProduction);
      }
    }
    const view: ViewContext = {
      user: req.auth?.session.stage === 'full' ? req.auth.user : null,
      csrfToken: req.auth?.session.csrfToken ?? null,
    };
    res.locals.view = view;
    next();
  };
}

/**
 * Protects forms against Cross-Site Request Forgery: another site cannot
 * submit a form in the user's name, because it does not know this token.
 */
export function csrfProtection(appUrl: string): RequestHandler {
  const appOrigin = new URL(appUrl).origin;
  return (req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('origin');
    if (origin && origin !== appOrigin) {
      return next(new HttpError(403, 'Request from another site was blocked.'));
    }
    const expected = req.auth?.session.csrfToken;
    const sent = typeof req.body?._csrf === 'string' ? req.body._csrf : '';
    if (!expected || !sent || !safeEqual(sent, expected)) {
      return next(new HttpError(403, 'Your session has expired. Reload the page and try again.'));
    }
    next();
  };
}

export function fullAuth(req: Request): AuthState | null {
  return req.auth && req.auth.session.stage === 'full' ? req.auth : null;
}

/** The signed-in user. Only call after requireSignedIn. */
export function currentUser(req: Request): User {
  const auth = fullAuth(req);
  if (!auth) throw new HttpError(401, 'Please sign in.');
  return auth.user;
}

export const requireSignedIn: RequestHandler = (req, res, next) => {
  if (!fullAuth(req)) return res.redirect('/login');
  next();
};

/** Where an incomplete account must go next, or null when onboarding is done. */
export function nextOnboardingPath(user: User): string | null {
  if (!user.emailVerifiedAt) return '/onboarding';
  if (!user.totpEnabledAt) return '/onboarding/2fa';
  if (!user.onboardingCompletedAt) return '/onboarding/rules';
  return null;
}

export const requireOnboarded: RequestHandler = (req, res, next) => {
  const auth = fullAuth(req);
  if (!auth) return res.redirect('/login');
  const next_ = nextOnboardingPath(auth.user);
  if (next_) return res.redirect(next_);
  next();
};
