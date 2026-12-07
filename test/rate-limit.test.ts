import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseCookies } from '../src/lib/cookies.js';
import { RateLimiter } from '../src/lib/rate-limit.js';

describe('RateLimiter', () => {
  it('allows up to the limit per window, per key', () => {
    let now = 0;
    const limiter = new RateLimiter(2, 1000, () => now);
    assert.ok(limiter.hit('a'));
    assert.ok(limiter.hit('a'));
    assert.ok(!limiter.hit('a'));
    assert.ok(limiter.hit('b'));
    now = 1000;
    assert.ok(limiter.hit('a'), 'new window');
  });
});

describe('parseCookies', () => {
  it('parses and decodes values', () => {
    assert.deepEqual(parseCookies('a=1; b=hello%20world; c'), { a: '1', b: 'hello world' });
    assert.deepEqual(parseCookies(undefined), {});
  });
});
