import { describe, it, expect, vi } from 'vitest';
import { createStore, storeFromEnv, AirtableError } from '@/lib/airtable';
import type { Suggestion } from '@/lib/types';

const cfg = { token: 'pat123', baseId: 'appBASE', table: 'Suggestions' };
const json = (data: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(data), { status }));
const asFetch = (f: unknown) => f as typeof fetch;

const sug: Suggestion = {
  summary: 'Asks to meet Friday.', priority: 'High', replyNeeded: true,
  suggestedReply: 'Hi, Friday works.', keyPoints: ['Meeting', 'Friday'], risks: ['Time not stated'],
};
const row = (id: string, over: Record<string, unknown> = {}) => ({
  id: `rec_${id}`,
  fields: {
    'Message ID': id, Summary: 'Asks to meet Friday.', Priority: 'High', 'Reply needed': true,
    'Suggested reply': 'Hi, Friday works.', 'Key points': 'Meeting\nFriday', Risks: 'Time not stated', ...over,
  },
});

describe('getByMessageIds', () => {
  it('looks up rows with a bearer token and maps them to entries', async () => {
    const f = vi.fn((_u: string, _i?: RequestInit) => json({ records: [row('m1', { Handled: true })] }));
    const out = await createStore(cfg, asFetch(f)).getByMessageIds(['m1', 'm2']);
    const [url, init] = f.mock.calls[0];
    expect(url).toContain('https://api.airtable.com/v0/appBASE/Suggestions?');
    expect(decodeURIComponent(url)).toContain('OR({Message ID}="m1",{Message ID}="m2")');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer pat123');
    expect(init?.method ?? 'GET').toBe('GET');
    expect(out.get('m1')).toEqual({ suggestion: sug, handled: true });
    expect(out.has('m2')).toBe(false);
  });

  it('treats an unticked Handled checkbox (field absent) as false', async () => {
    const f = vi.fn(() => json({ records: [row('m1')] }));
    const out = await createStore(cfg, asFetch(f)).getByMessageIds(['m1']);
    expect(out.get('m1')?.handled).toBe(false);
  });

  it('makes no request for an empty id list', async () => {
    const f = vi.fn();
    expect((await createStore(cfg, asFetch(f)).getByMessageIds([])).size).toBe(0);
    expect(f).not.toHaveBeenCalled();
  });

  it('splits long id lists into several requests', async () => {
    const f = vi.fn(() => json({ records: [] }));
    await createStore(cfg, asFetch(f)).getByMessageIds(Array.from({ length: 25 }, (_, i) => `m${i}`));
    expect(f).toHaveBeenCalledTimes(3);
  });

  it('follows Airtable pagination offsets', async () => {
    const f = vi
      .fn()
      .mockImplementationOnce(() => json({ records: [row('m1')], offset: 'next1' }))
      .mockImplementationOnce(() => json({ records: [row('m2')] }));
    const out = await createStore(cfg, asFetch(f)).getByMessageIds(['m1', 'm2']);
    expect(out.size).toBe(2);
    expect(String(f.mock.calls[1][0])).toContain('offset=next1');
  });

  it('escapes quotes and backslashes so an id cannot break out of the formula', async () => {
    const f = vi.fn((_u: string) => json({ records: [] }));
    await createStore(cfg, asFetch(f)).getByMessageIds(['a"b\\c']);
    expect(decodeURIComponent(f.mock.calls[0][0])).toContain('{Message ID}="a\\"b\\\\c"');
  });

  it('ignores corrupt rows instead of failing', async () => {
    const f = vi.fn(() =>
      json({ records: [row('bad', { Priority: 'Urgent' }), row('empty', { Summary: undefined }), row('ok')] }),
    );
    const out = await createStore(cfg, asFetch(f)).getByMessageIds(['bad', 'empty', 'ok']);
    expect(out.get('ok')?.suggestion).toEqual(sug);
    expect(out.get('bad')?.suggestion).toBeNull();
    expect(out.get('empty')?.suggestion).toBeNull();
  });

  it.each([401, 429, 500])('throws AirtableError carrying status %i', async (status) => {
    const f = vi.fn(() => json({ error: 'x' }, status));
    await expect(createStore(cfg, asFetch(f)).getByMessageIds(['m1'])).rejects.toMatchObject({
      name: 'AirtableError',
      status,
    });
  });
});

const rec = (id: string) => ({
  id, subject: 'Quarterly review', fromName: 'Asha Rao', fromAddress: 'asha@client.com',
  receivedAt: '2026-12-14T09:30:00.000Z', preview: 'Can we meet Friday?', isRead: false,
  outlookLink: 'https://outlook.office365.com/owa/?ItemID=abc', suggestion: sug,
});

describe('saveEmails', () => {
  it('upserts on Message ID with every stored field and never touches Handled', async () => {
    const f = vi.fn((_u: string, _i?: RequestInit) => json({ records: [] }));
    await createStore(cfg, asFetch(f)).saveEmails([rec('m1')]);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('https://api.airtable.com/v0/appBASE/Suggestions');
    expect(init?.method).toBe('PATCH');
    const body = JSON.parse(String(init?.body));
    expect(body.performUpsert).toEqual({ fieldsToMergeOn: ['Message ID'] });
    const fields = body.records[0].fields;
    expect(fields).toMatchObject({
      'Message ID': 'm1', Subject: 'Quarterly review', 'From name': 'Asha Rao', 'From address': 'asha@client.com',
      'Received at': '2026-12-14T09:30:00.000Z', Preview: 'Can we meet Friday?', 'Is read': false,
      'Outlook link': 'https://outlook.office365.com/owa/?ItemID=abc', Summary: sug.summary, Priority: 'High',
      'Reply needed': true, 'Suggested reply': sug.suggestedReply, 'Key points': 'Meeting\nFriday', Risks: 'Time not stated',
    });
    expect(fields).not.toHaveProperty('Handled');
    expect(typeof fields['Generated at']).toBe('string');
  });

  it('sends at most 10 records per request', async () => {
    const f = vi.fn(() => json({ records: [] }));
    await createStore(cfg, asFetch(f)).saveEmails(Array.from({ length: 12 }, (_, i) => rec(`m${i}`)));
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('makes no request for an empty list', async () => {
    const f = vi.fn();
    await createStore(cfg, asFetch(f)).saveEmails([]);
    expect(f).not.toHaveBeenCalled();
  });

  it('keeps multi-line key points on one line each', async () => {
    const f = vi.fn((_u: string, _i?: RequestInit) => json({ records: [] }));
    await createStore(cfg, asFetch(f)).saveEmails([{ ...rec('m1'), suggestion: { ...sug, keyPoints: ['a\nb'] } }]);
    expect(JSON.parse(String(f.mock.calls[0][1]?.body)).records[0].fields['Key points']).toBe('a b');
  });

  it('throws AirtableError on failure', async () => {
    const f = vi.fn(() => json({}, 422));
    await expect(createStore(cfg, asFetch(f)).saveEmails([rec('m1')])).rejects.toBeInstanceOf(AirtableError);
  });
});

const stored = (id: string, over: Record<string, unknown> = {}) =>
  row(id, {
    Subject: 'Quarterly review', 'From name': 'Asha Rao', 'From address': 'asha@client.com',
    'Received at': '2026-12-14T09:30:00.000Z', Preview: 'Can we meet Friday?', 'Is read': true,
    'Outlook link': 'https://outlook.office365.com/owa/?ItemID=abc', ...over,
  });

describe('listRecent', () => {
  it('requests newest first, limited, and maps rows to emails with their suggestion', async () => {
    const f = vi.fn((_u: string, _i?: RequestInit) => json({ records: [stored('m1', { Handled: true })] }));
    const out = await createStore(cfg, asFetch(f)).listRecent(30);
    const url = decodeURIComponent(f.mock.calls[0][0]);
    expect(url).toContain('sort[0][field]=Received at');
    expect(url).toContain('sort[0][direction]=desc');
    expect(url).toContain('maxRecords=30');
    expect(out).toEqual([
      {
        email: {
          id: 'm1', subject: 'Quarterly review', fromName: 'Asha Rao', fromAddress: 'asha@client.com',
          receivedAt: '2026-12-14T09:30:00.000Z', isRead: true, bodyText: 'Can we meet Friday?',
          preview: 'Can we meet Friday?', outlookLink: 'https://outlook.office365.com/owa/?ItemID=abc',
        },
        suggestion: sug,
        handled: true,
      },
    ]);
  });

  it('skips rows that have no subject or received time (e.g. handled-only stubs)', async () => {
    const f = vi.fn(() => json({ records: [row('stub', { Handled: true }), stored('ok')] }));
    const out = await createStore(cfg, asFetch(f)).listRecent(10);
    expect(out.map((e) => e.email.id)).toEqual(['ok']);
  });

  it('keeps a row whose suggestion is corrupt, with suggestion null', async () => {
    const f = vi.fn(() => json({ records: [stored('bad', { Priority: 'Urgent' })] }));
    const [only] = await createStore(cfg, asFetch(f)).listRecent(10);
    expect(only.suggestion).toBeNull();
  });

  it('drops a stored Outlook link that is not https', async () => {
    const f = vi.fn(() => json({ records: [stored('m1', { 'Outlook link': 'javascript:alert(1)' })] }));
    const [only] = await createStore(cfg, asFetch(f)).listRecent(10);
    expect(only.email.outlookLink).toBeUndefined();
  });

  it('caps the limit at 100 and throws AirtableError on failure', async () => {
    const f = vi.fn((_u: string) => json({ records: [] }));
    await createStore(cfg, asFetch(f)).listRecent(500);
    expect(decodeURIComponent(f.mock.calls[0][0])).toContain('maxRecords=100');
    const bad = vi.fn(() => json({}, 429));
    await expect(createStore(cfg, asFetch(bad)).listRecent(10)).rejects.toMatchObject({ status: 429 });
  });
});

describe('setHandled', () => {
  it('upserts only the id and the Handled flag', async () => {
    const f = vi.fn((_u: string, _i?: RequestInit) => json({ records: [] }));
    await createStore(cfg, asFetch(f)).setHandled('m1', true);
    const body = JSON.parse(String(f.mock.calls[0][1]?.body));
    expect(body.records[0].fields).toEqual({ 'Message ID': 'm1', Handled: true });
    expect(body.performUpsert.fieldsToMergeOn).toEqual(['Message ID']);
  });
});

describe('storeFromEnv', () => {
  it('is null when the token or base id is missing', () => {
    expect(storeFromEnv({})).toBeNull();
    expect(storeFromEnv({ AIRTABLE_TOKEN: 't' })).toBeNull();
    expect(storeFromEnv({ AIRTABLE_BASE_ID: 'b' })).toBeNull();
  });
  it('defaults the table name to Suggestions', async () => {
    const f = vi.fn((_u: string) => json({ records: [] }));
    const store = storeFromEnv({ AIRTABLE_TOKEN: 't', AIRTABLE_BASE_ID: 'appX' }, asFetch(f));
    await store!.getByMessageIds(['m1']);
    expect(f.mock.calls[0][0]).toContain('/v0/appX/Suggestions?');
  });
  it('uses AIRTABLE_TABLE when set, URL-encoded', async () => {
    const f = vi.fn((_u: string) => json({ records: [] }));
    const store = storeFromEnv({ AIRTABLE_TOKEN: 't', AIRTABLE_BASE_ID: 'appX', AIRTABLE_TABLE: 'My Table' }, asFetch(f));
    await store!.getByMessageIds(['m1']);
    expect(f.mock.calls[0][0]).toContain('/v0/appX/My%20Table?');
  });
});
