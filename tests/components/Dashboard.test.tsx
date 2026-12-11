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

function stubFetch(opts: { emails?: () => Response | Promise<Response>; suggest?: () => Response } = {}) {
  const f = vi.fn(async (url: string) => {
    if (url.startsWith('/api/emails')) return opts.emails ? opts.emails() : json({ emails });
    if (url.startsWith('/api/suggest')) return opts.suggest ? opts.suggest() : json({ suggestion });
    throw new Error(`unexpected ${url}`);
  });
  vi.stubGlobal('fetch', f);
  return f;
}

beforeEach(() => localStorage.clear());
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
    stubFetch({ emails: () => json({ emails: [] }) });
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
    stubFetch({ emails: () => (++calls === 1 ? json({ emails }) : json({ error: 'rate_limited' }, 429)) });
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
});
