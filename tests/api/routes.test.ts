import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/server-session', () => ({ hasValidSession: vi.fn() }));
vi.mock('@/lib/airtable', async (orig) => ({
  ...(await orig<typeof import('@/lib/airtable')>()),
  storeFromEnv: vi.fn(),
}));

import { hasValidSession } from '@/lib/server-session';
import { storeFromEnv, AirtableError, type Store, type StoredEmail } from '@/lib/airtable';
import { GET } from '@/app/api/emails/route';
import { POST as HANDLED } from '@/app/api/handled/route';

const suggestion = {
  summary: 's', priority: 'Low' as const, replyNeeded: false, suggestedReply: 'No reply needed.', keyPoints: [], risks: [],
};
const item = (id: string, over: Partial<StoredEmail> = {}): StoredEmail => ({
  email: {
    id, subject: id, fromName: 'A', fromAddress: 'a@x.com', receivedAt: '2026-12-14T09:00:00Z',
    isRead: false, bodyText: 'p', preview: 'p',
  },
  suggestion, handled: false, ...over,
});
const makeStore = (over: Partial<Store> = {}): Store => ({
  getByMessageIds: vi.fn().mockResolvedValue(new Map()),
  saveEmails: vi.fn().mockResolvedValue(undefined),
  listRecent: vi.fn().mockResolvedValue([]),
  setHandled: vi.fn().mockResolvedValue(undefined),
  ...over,
});
const handledPost = (body: unknown) =>
  new Request('http://localhost/api/handled', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(hasValidSession).mockResolvedValue(true);
  vi.mocked(storeFromEnv).mockReturnValue(null);
});

describe('GET /api/emails', () => {
  it('returns 401 without a session and never reads Airtable', async () => {
    vi.mocked(hasValidSession).mockResolvedValue(false);
    const store = makeStore();
    vi.mocked(storeFromEnv).mockReturnValue(store);
    const res = await GET();
    expect(res.status).toBe(401);
    expect(store.listRecent).not.toHaveBeenCalled();
  });
  it('reports storage off when Airtable is not configured', async () => {
    const res = await GET();
    expect(await res.json()).toEqual({ emails: [], suggestions: {}, handled: [], storage: 'off' });
  });
  it('returns emails, their suggestions and handled ids from Airtable', async () => {
    const a = item('a');
    const b = item('b', { suggestion: null, handled: true });
    const store = makeStore({ listRecent: vi.fn().mockResolvedValue([a, b]) });
    vi.mocked(storeFromEnv).mockReturnValue(store);
    const body = await (await GET()).json();
    expect(store.listRecent).toHaveBeenCalledWith(50);
    expect(body).toEqual({
      emails: [a.email, b.email], suggestions: { a: suggestion }, handled: ['b'], storage: 'ok',
    });
  });
  it('shows an empty inbox, not an error, when the table is empty', async () => {
    vi.mocked(storeFromEnv).mockReturnValue(makeStore());
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ emails: [], suggestions: {}, handled: [], storage: 'ok' });
  });
  it('degrades to storage unavailable and logs the status only', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(storeFromEnv).mockReturnValue(makeStore({ listRecent: vi.fn().mockRejectedValue(new AirtableError(429)) }));
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ emails: [], suggestions: {}, handled: [], storage: 'unavailable' });
    expect(JSON.stringify(spy.mock.calls)).toContain('429');
    spy.mockRestore();
  });
});

describe('POST /api/handled', () => {
  it('requires a session', async () => {
    vi.mocked(hasValidSession).mockResolvedValue(false);
    expect((await HANDLED(handledPost({ id: 'm1', handled: true }))).status).toBe(401);
  });
  it('validates the body', async () => {
    vi.mocked(storeFromEnv).mockReturnValue(makeStore());
    expect((await HANDLED(handledPost({ id: 'm1' }))).status).toBe(400);
    expect((await HANDLED(handledPost({ handled: true }))).status).toBe(400);
    expect((await HANDLED(handledPost('nope'))).status).toBe(400);
    expect((await HANDLED(handledPost({ id: 'x'.repeat(513), handled: true }))).status).toBe(400);
  });
  it('saves the flag', async () => {
    const store = makeStore();
    vi.mocked(storeFromEnv).mockReturnValue(store);
    const res = await HANDLED(handledPost({ id: 'm1', handled: true }));
    expect(await res.json()).toEqual({ ok: true });
    expect(store.setHandled).toHaveBeenCalledWith('m1', true);
  });
  it('returns 503 when Airtable is not configured, and logs failures by status only', async () => {
    expect((await HANDLED(handledPost({ id: 'm1', handled: true }))).status).toBe(503);
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(storeFromEnv).mockReturnValue(makeStore({ setHandled: vi.fn().mockRejectedValue(new AirtableError(422)) }));
    const res = await HANDLED(handledPost({ id: 'secret-message-id', handled: true }));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'storage_unavailable' });
    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).toContain('422');
    expect(logged).not.toContain('secret-message-id');
    spy.mockRestore();
  });
});
