'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Email } from '@/lib/types';

export type EmailsStatus = 'loading' | 'ok' | 'error' | 'expired';

/** Loads the inbox and re-checks for new mail every `intervalMs` (default 60 s). */
export function useEmails(intervalMs = 60_000) {
  const [emails, setEmails] = useState<Email[]>([]);
  const [status, setStatus] = useState<EmailsStatus>('loading');

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/emails', { cache: 'no-store' });
      if (res.status === 401) return setStatus('expired');
      if (!res.ok) return setStatus('error');
      const data = (await res.json()) as { emails: Email[] };
      setEmails(data.emails);
      setStatus('ok');
    } catch {
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), intervalMs);
    return () => clearInterval(timer);
  }, [refresh, intervalMs]);

  return { emails, status, refresh };
}
