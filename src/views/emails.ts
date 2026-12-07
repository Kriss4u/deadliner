import { html } from '../lib/html.js';
import type { Mail } from '../services/mailer.js';

export function verifyEmailMail(to: string, login: string, link: string): Mail {
  return {
    to,
    subject: 'Confirm your email for Deadliner',
    text: `Hi ${login},\n\nconfirm your email address by opening this link:\n${link}\n\nThe link is valid for 24 hours. If you did not sign up for Deadliner, ignore this email.`,
    html: html`<div style="font-family:system-ui,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#17171a">
  <h1 style="font-size:20px">Confirm your email</h1>
  <p>Hi ${login}, click the button to confirm this address for your Deadliner account.</p>
  <p style="margin:28px 0"><a href="${link}" style="background:#17171a;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">Confirm email</a></p>
  <p style="color:#76767e;font-size:13px">The link is valid for 24 hours. If you did not sign up for Deadliner, ignore this email.</p>
</div>`.value,
  };
}
