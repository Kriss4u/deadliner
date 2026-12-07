import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decrypt, deriveKey, encrypt, randomToken, safeEqual } from '../src/lib/crypto.js';

describe('crypto helpers', () => {
  const key = deriveKey('x'.repeat(32), 'test');

  it('encrypts and decrypts', () => {
    const box = encrypt(key, 'JBSWY3DPEHPK3PXP');
    assert.notEqual(box, 'JBSWY3DPEHPK3PXP');
    assert.equal(decrypt(key, box), 'JBSWY3DPEHPK3PXP');
  });

  it('detects tampering', () => {
    const box = Buffer.from(encrypt(key, 'secret'), 'base64url');
    box[box.length - 1]! ^= 1;
    assert.throws(() => decrypt(key, box.toString('base64url')));
  });

  it('uses different keys for different purposes', () => {
    assert.notDeepEqual(deriveKey('s'.repeat(32), 'a'), deriveKey('s'.repeat(32), 'b'));
  });

  it('generates unique tokens and compares safely', () => {
    assert.notEqual(randomToken(), randomToken());
    assert.ok(safeEqual('abc', 'abc'));
    assert.ok(!safeEqual('abc', 'abd'));
    assert.ok(!safeEqual('abc', 'abcd'));
  });
});
