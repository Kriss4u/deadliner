import type { User } from '../repos/users.js';

/** What every page needs to know about the current visitor. */
export interface ViewContext {
  /** Fully signed-in user, or null for guests. */
  user: User | null;
  /** CSRF token for forms, when the visitor has a session. */
  csrfToken: string | null;
}

export const GUEST: ViewContext = { user: null, csrfToken: null };
