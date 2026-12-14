'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Email, Suggestion } from '@/lib/types';

export type EmailsStatus = 'loading' | 'ok' | 'error' | 'expired';
export type Storage = 'ok' | 'off' | 'unavailable';

type EmailsResponse = {
  emails: Email[];
  suggestions?: Record<string, Suggestion>;
  handled?: string[];
  storage?: Storage;
};

/** Loads the inbox (with stored suggestions) and re-checks every `intervalMs` (default 60 s). */
export function useEmails(intervalMs = 60_000) {
  const [emails, setEmails] = useState<Email[]>([]);
  const [suggestions, setSuggestions] = useState<Record<string, Suggestion>>({});
  const [handled, setHandled] = useState<string[]>([]);
  const [storage, setStorage] = useState<Storage>('ok');
  const [status, setStatus] = useState<EmailsStatus>('loading');

  const sent = useRef(0);
  const applied = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++sent.current;
    try {
      const res = await fetch('/api/emails', { cache: 'no-store' });
      if (res.status === 401) return setStatus('expired');
      if (!res.ok) return setStatus('error');
      const data = (await res.json()) as EmailsResponse;
      if (mine < applied.current) return; // a newer response was already applied
      applied.current = mine;
      setEmails(data.emails);
      // While Airtable is down the server sends empty stored data; keep what we already know.
      if (data.storage !== 'unavailable') {
        setSuggestions(data.suggestions ?? {});
        setHandled(data.handled ?? []);
      }
      setStorage(data.storage ?? 'ok');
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

  return { emails, suggestions, handled, storage, status, refresh };
}
