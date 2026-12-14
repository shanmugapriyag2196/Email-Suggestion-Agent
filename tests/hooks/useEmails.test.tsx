import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useEmails } from '@/hooks/useEmails';
import type { Email, Suggestion } from '@/lib/types';

const mk = (id: string): Email => ({
  id, subject: id, fromName: id, fromAddress: `${id}@x.com`, receivedAt: '2026-12-10T09:00:00Z',
  isRead: false, bodyText: '', preview: '',
});
const sug: Suggestion = { summary: 's', priority: 'Low', replyNeeded: false, suggestedReply: 'r', keyPoints: [], risks: [] };
const resp = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });
const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
};

afterEach(() => vi.unstubAllGlobals());

describe('useEmails', () => {
  it('keeps the previous emails, suggestions and handled flags while Airtable is unavailable', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(resp({ emails: [mk('a')], suggestions: { a: sug }, handled: ['a'], storage: 'ok' }))
      .mockResolvedValueOnce(resp({ emails: [mk('a'), mk('b')], suggestions: {}, handled: [], storage: 'unavailable' }));
    vi.stubGlobal('fetch', f);
    const { result } = renderHook(() => useEmails(1_000_000));
    await waitFor(() => expect(result.current.status).toBe('ok'));
    await act(async () => { await result.current.refresh(); });
    expect(result.current.emails.map((e) => e.id)).toEqual(['a']);
    expect(result.current.suggestions).toEqual({ a: sug });
    expect(result.current.handled).toEqual(['a']);
    expect(result.current.storage).toBe('unavailable');
  });

  it('ignores a slow older response that arrives after a newer one', async () => {
    const d1 = deferred<Response>();
    const d2 = deferred<Response>();
    vi.stubGlobal('fetch', vi.fn().mockReturnValueOnce(d1.promise).mockReturnValueOnce(d2.promise));
    const { result } = renderHook(() => useEmails(1_000_000));
    let second!: Promise<void>;
    act(() => { second = result.current.refresh(); });
    await act(async () => { d2.resolve(resp({ emails: [mk('new')], suggestions: {}, handled: [], storage: 'ok' })); await second; });
    await act(async () => { d1.resolve(resp({ emails: [mk('old')], suggestions: {}, handled: [], storage: 'ok' })); await Promise.resolve(); });
    await waitFor(() => expect(result.current.emails.map((e) => e.id)).toEqual(['new']));
  });
});
