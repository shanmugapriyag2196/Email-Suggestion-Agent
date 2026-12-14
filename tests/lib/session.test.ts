import { describe, it, expect } from 'vitest';
import { signSession, verifySession, checkPasscode, SESSION_TTL_SECONDS } from '@/lib/session';

const secret = 'a-long-random-session-secret';
const t0 = 1_800_000_000_000; // ms

describe('session cookie', () => {
  it('verifies a freshly signed session', () => {
    expect(verifySession(signSession(secret, () => t0), secret, () => t0 + 1000)).toBe(true);
  });
  it('expires after the ttl (30 days)', () => {
    expect(SESSION_TTL_SECONDS).toBe(30 * 24 * 3600);
    const token = signSession(secret, () => t0);
    expect(verifySession(token, secret, () => t0 + (SESSION_TTL_SECONDS - 5) * 1000)).toBe(true);
    expect(verifySession(token, secret, () => t0 + (SESSION_TTL_SECONDS + 5) * 1000)).toBe(false);
  });
  it('rejects a different secret', () => {
    expect(verifySession(signSession(secret, () => t0), 'another-secret-value', () => t0)).toBe(false);
  });
  it('rejects a tampered expiry or signature', () => {
    const [exp, sig] = signSession(secret, () => t0).split('.');
    expect(verifySession(`${Number(exp) + 99999}.${sig}`, secret, () => t0)).toBe(false);
    expect(verifySession(`${exp}.${sig.slice(0, -2)}xx`, secret, () => t0)).toBe(false);
  });
  it.each(['', 'garbage', '.', 'abc.def', '123.'])('rejects malformed token %j', (tok) => {
    expect(verifySession(tok, secret, () => t0)).toBe(false);
  });
  it('locks everyone out when the secret is not configured', () => {
    expect(() => signSession('', () => t0)).toThrow();
    expect(verifySession(signSession(secret, () => t0), '', () => t0)).toBe(false);
    expect(verifySession(signSession(secret, () => t0), undefined, () => t0)).toBe(false);
  });
});

describe('checkPasscode', () => {
  it('accepts the exact passcode', () => expect(checkPasscode('correct horse', 'correct horse')).toBe(true));
  it('rejects a wrong or different-length passcode', () => {
    expect(checkPasscode('wrong', 'correct horse')).toBe(false);
    expect(checkPasscode('correct horse!', 'correct horse')).toBe(false);
  });
  it('rejects everything when no passcode is configured', () => {
    expect(checkPasscode('', '')).toBe(false);
    expect(checkPasscode('x', undefined)).toBe(false);
  });
});
