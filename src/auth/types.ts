import type { Session } from '../repos/sessions.js';
import type { User } from '../repos/users.js';

export interface AuthState {
  session: Session;
  user: User;
}

// Adds `req.auth` to Express' Request type.
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthState | null;
    }
  }
}
