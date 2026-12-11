import { describe, it, expect, vi, beforeEach } from 'vitest';
import { authorizeSignIn, refreshAccessToken, needsRefresh, sessionCookieName, SCOPES, tokenEndpoint, type AppToken } from '@/lib/auth-helpers';

beforeEach(() => {
  process.env.ALLOWED_EMAIL = 'me@x.com';
  process.env.AUTH_MICROSOFT_ENTRA_ID_ID = 'client-id';
  process.env.AUTH_MICROSOFT_ENTRA_ID_SECRET = 'client-secret';
  process.env.AUTH_MICROSOFT_ENTRA_ID_ISSUER = 'https://login.microsoftonline.com/tenant-1/v2.0';
});

describe('SCOPES', () => {
  it('are read-only: Mail.Read and no write or send scope', () => {
    expect(SCOPES.split(' ')).toEqual(
      expect.arrayContaining(['openid', 'profile', 'email', 'offline_access', 'User.Read', 'Mail.Read']),
    );
    expect(SCOPES).not.toMatch(/ReadWrite|Send|Write/i);
  });
});

describe('authorizeSignIn', () => {
  it('allows the owner', () => expect(authorizeSignIn('ME@x.com')).toBe(true));
  it('refuses any other account', () => expect(authorizeSignIn('other@x.com')).toBe(false));
  it('refuses a missing email', () => expect(authorizeSignIn(undefined)).toBe(false));
});

describe('tokenEndpoint', () => {
  it('derives the v2 token URL from the issuer', () => {
    expect(tokenEndpoint()).toBe('https://login.microsoftonline.com/tenant-1/oauth2/v2.0/token');
  });
});

describe('refreshAccessToken', () => {
  const token: AppToken = { accessToken: 'old', refreshToken: 'r1', expiresAt: 100 };

  it('stores the new access token, expiry and rotated refresh token', async () => {
    const f = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ access_token: 'new', expires_in: 3600, refresh_token: 'r2' }), { status: 200 }),
    );
    const now = 1_000_000;
    const out = await refreshAccessToken(token, f as unknown as typeof fetch, () => now);
    expect(out.accessToken).toBe('new');
    expect(out.refreshToken).toBe('r2');
    expect(out.expiresAt).toBe(now + 3600);
    expect(out.error).toBeUndefined();
    const [url, init] = f.mock.calls[0];
    expect(url).toBe(tokenEndpoint());
    expect(String(init.body)).toContain('grant_type=refresh_token');
    expect(String(init.body)).toContain('refresh_token=r1');
  });

  it('keeps the old refresh token when none is returned', async () => {
    const f = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ access_token: 'new', expires_in: 60 }), { status: 200 }),
    );
    const out = await refreshAccessToken(token, f as unknown as typeof fetch, () => 0);
    expect(out.refreshToken).toBe('r1');
  });

  it('flags RefreshFailed on an error response without throwing', async () => {
    const f = vi.fn().mockResolvedValue(new Response('{"error":"invalid_grant"}', { status: 400 }));
    const out = await refreshAccessToken(token, f as unknown as typeof fetch);
    expect(out.error).toBe('RefreshFailed');
  });

  it('flags RefreshFailed when the network call throws', async () => {
    const f = vi.fn().mockRejectedValue(new Error('network down'));
    const out = await refreshAccessToken(token, f as unknown as typeof fetch);
    expect(out.error).toBe('RefreshFailed');
  });
});

describe('needsRefresh', () => {
  it('is false for a token valid for more than a minute', () => {
    expect(needsRefresh({ accessToken: 'a', expiresAt: 1000 }, () => 900)).toBe(false);
  });
  it('is true within 60 seconds of expiry', () => {
    expect(needsRefresh({ accessToken: 'a', expiresAt: 1000 }, () => 945)).toBe(true);
  });
  it('is true when there is no access token or expiry', () => {
    expect(needsRefresh({}, () => 0)).toBe(true);
  });
});

describe('authorizeSignIn with ALLOWED_OID', () => {
  it('requires the matching object id when ALLOWED_OID is set', () => {
    process.env.ALLOWED_OID = 'oid-1';
    expect(authorizeSignIn('me@x.com', 'oid-1')).toBe(true);
    expect(authorizeSignIn('me@x.com', 'oid-2')).toBe(false);
    expect(authorizeSignIn('me@x.com', undefined)).toBe(false);
    delete process.env.ALLOWED_OID;
  });
  it('checks the email only when ALLOWED_OID is not set', () => {
    delete process.env.ALLOWED_OID;
    expect(authorizeSignIn('me@x.com', 'anything')).toBe(true);
  });
});

describe('sessionCookieName', () => {
  it('uses the secure name when the browser sent it', () => {
    expect(sessionCookieName('a=1; __Secure-authjs.session-token=abc')).toBe('__Secure-authjs.session-token');
  });
  it('handles chunked secure cookies', () => {
    expect(sessionCookieName('__Secure-authjs.session-token.0=abc; __Secure-authjs.session-token.1=def')).toBe(
      '__Secure-authjs.session-token',
    );
  });
  it('falls back to the plain name (http / local)', () => {
    expect(sessionCookieName('authjs.session-token=abc')).toBe('authjs.session-token');
    expect(sessionCookieName(null)).toBe('authjs.session-token');
  });
});
