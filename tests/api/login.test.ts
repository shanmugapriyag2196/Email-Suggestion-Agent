import { describe, it, expect, beforeEach } from 'vitest';
import { POST as LOGIN } from '@/app/api/login/route';
import { POST as LOGOUT } from '@/app/api/logout/route';
import { verifySession } from '@/lib/session';

const req = (body: unknown) =>
  new Request('http://localhost/api/login', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });

beforeEach(() => {
  process.env.DASHBOARD_PASSCODE = 'correct horse battery';
  process.env.SESSION_SECRET = 'a-long-random-session-secret';
});

describe('POST /api/login', () => {
  it('sets a signed, httpOnly cookie for the right passcode', async () => {
    const res = await LOGIN(req({ passcode: 'correct horse battery' }));
    expect(res.status).toBe(200);
    const cookie = res.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/^esd_session=/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Max-Age=2592000');
    const token = cookie.split(';')[0].split('=')[1];
    expect(verifySession(token, process.env.SESSION_SECRET)).toBe(true);
  });
  it('rejects a wrong passcode without a cookie', async () => {
    const res = await LOGIN(req({ passcode: 'nope' }));
    expect(res.status).toBe(401);
    expect(res.headers.get('set-cookie')).toBeNull();
  });
  it('is locked when the passcode or secret is not configured', async () => {
    delete process.env.DASHBOARD_PASSCODE;
    expect((await LOGIN(req({ passcode: '' }))).status).toBe(503);
    process.env.DASHBOARD_PASSCODE = 'x';
    delete process.env.SESSION_SECRET;
    expect((await LOGIN(req({ passcode: 'x' }))).status).toBe(503);
  });
  it('rejects a malformed body', async () => {
    expect((await LOGIN(req('not json'))).status).toBe(400);
    expect((await LOGIN(req({}))).status).toBe(400);
  });
});

describe('POST /api/logout', () => {
  it('clears the cookie and redirects to /login', async () => {
    const res = await LOGOUT(new Request('http://localhost/api/logout', { method: 'POST' }));
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toMatch(/\/login$/);
    expect(res.headers.get('set-cookie')).toContain('Max-Age=0');
  });
});
