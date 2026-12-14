import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/airtable', async (orig) => ({
  ...(await orig<typeof import('@/lib/airtable')>()),
  storeFromEnv: vi.fn(),
}));

import { storeFromEnv, AirtableError, type Store } from '@/lib/airtable';
import { POST as INGEST } from '@/app/api/ingest/route';
import { POST as CHECK } from '@/app/api/ingest/check/route';

const TOKEN = 'ingest-token-with-enough-length';
const suggestion = {
  summary: 'Asks to meet Friday.', priority: 'High', replyNeeded: true,
  suggestedReply: 'Hi, Friday works.', keyPoints: ['Meeting'], risks: ['Time not stated'],
};
const email = (id = 'm1', over: Record<string, unknown> = {}) => ({
  id, subject: 'Quarterly review', fromName: 'Asha Rao', fromAddress: 'asha@client.com',
  receivedAt: '2026-12-14T09:30:00Z', preview: 'Can we meet Friday?', isRead: false,
  outlookLink: 'https://outlook.office365.com/owa/?ItemID=abc', suggestion, ...over,
});
const post = (url: string, body: unknown, token: string | null = TOKEN) =>
  new Request(`http://localhost${url}`, {
    method: 'POST',
    headers: token === null ? {} : { Authorization: `Bearer ${token}` },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
const makeStore = (over: Partial<Store> = {}): Store => ({
  getByMessageIds: vi.fn().mockResolvedValue(new Map()),
  saveEmails: vi.fn().mockResolvedValue(undefined),
  listRecent: vi.fn().mockResolvedValue([]),
  setHandled: vi.fn().mockResolvedValue(undefined),
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  process.env.INGEST_TOKEN = TOKEN;
  vi.mocked(storeFromEnv).mockReturnValue(makeStore());
});

describe.each([
  ['ingest', INGEST, '/api/ingest', { emails: [email()] }],
  ['check', CHECK, '/api/ingest/check', { ids: ['m1'] }],
] as const)('auth on %s', (_n, handler, url, body) => {
  it('rejects a missing or wrong token and stores nothing', async () => {
    const store = makeStore();
    vi.mocked(storeFromEnv).mockReturnValue(store);
    expect((await handler(post(url, body, null))).status).toBe(401);
    expect((await handler(post(url, body, 'wrong-token'))).status).toBe(401);
    expect(store.saveEmails).not.toHaveBeenCalled();
    expect(store.getByMessageIds).not.toHaveBeenCalled();
  });
  it('is locked when INGEST_TOKEN is not configured', async () => {
    delete process.env.INGEST_TOKEN;
    expect((await handler(post(url, body, 'anything'))).status).toBe(503);
  });
  it('returns 503 when Airtable is not configured', async () => {
    vi.mocked(storeFromEnv).mockReturnValue(null);
    expect((await handler(post(url, body))).status).toBe(503);
  });
});

describe('POST /api/ingest/check', () => {
  it('returns the ids that already have a stored suggestion', async () => {
    vi.mocked(storeFromEnv).mockReturnValue(
      makeStore({
        getByMessageIds: vi.fn().mockResolvedValue(
          new Map([
            ['m1', { suggestion: suggestion as never, handled: false }],
            ['m2', { suggestion: null, handled: true }],
          ]),
        ),
      }),
    );
    const res = await CHECK(post('/api/ingest/check', { ids: ['m1', 'm2', 'm3'] }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ known: ['m1'] });
  });
  it('validates the body and caps the id list at 50', async () => {
    expect((await CHECK(post('/api/ingest/check', { ids: 'nope' }))).status).toBe(400);
    expect((await CHECK(post('/api/ingest/check', 'not json'))).status).toBe(400);
    const many = Array.from({ length: 51 }, (_, i) => `m${i}`);
    expect((await CHECK(post('/api/ingest/check', { ids: many }))).status).toBe(400);
  });
  it('returns 503 when Airtable fails', async () => {
    vi.mocked(storeFromEnv).mockReturnValue(makeStore({ getByMessageIds: vi.fn().mockRejectedValue(new AirtableError(500)) }));
    expect((await CHECK(post('/api/ingest/check', { ids: ['m1'] }))).status).toBe(503);
  });
});

describe('POST /api/ingest', () => {
  it('stores valid emails and reports the count', async () => {
    const store = makeStore();
    vi.mocked(storeFromEnv).mockReturnValue(store);
    const res = await INGEST(post('/api/ingest', { emails: [email('m1'), email('m2')] }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ saved: 2 });
    const saved = vi.mocked(store.saveEmails).mock.calls[0][0];
    expect(saved.map((r) => r.id)).toEqual(['m1', 'm2']);
    expect(saved[0].receivedAt).toBe('2026-12-14T09:30:00.000Z');
  });
  it('keeps only the last copy when an id repeats in one batch', async () => {
    const store = makeStore();
    vi.mocked(storeFromEnv).mockReturnValue(store);
    const res = await INGEST(post('/api/ingest', { emails: [email('m1', { subject: 'old' }), email('m2'), email('m1', { subject: 'new' })] }));
    expect(await res.json()).toEqual({ saved: 2 });
    const saved = vi.mocked(store.saveEmails).mock.calls[0][0];
    expect(saved.map((r) => [r.id, r.subject])).toEqual([['m2', 'Quarterly review'], ['m1', 'new']]);
  });
  it('rejects an empty summary', async () => {
    const store = makeStore();
    vi.mocked(storeFromEnv).mockReturnValue(store);
    const res = await INGEST(post('/api/ingest', { emails: [email('m1', { suggestion: { ...suggestion, summary: '' } })] }));
    expect(res.status).toBe(400);
  });
  it('truncates an over-long preview to 1000 characters', async () => {
    const store = makeStore();
    vi.mocked(storeFromEnv).mockReturnValue(store);
    await INGEST(post('/api/ingest', { emails: [email('m1', { preview: 'x'.repeat(5000) })] }));
    expect(vi.mocked(store.saveEmails).mock.calls[0][0][0].preview).toHaveLength(1000);
  });
  it.each([
    ['not json', 'not json'],
    ['no emails array', {}],
    ['empty batch', { emails: [] }],
    ['more than 25 emails', { emails: Array.from({ length: 26 }, (_, i) => email(`m${i}`)) }],
    ['unknown priority', { emails: [email('m1', { suggestion: { ...suggestion, priority: 'Urgent' } })] }],
    ['empty id', { emails: [email('')] }],
    ['unparseable date', { emails: [email('m1', { receivedAt: 'yesterday-ish' })] }],
    ['huge suggested reply', { emails: [email('m1', { suggestion: { ...suggestion, suggestedReply: 'x'.repeat(10_001) } })] }],
    ['non-https link', { emails: [email('m1', { outlookLink: 'javascript:alert(1)' })] }],
  ])('rejects %s with 400 and stores nothing', async (_n, body) => {
    const store = makeStore();
    vi.mocked(storeFromEnv).mockReturnValue(store);
    expect((await INGEST(post('/api/ingest', body))).status).toBe(400);
    expect(store.saveEmails).not.toHaveBeenCalled();
  });
  it('returns 503 and logs the status only when Airtable fails', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(storeFromEnv).mockReturnValue(makeStore({ saveEmails: vi.fn().mockRejectedValue(new AirtableError(422)) }));
    const res = await INGEST(post('/api/ingest', { emails: [email('secret-id-123')] }));
    expect(res.status).toBe(503);
    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).toContain('422');
    expect(logged).not.toContain('secret-id-123');
    spy.mockRestore();
  });
});
