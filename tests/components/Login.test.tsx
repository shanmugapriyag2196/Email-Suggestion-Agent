import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const replace = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace, refresh: vi.fn() }) }));

import LoginPage from '@/app/login/page';

afterEach(() => {
  vi.unstubAllGlobals();
  replace.mockReset();
});

const stub = (status: number) => vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status })));

describe('LoginPage', () => {
  it('posts the passcode and goes to the dashboard on success', async () => {
    const user = userEvent.setup();
    stub(200);
    render(<LoginPage />);
    await user.type(screen.getByLabelText(/passcode/i), 'correct horse');
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe('/api/login');
    expect(JSON.parse(String(init?.body))).toEqual({ passcode: 'correct horse' });
  });
  it('shows an error for a wrong passcode and stays on the page', async () => {
    const user = userEvent.setup();
    stub(401);
    render(<LoginPage />);
    await user.type(screen.getByLabelText(/passcode/i), 'nope');
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByText(/passcode is incorrect/i)).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });
  it('explains when sign-in is not configured', async () => {
    const user = userEvent.setup();
    stub(503);
    render(<LoginPage />);
    await user.type(screen.getByLabelText(/passcode/i), 'x');
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByText(/not configured/i)).toBeInTheDocument();
  });
});
