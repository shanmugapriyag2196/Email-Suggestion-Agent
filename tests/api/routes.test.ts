import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/auth', () => ({ getAccessToken: vi.fn() }));
vi.mock('@/lib/graph', async (orig) => ({
  ...(await orig<typeof import('@/lib/graph')>()),
  fetchRecentEmails: vi.fn(),
  fetchEmailById: vi.fn(),
}));
vi.mock('@/lib/suggest', () => ({ generateSuggestion: vi.fn() }));
vi.mock('@/lib/airtable', async (orig) => ({
  ...(await orig<typeof import('@/lib/airtable')>()),
  storeFromEnv: vi.fn(),
}));

import { getAccessToken } from '@/auth';
import { fetchRecentEmails, fetchEmailById, GraphError } from '@/lib/graph';
import { generateSuggestion } from '@/lib/suggest';
import { storeFromEnv, AirtableError, type Store } from '@/lib/airtable';
import { GET } from '@/app/api/emails/route';
import { POST } from '@/app/api/suggest/route';
import { POST as HANDLED } from '@/app/api/handled/route';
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

const makeStore = (over: Partial<Store> = {}): Store => ({
  getByMessageIds: vi.fn().mockResolvedValue(new Map()),
  saveSuggestion: vi.fn().mockResolvedValue(undefined),
  setHandled: vi.fn().mockResolvedValue(undefined),
  ...over,
});
const handledPost = (body: unknown) =>
  new Request('http://localhost/api/handled', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAccessToken).mockResolvedValue({ token: 'tok' });
  vi.mocked(storeFromEnv).mockReturnValue(null);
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
  it('returns the emails with storage off when Airtable is not configured', async () => {
    vi.mocked(fetchRecentEmails).mockResolvedValue([email]);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ emails: [email], suggestions: {}, handled: [], storage: 'off' });
  });
  it('merges stored suggestions and handled flags into the response', async () => {
    vi.mocked(fetchRecentEmails).mockResolvedValue([email]);
    const store = makeStore({
      getByMessageIds: vi.fn().mockResolvedValue(
        new Map([
          ['m1', { suggestion, handled: true }],
          ['m2', { suggestion: null, handled: false }],
        ]),
      ),
    });
    vi.mocked(storeFromEnv).mockReturnValue(store);
    const body = await (await GET()).json();
    expect(store.getByMessageIds).toHaveBeenCalledWith(['m1']);
    expect(body).toEqual({ emails: [email], suggestions: { m1: suggestion }, handled: ['m1'], storage: 'ok' });
  });
  it('still returns emails when Airtable fails', async () => {
    vi.mocked(fetchRecentEmails).mockResolvedValue([email]);
    vi.mocked(storeFromEnv).mockReturnValue(
      makeStore({ getByMessageIds: vi.fn().mockRejectedValue(new AirtableError(429)) }),
    );
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ emails: [email], suggestions: {}, handled: [], storage: 'unavailable' });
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
    expect(await res.json()).toEqual({ suggestion, saved: false });
    expect(generateSuggestion).toHaveBeenCalledWith(email);
  });
  it('returns a stored suggestion without calling Graph or Claude', async () => {
    const store = makeStore({ getByMessageIds: vi.fn().mockResolvedValue(new Map([['m1', { suggestion, handled: false }]])) });
    vi.mocked(storeFromEnv).mockReturnValue(store);
    const res = await POST(post({ id: 'm1' }));
    expect(await res.json()).toEqual({ suggestion, saved: true });
    expect(generateSuggestion).not.toHaveBeenCalled();
    expect(fetchEmailById).not.toHaveBeenCalled();
  });
  it('generates and saves when nothing is stored', async () => {
    const store = makeStore();
    vi.mocked(storeFromEnv).mockReturnValue(store);
    vi.mocked(fetchEmailById).mockResolvedValue(email);
    vi.mocked(generateSuggestion).mockResolvedValue(suggestion);
    const res = await POST(post({ id: 'm1' }));
    expect(await res.json()).toEqual({ suggestion, saved: true });
    expect(store.saveSuggestion).toHaveBeenCalledWith('m1', suggestion);
  });
  it('regenerate calls Claude again even when one is stored, and overwrites it', async () => {
    const store = makeStore({ getByMessageIds: vi.fn().mockResolvedValue(new Map([['m1', { suggestion, handled: false }]])) });
    vi.mocked(storeFromEnv).mockReturnValue(store);
    vi.mocked(fetchEmailById).mockResolvedValue(email);
    const fresh = { ...suggestion, summary: 'new' };
    vi.mocked(generateSuggestion).mockResolvedValue(fresh);
    const res = await POST(post({ id: 'm1', regenerate: true }));
    expect(await res.json()).toEqual({ suggestion: fresh, saved: true });
    expect(generateSuggestion).toHaveBeenCalledTimes(1);
    expect(store.saveSuggestion).toHaveBeenCalledWith('m1', fresh);
  });
  it('still returns the suggestion, saved:false, when saving fails', async () => {
    vi.mocked(storeFromEnv).mockReturnValue(makeStore({ saveSuggestion: vi.fn().mockRejectedValue(new AirtableError(500)) }));
    vi.mocked(fetchEmailById).mockResolvedValue(email);
    vi.mocked(generateSuggestion).mockResolvedValue(suggestion);
    const res = await POST(post({ id: 'm1' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ suggestion, saved: false });
  });
  it('falls back to generating when the stored lookup fails', async () => {
    vi.mocked(storeFromEnv).mockReturnValue(makeStore({ getByMessageIds: vi.fn().mockRejectedValue(new AirtableError(401)) }));
    vi.mocked(fetchEmailById).mockResolvedValue(email);
    vi.mocked(generateSuggestion).mockResolvedValue(suggestion);
    expect((await POST(post({ id: 'm1' }))).status).toBe(200);
  });
  it('returns 502 suggestion_failed when the model output is invalid', async () => {
    vi.mocked(fetchEmailById).mockResolvedValue(email);
    vi.mocked(generateSuggestion).mockRejectedValue(new Error('bad json'));
    const res = await POST(post({ id: 'm1' }));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'suggestion_failed' });
  });
});

describe('POST /api/handled', () => {
  it('requires sign-in', async () => {
    vi.mocked(getAccessToken).mockResolvedValue({ error: 'unauthenticated' });
    expect((await HANDLED(handledPost({ id: 'm1', handled: true }))).status).toBe(401);
  });
  it('validates the body', async () => {
    vi.mocked(storeFromEnv).mockReturnValue(makeStore());
    expect((await HANDLED(handledPost({ id: 'm1' }))).status).toBe(400);
    expect((await HANDLED(handledPost({ handled: true }))).status).toBe(400);
    expect((await HANDLED(handledPost('nope'))).status).toBe(400);
  });
  it('saves the flag', async () => {
    const store = makeStore();
    vi.mocked(storeFromEnv).mockReturnValue(store);
    const res = await HANDLED(handledPost({ id: 'm1', handled: true }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(store.setHandled).toHaveBeenCalledWith('m1', true);
  });
  it('returns 503 when Airtable is not configured or fails', async () => {
    expect((await HANDLED(handledPost({ id: 'm1', handled: true }))).status).toBe(503);
    vi.mocked(storeFromEnv).mockReturnValue(makeStore({ setHandled: vi.fn().mockRejectedValue(new AirtableError(500)) }));
    const res = await HANDLED(handledPost({ id: 'm1', handled: true }));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'storage_unavailable' });
  });
});

describe('Airtable failures are logged by status only', () => {
  it('logs the status and never the message id', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(storeFromEnv).mockReturnValue(
      makeStore({ setHandled: vi.fn().mockRejectedValue(new AirtableError(422)) }),
    );
    await HANDLED(handledPost({ id: 'secret-message-id', handled: true }));
    expect(spy).toHaveBeenCalled();
    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).toContain('422');
    expect(logged).toContain('airtable');
    expect(logged).not.toContain('secret-message-id');
    spy.mockRestore();
  });
  it('logs a failed lookup and a failed save too', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(storeFromEnv).mockReturnValue(
      makeStore({
        getByMessageIds: vi.fn().mockRejectedValue(new AirtableError(403)),
        saveSuggestion: vi.fn().mockRejectedValue(new AirtableError(422)),
      }),
    );
    vi.mocked(fetchRecentEmails).mockResolvedValue([email]);
    vi.mocked(fetchEmailById).mockResolvedValue(email);
    vi.mocked(generateSuggestion).mockResolvedValue(suggestion);
    await GET();
    await POST(post({ id: 'm1' }));
    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).toContain('403');
    expect(logged).toContain('422');
    spy.mockRestore();
  });
});

