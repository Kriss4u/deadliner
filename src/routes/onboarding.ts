import { Router } from 'express';
import QRCode from 'qrcode';
import { z } from 'zod';
import { csrfProtection, currentUser, fullAuth, nextOnboardingPath, requireSignedIn } from '../auth/middleware.js';
import { RULES } from '../domain/rules.js';
import type { Deps } from '../deps.js';
import { decrypt, encrypt } from '../lib/crypto.js';
import { RateLimiter } from '../lib/rate-limit.js';
import { generateTotpSecret, otpauthUrl, verifyTotp } from '../lib/totp.js';
import { HttpError } from '../middleware/errors.js';
import {
  RULES_QUIZ,
  checkInboxPage,
  confirmEmailPage,
  emailStepPage,
  recoveryCodesOnboardingPage,
  rulesPage,
  totpSetupPage,
} from '../views/account.js';
import { noticeFromQuery } from '../views/components.js';
import { verifyEmailMail } from '../views/emails.js';

const EmailInput = z.email().max(254);

/**
 * Account setup after the first GitHub sign-in:
 * 1. confirm an email  2. turn on 2FA  3. answer the rules quiz.
 */
export function onboardingRouter(deps: Deps): Router {
  const router = Router();
  const csrf = csrfProtection(deps.config.APP_URL);
  const emailLimiter = new RateLimiter(3, 15 * 60_000);

  // ---- Step 1: email ------------------------------------------------------

  router.get('/onboarding', requireSignedIn, async (req, res) => {
    const user = currentUser(req);
    const next = nextOnboardingPath(user);
    if (next !== '/onboarding') return res.redirect(next ?? '/');

    const pending = await deps.emailVerifications.latestPending(user.id);
    if (pending && !req.query.change) {
      return res.type('html').send(checkInboxPage(res.locals.view, { csrfToken: req.auth!.session.csrfToken, email: pending }).value);
    }
    res.type('html').send(
      emailStepPage(res.locals.view, {
        csrfToken: req.auth!.session.csrfToken,
        login: user.login,
        avatarUrl: user.avatarUrl,
        notice: noticeFromQuery(req.query),
      }).value,
    );
  });

  router.post('/onboarding/email', requireSignedIn, csrf, async (req, res) => {
    const user = currentUser(req);
    const csrfToken = req.auth!.session.csrfToken;
    const raw = String(req.body.email ?? '').trim();
    const parsed = EmailInput.safeParse(raw);

    const fail = (error: string) =>
      res.status(422).type('html').send(
        emailStepPage(res.locals.view, { csrfToken, login: user.login, avatarUrl: user.avatarUrl, value: raw, error }).value,
      );

    if (!parsed.success) return fail('Please enter a valid email address.');
    const email = parsed.data;
    if (await deps.users.isEmailTaken(email, user.id)) return fail('This email is already used by another account.');
    if (!emailLimiter.hit(user.id)) {
      return res.status(429).type('html').send(
        checkInboxPage(res.locals.view, { csrfToken, email, error: 'Too many emails. Please wait 15 minutes and try again.' }).value,
      );
    }

    const token = await deps.emailVerifications.create(user.id, email, RULES.emailTokenHours * 3_600_000);
    const link = new URL(`/verify-email?token=${encodeURIComponent(token)}`, deps.config.APP_URL).toString();
    await deps.mailer.send(verifyEmailMail(email, user.login, link));
    res.redirect('/onboarding');
  });

  // The link from the email. GET only shows a button: email scanners that
  // prefetch links must not be able to confirm the address on their own.
  router.get('/verify-email', (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    if (!token) throw new HttpError(400, 'This confirmation link is incomplete.');
    res.type('html').send(confirmEmailPage(res.locals.view, token).value);
  });

  // No CSRF token here: the email token itself is the secret, and the link
  // may be opened in a browser where the user is not signed in.
  router.post('/verify-email', async (req, res) => {
    const token = String(req.body.token ?? '');
    const result = token ? await deps.emailVerifications.consume(token) : null;
    if (!result) throw new HttpError(400, 'This confirmation link is invalid or has expired. Request a new one.');
    if (await deps.users.isEmailTaken(result.email, result.userId)) {
      throw new HttpError(409, 'This email is already used by another account.');
    }
    await deps.users.setVerifiedEmail(result.userId, result.email);
    const signedInAsOwner = fullAuth(req)?.user.id === result.userId;
    res.redirect(signedInAsOwner ? '/onboarding/2fa' : '/login?notice=email_verified');
  });

  // ---- Step 2: two-factor authentication ----------------------------------

  async function renderTotpSetup(userId: string, csrfToken: string, error?: string) {
    let user = (await deps.users.findById(userId))!;
    if (!user.totpSecretEnc) {
      await deps.users.setPendingTotpSecret(user.id, encrypt(deps.keys.totp, generateTotpSecret()));
      user = (await deps.users.findById(userId))!;
    }
    const secret = decrypt(deps.keys.totp, user.totpSecretEnc!);
    const qrSvg = await QRCode.toString(otpauthUrl(secret, user.login), {
      type: 'svg',
      margin: 1,
      errorCorrectionLevel: 'M',
    });
    return { secret, qrSvg, csrfToken, ...(error ? { error } : {}) };
  }

  router.get('/onboarding/2fa', requireSignedIn, async (req, res) => {
    const user = currentUser(req);
    const next = nextOnboardingPath(user);
    if (next !== '/onboarding/2fa') return res.redirect(next ?? '/');
    const view = await renderTotpSetup(user.id, req.auth!.session.csrfToken);
    res.type('html').send(totpSetupPage(res.locals.view, view).value);
  });

  router.post('/onboarding/2fa', requireSignedIn, csrf, async (req, res) => {
    const user = currentUser(req);
    if (nextOnboardingPath(user) !== '/onboarding/2fa' || !user.totpSecretEnc) return res.redirect('/onboarding');

    const secret = decrypt(deps.keys.totp, user.totpSecretEnc);
    const step = verifyTotp(secret, String(req.body.code ?? ''));
    if (step === null) {
      const view = await renderTotpSetup(user.id, req.auth!.session.csrfToken, 'That code did not match. Check the time on your phone and try the newest code.');
      return res.status(422).type('html').send(totpSetupPage(res.locals.view, view).value);
    }

    await deps.users.enableTotp(user.id, step);
    const codes = await deps.recoveryCodes.regenerate(user.id, RULES.recoveryCodeCount);
    res.type('html').set('Cache-Control', 'no-store').send(recoveryCodesOnboardingPage(res.locals.view, codes).value);
  });

  // ---- Step 3: rules quiz -------------------------------------------------

  router.get('/onboarding/rules', requireSignedIn, (req, res) => {
    const user = currentUser(req);
    const next = nextOnboardingPath(user);
    if (next !== '/onboarding/rules') return res.redirect(next ?? '/');
    res.type('html').send(rulesPage(res.locals.view, { csrfToken: req.auth!.session.csrfToken }).value);
  });

  router.post('/onboarding/rules', requireSignedIn, csrf, async (req, res) => {
    const user = currentUser(req);
    if (nextOnboardingPath(user) !== '/onboarding/rules') return res.redirect('/onboarding');

    const answers: Record<string, string> = {};
    for (const q of RULES_QUIZ) answers[q.id] = String(req.body[q.id] ?? '');
    const wrong = RULES_QUIZ.filter((q) => answers[q.id] !== q.answer).length;
    if (wrong > 0) {
      return res.status(422).type('html').send(
        rulesPage(res.locals.view, {
          csrfToken: req.auth!.session.csrfToken,
          answers,
          error: `${wrong} ${wrong === 1 ? 'answer is' : 'answers are'} not right yet. Check "How it works" and try again.`,
        }).value,
      );
    }
    await deps.users.acceptRules(user.id);
    res.redirect('/?notice=welcome');
  });

  return router;
}
