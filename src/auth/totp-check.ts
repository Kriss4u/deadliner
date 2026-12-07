import { decrypt } from '../lib/crypto.js';
import { verifyTotp } from '../lib/totp.js';
import type { Deps } from '../deps.js';
import type { User } from '../repos/users.js';

/** Checks a 2FA code for an account with 2FA enabled and records it as used. */
export async function checkUserTotp(deps: Deps, user: User, code: string): Promise<boolean> {
  if (!user.totpSecretEnc || !user.totpEnabledAt) return false;
  const secret = decrypt(deps.keys.totp, user.totpSecretEnc);
  const step = verifyTotp(secret, code, { lastUsedStep: user.totpLastUsedStep });
  if (step === null) return false;
  await deps.users.setTotpLastUsedStep(user.id, step);
  return true;
}
