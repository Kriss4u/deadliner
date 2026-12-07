import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  base32Decode,
  base32Encode,
  generateTotpSecret,
  otpauthUrl,
  totpCode,
  verifyTotp,
} from '../src/lib/totp.js';

// RFC 6238 test secret: ASCII "12345678901234567890"
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('base32', () => {
  it('round-trips bytes', () => {
    const buf = Buffer.from([0, 1, 2, 250, 255, 128, 64]);
    assert.deepEqual(base32Decode(base32Encode(buf)), buf);
  });

  it('matches the RFC 4648 example', () => {
    assert.equal(base32Encode(Buffer.from('foobar')), 'MZXW6YTBOI');
  });
});

describe('TOTP', () => {
  it('matches RFC 6238 test vectors (last 6 digits)', () => {
    // time in seconds -> expected 8-digit code from the RFC
    const vectors: Array<[number, string]> = [
      [59, '94287082'],
      [1111111109, '07081804'],
      [1234567890, '89005924'],
      [2000000000, '69279037'],
    ];
    for (const [seconds, expected] of vectors) {
      assert.equal(totpCode(RFC_SECRET, Math.floor(seconds / 30)), expected.slice(-6));
    }
  });

  it('accepts the current code and one step of drift', () => {
    const secret = generateTotpSecret();
    const now = new Date('2026-12-07T12:00:00Z');
    const step = Math.floor(now.getTime() / 30000);
    assert.equal(verifyTotp(secret, totpCode(secret, step), { now }), step);
    assert.equal(verifyTotp(secret, totpCode(secret, step - 1), { now }), step - 1);
    assert.equal(verifyTotp(secret, totpCode(secret, step - 3), { now }), null);
  });

  it('rejects a code that was already used', () => {
    const secret = generateTotpSecret();
    const now = new Date();
    const step = Math.floor(now.getTime() / 30000);
    const code = totpCode(secret, step);
    assert.equal(verifyTotp(secret, code, { now, lastUsedStep: step }), null);
  });

  it('rejects malformed input', () => {
    const secret = generateTotpSecret();
    assert.equal(verifyTotp(secret, '12345'), null);
    assert.equal(verifyTotp(secret, 'abcdef'), null);
  });

  it('builds an otpauth URL', () => {
    const url = otpauthUrl('JBSWY3DPEHPK3PXP', 'octocat');
    assert.match(url, /^otpauth:\/\/totp\/Deadliner%3Aoctocat\?secret=JBSWY3DPEHPK3PXP&issuer=Deadliner/);
  });
});
