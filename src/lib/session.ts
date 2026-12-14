import { createHmac, timingSafeEqual, createHash } from 'node:crypto';

export const SESSION_COOKIE = 'esd_session';
export const SESSION_TTL_SECONDS = 30 * 24 * 3600;

const mac = (secret: string, exp: string) => createHmac('sha256', secret).update(exp).digest('base64url');
const digest = (s: string) => createHash('sha256').update(s).digest();

/** Token format: `<expiry seconds>.<HMAC-SHA256 of the expiry>`. */
export function signSession(secret: string, now: () => number = Date.now): string {
  if (!secret) throw new Error('SESSION_SECRET is not configured');
  const exp = String(Math.floor(now() / 1000) + SESSION_TTL_SECONDS);
  return `${exp}.${mac(secret, exp)}`;
}

export function verifySession(
  token: string | undefined | null,
  secret: string | undefined,
  now: () => number = Date.now,
): boolean {
  if (!token || !secret) return false;
  const dot = token.indexOf('.');
  if (dot < 1) return false;
  const exp = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!/^\d+$/.test(exp) || !sig) return false;
  const expected = Buffer.from(mac(secret, exp));
  const given = Buffer.from(sig);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false;
  return Number(exp) > Math.floor(now() / 1000);
}

/** Constant-time passcode comparison; an unset passcode never matches. */
export function checkPasscode(input: string, expected: string | undefined): boolean {
  if (!expected) return false;
  return timingSafeEqual(digest(input), digest(expected));
}

export function sessionCookie(token: string, maxAge = SESSION_TTL_SECONDS): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
