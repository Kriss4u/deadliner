import { html, type SafeHtml } from '../lib/html.js';

export function csrfField(token: string | null): SafeHtml {
  return token ? html`<input type="hidden" name="_csrf" value="${token}">` : html``;
}

export function alert(kind: 'error' | 'success' | 'info', text: string | null | undefined): SafeHtml {
  if (!text) return html``;
  return html`<div class="alert alert-${kind}" role="${kind === 'error' ? 'alert' : 'status'}">${text}</div>`;
}

/** Fixed messages selected by ?notice=..., so the URL cannot inject text. */
const NOTICES: Record<string, string> = {
  email_verified: 'Email confirmed.',
  welcome: 'Welcome to Deadliner! Your account is ready.',
  signed_out: 'You have been signed out.',
  sessions_revoked: 'Signed out of all other devices.',
  account_deleted: 'Your account and all its data have been deleted.',
  goal_created: 'Goal created. The clock is ticking!',
  goal_updated: 'Goal updated.',
  goal_submitted: 'Submitted. Voting opens when the deadline passes.',
  goal_deleted: 'Goal deleted.',
  vote_cast: 'Thanks for reviewing! Your vote is in.',
};

const ERRORS: Record<string, string> = {
  denied: 'GitHub sign-in was cancelled.',
  github: 'GitHub sign-in failed. Please try again.',
  state: 'The sign-in link expired. Please try again.',
  too_many_attempts: 'Too many wrong codes. Please sign in again.',
};

export function noticeFromQuery(query: Record<string, unknown>): SafeHtml {
  const notice = typeof query.notice === 'string' ? NOTICES[query.notice] : undefined;
  const error = typeof query.error === 'string' ? ERRORS[query.error] : undefined;
  return html`${alert('success', notice)}${alert('error', error)}`;
}

export function avatar(url: string | null, login: string, size = 32): SafeHtml {
  return url
    ? html`<img class="avatar" src="${url}" alt="" width="${size}" height="${size}" loading="lazy">`
    : html`<span class="avatar avatar-fallback" aria-hidden="true">${login.slice(0, 1).toUpperCase()}</span>`;
}
