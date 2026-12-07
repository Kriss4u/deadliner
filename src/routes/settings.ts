import { Router, type Request, type Response } from 'express';
import { clearSessionCookie, csrfProtection, currentUser, requireOnboarded } from '../auth/middleware.js';
import { checkUserTotp } from '../auth/totp-check.js';
import { RULES } from '../domain/rules.js';
import type { Deps } from '../deps.js';
import { settingsCodesPage, settingsPage } from '../views/account.js';
import { noticeFromQuery } from '../views/components.js';

export function settingsRouter(deps: Deps): Router {
  const router = Router();
  const csrf = csrfProtection(deps.config.APP_URL);

  async function render(req: Request, res: Response, error?: string) {
    const user = currentUser(req);
    return settingsPage(res.locals.view, {
      csrfToken: req.auth!.session.csrfToken,
      sessions: await deps.sessions.countForUser(user.id),
      recoveryLeft: await deps.recoveryCodes.countRemaining(user.id),
      notice: noticeFromQuery(req.query),
      ...(error ? { error } : {}),
    }).value;
  }

  router.get('/settings', requireOnboarded, async (req, res) => {
    res.type('html').send(await render(req, res));
  });

  router.post('/settings/sessions/revoke', requireOnboarded, csrf, async (req, res) => {
    const user = currentUser(req);
    await deps.sessions.deleteAllForUser(user.id, req.auth!.session.id);
    res.redirect('/settings?notice=sessions_revoked');
  });

  router.post('/settings/recovery-codes', requireOnboarded, csrf, async (req, res) => {
    const user = currentUser(req);
    if (!(await checkUserTotp(deps, user, String(req.body.code ?? '')))) {
      return res.status(422).type('html').send(await render(req, res, 'Wrong 2FA code, recovery codes were not changed.'));
    }
    const codes = await deps.recoveryCodes.regenerate(user.id, RULES.recoveryCodeCount);
    res.type('html').set('Cache-Control', 'no-store').send(settingsCodesPage(res.locals.view, codes).value);
  });

  router.post('/settings/delete', requireOnboarded, csrf, async (req, res) => {
    const user = currentUser(req);
    const confirm = String(req.body.confirm ?? '').trim().toLowerCase();
    if (confirm !== user.login.toLowerCase()) {
      return res.status(422).type('html').send(await render(req, res, 'The username did not match, nothing was deleted.'));
    }
    if (!(await checkUserTotp(deps, user, String(req.body.code ?? '')))) {
      return res.status(422).type('html').send(await render(req, res, 'Wrong 2FA code, nothing was deleted.'));
    }
    await deps.users.delete(user.id);
    clearSessionCookie(res, deps.config.isProduction);
    res.redirect('/?notice=account_deleted');
  });

  return router;
}
