import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Dashboard } from '@/components/Dashboard';
import type { Email, Suggestion } from '@/lib/types';

const mkEmail = (id: string, subject: string, fromName: string): Email => ({
  id, subject, fromName, fromAddress: `${fromName.toLowerCase().replace(' ', '.')}@client.com`,
  receivedAt: '2026-12-14T09:30:00Z', isRead: false, bodyText: `Preview of ${subject}`, preview: `Preview of ${subject}`,
  outlookLink: `https://outlook.office365.com/owa/?ItemID=${id}`,
});
const emails = [mkEmail('m1', 'Quarterly review', 'Asha Rao'), mkEmail('m2', 'Invoice question', 'Ben Cole')];
const suggestion: Suggestion = {
  summary: 'Asks to meet Friday.', priority: 'High', replyNeeded: true,
  suggestedReply: 'Hi, Friday works in principle.', keyPoints: ['Meeting request'], risks: ['Time not stated'],
};

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const payload = (over: Record<string, unknown> = {}) => ({
  emails, suggestions: { m1: suggestion, m2: { ...suggestion, priority: 'Low', summary: 'Invoice query.' } },
  handled: [], storage: 'ok', ...over,
});

function stubFetch(opts: { emails?: () => Response | Promise<Response>; handled?: () => Response } = {}) {
  const f = vi.fn(async (url: string, _init?: RequestInit) => {
    if (url.startsWith('/api/emails')) return opts.emails ? opts.emails() : json(payload());
    if (url.startsWith('/api/handled')) return opts.handled ? opts.handled() : json({ ok: true });
    throw new Error(`unexpected ${url}`);
  });
  vi.stubGlobal('fetch', f);
  return f;
}
const handledCalls = (f: ReturnType<typeof stubFetch>) => f.mock.calls.filter(([u]) => String(u).startsWith('/api/handled'));
const inbox = () => screen.findByRole('list', { name: /inbox/i });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Dashboard', () => {
  it('shows a loading state first', () => {
    stubFetch({ emails: () => new Promise<Response>(() => {}) });
    render(<Dashboard />);
    expect(screen.getByText(/loading emails/i)).toBeInTheDocument();
  });

  it('explains an empty inbox and when emails arrive', async () => {
    stubFetch({ emails: () => json(payload({ emails: [], suggestions: {} })) });
    render(<Dashboard />);
    expect(await screen.findByText(/no emails yet/i)).toBeInTheDocument();
    expect(screen.getByText(/next scheduled check/i)).toBeInTheDocument();
  });

  it('lists emails with sender, subject and priority badges, plus summary counts', async () => {
    stubFetch();
    render(<Dashboard />);
    const list = await inbox();
    expect(within(list).getByText('Quarterly review')).toBeInTheDocument();
    expect(within(list).getByText('Asha Rao')).toBeInTheDocument();
    expect(within(list).getByText('High')).toBeInTheDocument();
    expect(within(list).getByText('Low')).toBeInTheDocument();
    const stats = screen.getByRole('region', { name: /summary/i });
    expect(within(stats).getByText('High priority').previousSibling).toHaveTextContent('1');
  });

  it('shows the selected email, its AI summary, suggested reply and an Outlook link', async () => {
    const user = userEvent.setup();
    stubFetch();
    render(<Dashboard />);
    await user.click(within(await inbox()).getByText('Invoice question'));
    expect(await screen.findByRole('heading', { name: 'Invoice question' })).toBeInTheDocument();
    expect(within(screen.getByRole('article')).getByText('Preview of Invoice question')).toBeInTheDocument();
    expect(screen.getByText('Invoice query.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /open in outlook/i })).toHaveAttribute(
      'href', 'https://outlook.office365.com/owa/?ItemID=m2',
    );
    expect(screen.getByRole('button', { name: /copy reply/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /mark handled/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /regenerate/i })).not.toBeInTheDocument();
  });

  it('says a suggestion is coming when an email has none yet', async () => {
    stubFetch({ emails: () => json(payload({ suggestions: {} })) });
    render(<Dashboard />);
    expect(await screen.findByText(/suggestion will appear after the next scheduled check/i)).toBeInTheDocument();
  });

  it('copies the suggested reply', async () => {
    const user = userEvent.setup();
    stubFetch();
    render(<Dashboard />);
    await user.click(await screen.findByRole('button', { name: /copy reply/i }));
    expect(await navigator.clipboard.readText()).toBe('Hi, Friday works in principle.');
    expect(await screen.findByRole('button', { name: /copied/i })).toBeInTheDocument();
  });

  it('saves handled status through the server and moves the email to Handled', async () => {
    const user = userEvent.setup();
    const f = stubFetch();
    render(<Dashboard />);
    await user.click(await screen.findByRole('button', { name: /mark handled/i }));
    await waitFor(() => expect(JSON.parse(String(handledCalls(f)[0][1]?.body))).toEqual({ id: 'm1', handled: true }));
    await user.click(screen.getByRole('button', { name: 'Handled' }));
    const list = screen.getByRole('list', { name: /inbox/i });
    expect(within(list).getByText('Quarterly review')).toBeInTheDocument();
    expect(within(list).queryByText('Invoice question')).not.toBeInTheDocument();
  });

  it('shows emails that the server reports as handled under Handled', async () => {
    const user = userEvent.setup();
    stubFetch({ emails: () => json(payload({ handled: ['m2'] })) });
    render(<Dashboard />);
    await inbox();
    await user.click(screen.getByRole('button', { name: 'Handled' }));
    const list = screen.getByRole('list', { name: /inbox/i });
    expect(within(list).getByText('Invoice question')).toBeInTheDocument();
    expect(within(list).queryByText('Quarterly review')).not.toBeInTheDocument();
  });

  it('filters to emails that need a reply', async () => {
    const user = userEvent.setup();
    stubFetch({
      emails: () => json(payload({ suggestions: { m1: suggestion, m2: { ...suggestion, replyNeeded: false } } })),
    });
    render(<Dashboard />);
    await inbox();
    await user.click(screen.getByRole('button', { name: 'Needs reply' }));
    const list = screen.getByRole('list', { name: /inbox/i });
    expect(within(list).getByText('Quarterly review')).toBeInTheDocument();
    expect(within(list).queryByText('Invoice question')).not.toBeInTheDocument();
  });

  it('asks the owner to sign in again when the session has expired', async () => {
    stubFetch({ emails: () => json({ error: 'unauthenticated' }, 401) });
    render(<Dashboard />);
    expect(await screen.findByRole('link', { name: /sign in again/i })).toHaveAttribute('href', '/login');
  });

  it('has a sign-out control that posts to the logout route', async () => {
    stubFetch();
    render(<Dashboard />);
    await inbox();
    const form = screen.getByRole('button', { name: /sign out/i }).closest('form');
    expect(form).toHaveAttribute('action', '/api/logout');
    expect(form).toHaveAttribute('method', 'post');
  });

  it('says so on first load when Airtable is unavailable', async () => {
    stubFetch({ emails: () => json(payload({ storage: 'unavailable', emails: [], suggestions: {} })) });
    render(<Dashboard />);
    expect(await screen.findByText(/airtable is unavailable/i)).toBeInTheDocument();
    expect(screen.getByText(/nothing to show yet/i)).toBeInTheDocument();
  });

  it('warns when Airtable is not configured', async () => {
    stubFetch({ emails: () => json(payload({ storage: 'off', emails: [], suggestions: {} })) });
    render(<Dashboard />);
    expect(await screen.findByText(/airtable isn.t configured/i)).toBeInTheDocument();
  });

  it('keeps the last emails and suggestions on screen when Airtable goes down mid-session', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let n = 0;
    stubFetch({
      emails: () => json(++n === 1 ? payload() : payload({ storage: 'unavailable', emails: [], suggestions: {} })),
    });
    render(<Dashboard />);
    const list = await inbox();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(await screen.findByText(/airtable is unavailable/i)).toBeInTheDocument();
    expect(within(list).getByText('Quarterly review')).toBeInTheDocument();
  });

  it('checks for new emails every 60 seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const f = stubFetch();
    render(<Dashboard />);
    await inbox();
    const count = () => f.mock.calls.filter(([u]) => String(u).startsWith('/api/emails')).length;
    expect(count()).toBe(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(count()).toBe(2);
  });

  it('keeps showing emails and a notice when a refresh fails', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let n = 0;
    stubFetch({ emails: () => (++n === 1 ? json(payload()) : json({ error: 'x' }, 500)) });
    render(<Dashboard />);
    const list = await inbox();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(await screen.findByText(/retrying/i)).toBeInTheDocument();
    expect(within(list).getByText('Quarterly review')).toBeInTheDocument();
  });

  it('keeps the email marked handled and warns when saving the flag fails', async () => {
    const user = userEvent.setup();
    stubFetch({ handled: () => json({ error: 'storage_unavailable' }, 503) });
    render(<Dashboard />);
    await user.click(await screen.findByRole('button', { name: /mark handled/i }));
    expect(await screen.findByText(/handled status couldn.t be saved/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /mark not handled/i })).toBeInTheDocument();
  });

  it('lets the server win after our handled change was saved and a later refresh disagrees', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    stubFetch();
    render(<Dashboard />);
    await user.click(await screen.findByRole('button', { name: /mark handled/i }));
    expect(await screen.findByRole('button', { name: /mark not handled/i })).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(await screen.findByRole('button', { name: /mark handled/i })).toBeInTheDocument();
  });

  it('clears the handled-save warning after a later save succeeds', async () => {
    const user = userEvent.setup();
    let n = 0;
    stubFetch({ handled: () => (++n === 1 ? json({ error: 'storage_unavailable' }, 503) : json({ ok: true })) });
    render(<Dashboard />);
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
      handled: () =>
        ++n === 1
          ? ({ then: (res: (v: Response) => void) => gate.then(() => res(json({ ok: true }))) } as never)
          : json({ ok: true }),
    });
    render(<Dashboard />);
    await user.click(await screen.findByRole('button', { name: /mark handled/i }));
    await user.click(await screen.findByRole('button', { name: /mark not handled/i }));
    expect(handledCalls(f)).toHaveLength(1);
    release();
    await waitFor(() => expect(handledCalls(f)).toHaveLength(2));
    expect(handledCalls(f).map(([, i]) => JSON.parse(String(i?.body)).handled)).toEqual([true, false]);
  });
});
