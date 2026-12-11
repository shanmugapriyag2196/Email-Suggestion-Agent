import { describe, it, expect, vi } from 'vitest';
import { htmlToText, fetchRecentEmails, fetchEmailById, GraphError } from '@/lib/graph';

const msg = (over: Record<string, unknown> = {}) => ({
  id: 'm1',
  subject: 'Quarterly review',
  from: { emailAddress: { name: 'Asha Rao', address: 'asha@client.com' } },
  receivedDateTime: '2026-12-10T09:30:00Z',
  isRead: false,
  bodyPreview: 'Hi, can we meet',
  body: { contentType: 'text', content: 'Hi, can we meet on Friday?' },
  ...over,
});

const okJson = (data: unknown) =>
  Promise.resolve(new Response(JSON.stringify(data), { status: 200 }));

describe('htmlToText', () => {
  it('removes tags and style blocks and decodes entities', () => {
    const html = '<style>p{color:red}</style><p>Hello&nbsp;<b>team</b> &amp; friends</p><br>Bye';
    expect(htmlToText(html)).toBe('Hello team & friends\nBye');
  });
});

describe('fetchRecentEmails', () => {
  it('maps a Graph message to Email', async () => {
    const f = vi.fn(() => okJson({ value: [msg()] }));
    const [e] = await fetchRecentEmails('tok', 25, f as unknown as typeof fetch);
    expect(e).toEqual({
      id: 'm1',
      subject: 'Quarterly review',
      fromName: 'Asha Rao',
      fromAddress: 'asha@client.com',
      receivedAt: '2026-12-10T09:30:00Z',
      isRead: false,
      bodyText: 'Hi, can we meet on Friday?',
      preview: 'Hi, can we meet',
    });
  });

  it('converts an HTML body to text', async () => {
    const f = vi.fn(() =>
      okJson({ value: [msg({ body: { contentType: 'html', content: '<p>Hello <b>there</b></p>' } })] }),
    );
    const [e] = await fetchRecentEmails('tok', 25, f as unknown as typeof fetch);
    expect(e.bodyText).toBe('Hello there');
  });

  it('uses safe defaults for missing subject and sender', async () => {
    const f = vi.fn(() => okJson({ value: [msg({ subject: '', from: undefined })] }));
    const [e] = await fetchRecentEmails('tok', 25, f as unknown as typeof fetch);
    expect(e.subject).toBe('(no subject)');
    expect(e.fromName).toBe('Unknown sender');
  });

  it('makes a read-only GET with bearer token, newest first', async () => {
    const f = vi.fn((_url: string, _init?: RequestInit) => okJson({ value: [] }));
    await fetchRecentEmails('tok', 10, f as unknown as typeof fetch);
    const [url, init] = f.mock.calls[0];
    expect(url).toContain('https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages');
    expect(url).toContain('%24top=10');
    expect(decodeURIComponent(url)).toContain('$orderby=receivedDateTime desc');
    expect(init?.method ?? 'GET').toBe('GET');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it.each([401, 429])('throws GraphError carrying status %i', async (status) => {
    const f = vi.fn(() => Promise.resolve(new Response('{}', { status })));
    await expect(fetchRecentEmails('tok', 25, f as unknown as typeof fetch)).rejects.toMatchObject({
      name: 'GraphError',
      status,
    });
    await expect(fetchRecentEmails('tok', 25, f as unknown as typeof fetch)).rejects.toBeInstanceOf(GraphError);
  });
});

describe('fetchEmailById', () => {
  it('returns the mapped email', async () => {
    const f = vi.fn(() => okJson(msg()));
    const e = await fetchEmailById('tok', 'm1', f as unknown as typeof fetch);
    expect(e?.id).toBe('m1');
  });
  it('returns null on 404', async () => {
    const f = vi.fn(() => Promise.resolve(new Response('{}', { status: 404 })));
    expect(await fetchEmailById('tok', 'nope', f as unknown as typeof fetch)).toBeNull();
  });
  it('encodes the id in the URL', async () => {
    const f = vi.fn((_u: string, _i?: RequestInit) => okJson(msg()));
    await fetchEmailById('tok', 'a/b+c=', f as unknown as typeof fetch);
    expect(f.mock.calls[0][0]).toContain('/me/messages/a%2Fb%2Bc%3D');
  });
});

describe('htmlToText hardening', () => {
  it('does not throw on an out-of-range numeric entity', () => {
    expect(() => htmlToText('<p>a &#99999999; b</p>')).not.toThrow();
    expect(htmlToText('<p>a &#99999999; b</p>')).toContain('a');
  });
  it('stays fast on a huge body of unclosed <style tags', () => {
    const start = Date.now();
    htmlToText('<style '.repeat(60_000));
    expect(Date.now() - start).toBeLessThan(500);
  });
  it('caps the body text returned for an email', async () => {
    const big = 'x'.repeat(200_000);
    const f = vi.fn(() => okJson({ value: [msg({ body: { contentType: 'text', content: big } })] }));
    const [e] = await fetchRecentEmails('tok', 25, f as unknown as typeof fetch);
    expect(e.bodyText.length).toBeLessThanOrEqual(20_000);
  });
});
