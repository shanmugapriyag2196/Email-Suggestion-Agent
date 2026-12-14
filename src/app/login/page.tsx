'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

export default function LoginPage() {
  const router = useRouter();
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      if (res.ok) {
        router.replace('/');
        return;
      }
      setError(
        res.status === 503
          ? 'Sign-in is not configured yet. Set the passcode and session secret in Vercel.'
          : 'That passcode is incorrect.',
      );
    } catch {
      setError('Could not reach the server. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app login">
      <form className="card" onSubmit={submit}>
        <div className="login-head">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/vg-logo-white.png" alt="Value Global" width={143} height={34} />
        </div>
        <div className="login-body">
        <h1>Email Suggestions</h1>
        <label htmlFor="passcode">Passcode</label>
        <input
          id="passcode"
          type="password"
          autoComplete="current-password"
          value={passcode}
          onChange={(e) => setPasscode(e.target.value)}
          autoFocus
        />
        {error && <p className="notice error" role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={busy || !passcode}>Sign in</button>
        </div>
      </form>
    </div>
  );
}
