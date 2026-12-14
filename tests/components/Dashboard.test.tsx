import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Dashboard } from '@/components/Dashboard';
import type { Email, Suggestion } from '@/lib/types';

const mkEmail = (id: string, subject: string, fromName: string): Email => ({
  id, subject, fromName, fromAddress: `${fromName.toLowerCase().replace(' ', '.')}@client.com`,
  receivedAt: '2026-12-10T09:30:00Z', isRead: false, bodyText: `Body of ${subject}`, preview: 'p',
});
const emails = [mkEmail('m1', 'Quarterly review', 'Asha Rao'), mkEmail('m2', 'Invoice question', 'Ben Cole')];
const suggestion: Suggestion = {
  summary: 'Asks to meet Friday.', priority: 'High', replyNeeded: true,
  suggestedReply: 'Hi, Friday works in principle.', keyPoints: ['Meeting request'], risks: ['Time not stated'],
};

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });

const payload = (over: Record<string, unknown> = {}) => ({
  emails, suggestions: {}, handled: [], storage: 'ok', ...over,
});

function stubFetch(
  opts: { emails?: () => Response | Promise<Response>; suggest?: () => Response; handled?: () => Response } = {},
) {
  const f = vi.fn(async (url: string, _init?: RequestInit) => {
    if (url.startsWith('/api/emails')) return opts.emails ? opts.emails() : json(payload());
    if (url.startsWith('/api/suggest')) return opts.suggest ? opts.suggest() : json({ suggestion, saved: true });
    if (url.startsWith('/api/handled')) return opts.handled ? opts.handled() : json({ ok: true });
    throw new Error(`unexpected ${url}`);
  });
  vi.stubGlobal('fetch', f);
  return f;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Dashboard', () => {
  it('shows a loading state first', () => {
    stubFetch({ emails: () => new Promise<Response>(() => {}) });
    render(<Dashboard userEmail="me@x.com" />);
    expect(screen.getByText(/loading emails/i)).toBeInTheDocument();
  });

  it('shows a friendly empty state', async () => {
    stubFetch({ emails: () => json(payload({ emails: [] })) });
    render(<Dashboard userEmail="me@x.com" />);
    expect(await screen.findByText(/no emails in your inbox yet/i)).toBeInTheDocument();
  });

  it('lists emails with sender, subject and a priority badge once suggested', async () => {
    stubFetch();
    render(<Dashboard userEmail="me@x.com" />);
    const list = await screen.findByRole('list', { name: /inbox/i });
    expect(within(list).getByText('Quarterly review')).toBeInTheDocument();
    expect(within(list).getByText('Asha Rao')).toBeInTheDocument();
    expect(within(list).getByText('Invoice question')).toBeInTheDocument();
    await waitFor(() => expect(within(list).getAllByText('High').length).toBeGreaterThan(0));
  });

  it('shows the selected email and its suggestion panel with actions', async () => {
    const user = userEvent.setup();
    stubFetch();
    render(<Dashboard userEmail="me@x.com" />);
    const list = await screen.findByRole('list', { name: /inbox/i });
    await user.click(within(list).getByText('Invoice question'));
    expect(await screen.findByRole('heading', { name: 'Invoice question' })).toBeInTheDocument();
    expect(screen.getByText('Body of Invoice question')).toBeInTheDocument();
    expect(await screen.findByText('Asks to meet Friday.')).toBeInTheDocument();
    expect(screen.getByText('Hi, Friday works in principle.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /copy reply/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /regenerate/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /mark handled/i })).toBeInTheDocument();
  });

  it('copies the suggested reply', async () => {
    const user = userEvent.setup();
    stubFetch();
    render(<Dashboard userEmail="me@x.com" />);
    await user.click(await screen.findByRole('button', { name: /copy reply/i }));
    expect(await navigator.clipboard.readText()).toBe('Hi, Friday works in principle.');
    expect(await screen.findByRole('button', { name: /copied/i })).toBeInTheDocument();
  });

  it('moves an email to Handled when marked handled', async () => {
    const user = userEvent.setup();
    stubFetch();
    render(<Dashboard userEmail="me@x.com" />);
    await user.click(await screen.findByRole('button', { name: /mark handled/i }));
    await user.click(screen.getByRole('button', { name: 'Handled' }));
    const list = screen.getByRole('list', { name: /inbox/i });
    expect(within(list).getByText('Quarterly review')).toBeInTheDocument();
    expect(within(list).queryByText('Invoice question')).not.toBeInTheDocument();
  });

  it('asks the owner to sign in again when the session has expired', async () => {
    stubFetch({ emails: () => json({ error: 'session_expired' }, 401) });
    render(<Dashboard userEmail="me@x.com" />);
    const link = await screen.findByRole('link', { name: /sign in again/i });
    expect(link).toHaveAttribute('href', expect.stringContaining('/api/auth/signin'));
  });

  it('shows a retry state when a suggestion fails', async () => {
    stubFetch({ suggest: () => json({ error: 'suggestion_failed' }, 502) });
    render(<Dashboard userEmail="me@x.com" />);
    expect(await screen.findByText(/suggestion failed/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
  });

  it('keeps showing emails and a notice when a refresh fails', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let calls = 0;
    stubFetch({ emails: () => (++calls === 1 ? json(payload()) : json({ error: 'rate_limited' }, 429)) });
    render(<Dashboard userEmail="me@x.com" />);
    const list = await screen.findByRole('list', { name: /inbox/i });
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(await screen.findByText(/retrying/i)).toBeInTheDocument();
    expect(within(list).getByText('Quarterly review')).toBeInTheDocument();
  });

  it('checks for new mail every 60 seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const f = stubFetch();
    render(<Dashboard userEmail="me@x.com" />);
    await screen.findByRole('list', { name: /inbox/i });
    const count = () => f.mock.calls.filter(([u]) => String(u).startsWith('/api/emails')).length;
    expect(count()).toBe(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(count()).toBe(2);
  });

  const suggestCalls = (f: ReturnType<typeof stubFetch>) =>
    f.mock.calls.filter(([u]) => String(u).startsWith('/api/suggest'));

  it('shows stored suggestions without asking Claude again', async () => {
    const f = stubFetch({
      emails: () => json(payload({ suggestions: { m1: suggestion, m2: { ...suggestion, priority: 'Low' } } })),
    });
    render(<Dashboard userEmail="me@x.com" />);
    expect(await screen.findByText('Asks to meet Friday.')).toBeInTheDocument();
    const list = screen.getByRole('list', { name: /inbox/i });
    expect(within(list).getByText('Low')).toBeInTheDocument();
    expect(suggestCalls(f)).toHaveLength(0);
  });

  it('asks the server to regenerate when Regenerate is clicked', async () => {
    const user = userEvent.setup();
    const f = stubFetch({ emails: () => json(payload({ suggestions: { m1: suggestion, m2: suggestion } })) });
    render(<Dashboard userEmail="me@x.com" />);
    await user.click(await screen.findByRole('button', { name: /regenerate/i }));
    await waitFor(() => expect(suggestCalls(f)).toHaveLength(1));
    expect(JSON.parse(String(suggestCalls(f)[0][1]?.body))).toEqual({ id: 'm1', regenerate: true });
  });

  it('saves handled status through the server', async () => {
    const user = userEvent.setup();
    const f = stubFetch();
    render(<Dashboard userEmail="me@x.com" />);
    await user.click(await screen.findByRole('button', { name: /mark handled/i }));
    await waitFor(() => {
      const call = f.mock.calls.find(([u]) => String(u).startsWith('/api/handled'));
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ id: 'm1', handled: true });
    });
  });

  it('shows emails that the server reports as handled under Handled', async () => {
    const user = userEvent.setup();
    stubFetch({ emails: () => json(payload({ handled: ['m2'], suggestions: { m1: suggestion, m2: suggestion } })) });
    render(<Dashboard userEmail="me@x.com" />);
    await screen.findByRole('list', { name: /inbox/i });
    await user.click(screen.getByRole('button', { name: 'Handled' }));
    const list = screen.getByRole('list', { name: /inbox/i });
    expect(within(list).getByText('Invoice question')).toBeInTheDocument();
    expect(within(list).queryByText('Quarterly review')).not.toBeInTheDocument();
  });

  it('warns when Airtable is not configured', async () => {
    stubFetch({ emails: () => json(payload({ storage: 'off' })) });
    render(<Dashboard userEmail="me@x.com" />);
    expect(await screen.findByText(/airtable isn.t configured/i)).toBeInTheDocument();
  });

  it('warns when Airtable is unavailable but keeps showing emails', async () => {
    stubFetch({ emails: () => json(payload({ storage: 'unavailable' })) });
    render(<Dashboard userEmail="me@x.com" />);
    expect(await screen.findByText(/airtable is unavailable/i)).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: /inbox/i })).getByText('Quarterly review')).toBeInTheDocument();
  });

  it('warns when a suggestion could not be saved', async () => {
    stubFetch({ suggest: () => json({ suggestion, saved: false }) });
    render(<Dashboard userEmail="me@x.com" />);
    expect(await screen.findByText(/couldn.t be saved to airtable/i)).toBeInTheDocument();
    expect(await screen.findByText('Asks to meet Friday.')).toBeInTheDocument();
  });

  it('keeps the email marked handled and warns when saving the flag fails', async () => {
    const user = userEvent.setup();
    stubFetch({ handled: () => json({ error: 'storage_unavailable' }, 503) });
    render(<Dashboard userEmail="me@x.com" />);
    await user.click(await screen.findByRole('button', { name: /mark handled/i }));
    expect(await screen.findByText(/handled status couldn.t be saved/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /mark not handled/i })).toBeInTheDocument();
  });

  it('does not blank stored suggestions or re-ask Claude when Airtable goes down mid-session', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let n = 0;
    const f = stubFetch({
      emails: () =>
        json(
          ++n === 1
            ? payload({ suggestions: { m1: suggestion, m2: suggestion } })
            : payload({ storage: 'unavailable' }),
        ),
    });
    render(<Dashboard userEmail="me@x.com" />);
    expect(await screen.findByText('Asks to meet Friday.')).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(await screen.findByText(/airtable is unavailable/i)).toBeInTheDocument();
    expect(screen.getByText('Asks to meet Friday.')).toBeInTheDocument();
    expect(suggestCalls(f)).toHaveLength(0);
  });

  it('lets the server win after our handled change was saved and a later refresh disagrees', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    stubFetch({ emails: () => json(payload({ suggestions: { m1: suggestion, m2: suggestion } })) });
    render(<Dashboard userEmail="me@x.com" />);
    await user.click(await screen.findByRole('button', { name: /mark handled/i }));
    expect(await screen.findByRole('button', { name: /mark not handled/i })).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(await screen.findByRole('button', { name: /mark handled/i })).toBeInTheDocument();
  });

  it('clears the handled-save warning after a later save succeeds', async () => {
    const user = userEvent.setup();
    let n = 0;
    stubFetch({ handled: () => (++n === 1 ? json({ error: 'storage_unavailable' }, 503) : json({ ok: true })) });
    render(<Dashboard userEmail="me@x.com" />);
    await user.click(await screen.findByRole('button', { name: /mark handled/i }));
    expect(await screen.findByText(/handled status couldn.t be saved/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /mark not handled/i }));
    await waitFor(() => expect(screen.queryByText(/handled status couldn.t be saved/i)).not.toBeInTheDocument());
  });

  it('sends quick successive handled toggles one at a time, in order', async () => {
    const user = userEvent.setup();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let n = 0;
    const f = stubFetch({
      handled: () => (++n === 1 ? ({ then: (res: (v: Response) => void) => gate.then(() => res(json({ ok: true }))) } as never) : json({ ok: true })),
    });
    render(<Dashboard userEmail="me@x.com" />);
    await user.click(await screen.findByRole('button', { name: /mark handled/i }));
    await user.click(await screen.findByRole('button', { name: /mark not handled/i }));
    const calls = () => f.mock.calls.filter(([u]) => String(u).startsWith('/api/handled'));
    expect(calls()).toHaveLength(1);
    release();
    await waitFor(() => expect(calls()).toHaveLength(2));
    expect(calls().map(([, i]) => JSON.parse(String(i?.body)).handled)).toEqual([true, false]);
  });
});

