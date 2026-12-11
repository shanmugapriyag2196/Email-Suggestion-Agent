import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/auth', () => ({ getAccessToken: vi.fn() }));
vi.mock('@/lib/graph', async (orig) => ({
  ...(await orig<typeof import('@/lib/graph')>()),
  fetchRecentEmails: vi.fn(),
  fetchEmailById: vi.fn(),
}));
vi.mock('@/lib/suggest', () => ({ generateSuggestion: vi.fn() }));

import { getAccessToken } from '@/auth';
import { fetchRecentEmails, fetchEmailById, GraphError } from '@/lib/graph';
import { generateSuggestion } from '@/lib/suggest';
import { GET } from '@/app/api/emails/route';
import { POST } from '@/app/api/suggest/route';
import type { Email, Suggestion } from '@/lib/types';

const email: Email = {
  id: 'm1', subject: 'Hi', fromName: 'A', fromAddress: 'a@x.com',
  receivedAt: '2026-12-10T09:00:00Z', isRead: false, bodyText: 'real body from Graph', preview: 'p',
};
const suggestion: Suggestion = {
  summary: 's', priority: 'Low', replyNeeded: false, suggestedReply: 'No reply needed.', keyPoints: [], risks: [],
};
const post = (body: unknown) =>
  new Request('http://localhost/api/suggest', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAccessToken).mockResolvedValue({ token: 'tok' });
});

describe('GET /api/emails', () => {
  it('returns 401 unauthenticated and never calls Graph when signed out', async () => {
    vi.mocked(getAccessToken).mockResolvedValue({ error: 'unauthenticated' });
    const res = await GET();
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'unauthenticated' });
    expect(fetchRecentEmails).not.toHaveBeenCalled();
  });
  it('returns 401 session_expired when the token cannot be refreshed', async () => {
    vi.mocked(getAccessToken).mockResolvedValue({ error: 'session_expired' });
    const res = await GET();
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'session_expired' });
  });
  it('returns the emails', async () => {
    vi.mocked(fetchRecentEmails).mockResolvedValue([email]);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ emails: [email] });
  });
  it('maps Graph 429 to 429 rate_limited', async () => {
    vi.mocked(fetchRecentEmails).mockRejectedValue(new GraphError(429));
    const res = await GET();
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: 'rate_limited' });
  });
  it('maps Graph 401 to session_expired', async () => {
    vi.mocked(fetchRecentEmails).mockRejectedValue(new GraphError(401));
    const res = await GET();
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'session_expired' });
  });
  it('maps other failures to 502', async () => {
    vi.mocked(fetchRecentEmails).mockRejectedValue(new Error('boom'));
    expect((await GET()).status).toBe(502);
  });
});

describe('POST /api/suggest', () => {
  it('returns 401 when signed out', async () => {
    vi.mocked(getAccessToken).mockResolvedValue({ error: 'unauthenticated' });
    expect((await POST(post({ id: 'm1' }))).status).toBe(401);
    expect(fetchEmailById).not.toHaveBeenCalled();
  });
  it('rejects a body without an id', async () => {
    expect((await POST(post({}))).status).toBe(400);
    expect((await POST(post('not json'))).status).toBe(400);
  });
  it('returns 404 when the email does not exist', async () => {
    vi.mocked(fetchEmailById).mockResolvedValue(null);
    const res = await POST(post({ id: 'nope' }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });
  it('uses the email text fetched from Graph, never text sent by the browser', async () => {
    vi.mocked(fetchEmailById).mockResolvedValue(email);
    vi.mocked(generateSuggestion).mockResolvedValue(suggestion);
    const res = await POST(post({ id: 'm1', bodyText: 'forged by browser' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ suggestion });
    expect(generateSuggestion).toHaveBeenCalledWith(email);
  });
  it('returns 502 suggestion_failed when the model output is invalid', async () => {
    vi.mocked(fetchEmailById).mockResolvedValue(email);
    vi.mocked(generateSuggestion).mockRejectedValue(new Error('bad json'));
    const res = await POST(post({ id: 'm1' }));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'suggestion_failed' });
  });
});
