'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useEmails } from '@/hooks/useEmails';
import {
  clearCachedSuggestion, getCachedSuggestion, isHandled, setCachedSuggestion, setHandled,
} from '@/lib/cache';
import { applyFilter, computeStats, type Filter, type Item } from '@/lib/filters';
import type { Suggestion } from '@/lib/types';
import { EmailDetail } from './EmailDetail';
import { InboxList } from './InboxList';
import { StatsRow } from './StatsRow';
import { SuggestionPanel } from './SuggestionPanel';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'needsReply', label: 'Needs reply' },
  { id: 'high', label: 'High priority' },
  { id: 'handled', label: 'Handled' },
];
const SIGN_IN = '/api/auth/signin?callbackUrl=%2F';
/** Besides the selected email, suggestions are prepared for this many newest emails. */
const PREFETCH = 3;

export function Dashboard({ userEmail }: { userEmail: string }) {
  const { emails, status } = useEmails();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [suggestions, setSuggestions] = useState<Record<string, Suggestion>>({});
  const [handledIds, setHandledIds] = useState<Set<string>>(new Set());
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [authExpired, setAuthExpired] = useState(false);
  const inFlight = useRef<string | null>(null);

  const selected = emails.find((e) => e.id === selectedId) ?? emails[0] ?? null;

  // Pull cached suggestions and handled flags for whatever emails are on screen.
  useEffect(() => {
    setSuggestions((prev) => {
      const next = { ...prev };
      for (const e of emails) if (!next[e.id]) {
        const c = getCachedSuggestion(e.id);
        if (c) next[e.id] = c;
      }
      return next;
    });
    setHandledIds(new Set(emails.filter((e) => isHandled(e.id)).map((e) => e.id)));
  }, [emails]);

  // Generate suggestions one at a time: the selected email first, then the newest few.
  useEffect(() => {
    if (inFlight.current || authExpired) return;
    const candidates = [selected, ...emails.slice(0, PREFETCH)].filter((e): e is NonNullable<typeof e> => !!e);
    const next = candidates.find((e) => !suggestions[e.id] && !getCachedSuggestion(e.id) && !failed.has(e.id));
    if (!next) return;
    inFlight.current = next.id;
    setLoadingId(next.id);
    void (async () => {
      try {
        const res = await fetch('/api/suggest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: next.id }),
        });
        if (res.status === 401) {
          setAuthExpired(true);
          return;
        }
        if (!res.ok) throw new Error(String(res.status));
        const { suggestion } = (await res.json()) as { suggestion: Suggestion };
        setCachedSuggestion(next.id, suggestion);
        setSuggestions((p) => ({ ...p, [next.id]: suggestion }));
      } catch {
        setFailed((p) => new Set(p).add(next.id));
      } finally {
        inFlight.current = null;
        setLoadingId(null);
      }
    })();
  }, [emails, selected, suggestions, failed, authExpired]);

  const items: Item[] = useMemo(
    () => emails.map((email) => ({ email, suggestion: suggestions[email.id] ?? null, handled: handledIds.has(email.id) })),
    [emails, suggestions, handledIds],
  );
  const visible = applyFilter(items, filter);
  const stats = computeStats(items);
  const selectedItem = selected ? items.find((i) => i.email.id === selected.id) : undefined;

  function regenerate(id: string) {
    clearCachedSuggestion(id);
    setSuggestions((p) => {
      const { [id]: _removed, ...rest } = p;
      return rest;
    });
    setFailed((p) => {
      const n = new Set(p);
      n.delete(id);
      return n;
    });
  }

  function toggleHandled(id: string) {
    const value = !handledIds.has(id);
    setHandled(id, value);
    setHandledIds((p) => {
      const n = new Set(p);
      if (value) n.add(id);
      else n.delete(id);
      return n;
    });
  }

  const expired = status === 'expired' || authExpired;

  return (
    <div className="app">
      <header className="topbar">
        <h1>Email Suggestions</h1>
        <div className="who">
          <span>{userEmail}</span>
          <a href="/api/auth/signout">Sign out</a>
        </div>
      </header>

      {expired && (
        <div className="banner error">
          Your session has expired. <a href={SIGN_IN}>Sign in again</a>
        </div>
      )}
      {status === 'error' && emails.length > 0 && (
        <div className="banner">Couldn&apos;t refresh your inbox. Retrying in a minute.</div>
      )}

      {status === 'loading' && emails.length === 0 && <p className="state">Loading emails…</p>}
      {status === 'error' && emails.length === 0 && (
        <p className="state">Couldn&apos;t load your emails. Retrying in a minute.</p>
      )}
      {status === 'ok' && emails.length === 0 && <p className="state">No emails in your inbox yet.</p>}

      {emails.length > 0 && (
        <>
          <StatsRow stats={stats} />
          <div className="filters" role="group" aria-label="Filter">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                className={filter === f.id ? 'active' : ''}
                aria-pressed={filter === f.id}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
          <main className="split">
            <InboxList items={visible} selectedId={selected?.id ?? null} onSelect={setSelectedId} />
            {selected && selectedItem && (
              <section className="detail">
                <EmailDetail email={selected} />
                <SuggestionPanel
                  suggestion={selectedItem.suggestion}
                  loading={loadingId === selected.id}
                  failed={failed.has(selected.id)}
                  handled={selectedItem.handled}
                  onRegenerate={() => regenerate(selected.id)}
                  onRetry={() => regenerate(selected.id)}
                  onToggleHandled={() => toggleHandled(selected.id)}
                />
              </section>
            )}
          </main>
        </>
      )}
    </div>
  );
}
