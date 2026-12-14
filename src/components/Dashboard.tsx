'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useEmails } from '@/hooks/useEmails';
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
  const { emails, suggestions: stored, handled: storedHandled, storage, status } = useEmails();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  // Local changes on top of what the server reports. A null suggestion means "cleared, regenerating".
  const [localSuggestions, setLocalSuggestions] = useState<Record<string, Suggestion | null>>({});
  const [handledOverride, setHandledOverride] = useState<Record<string, { value: boolean; confirmed: boolean }>>({});
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [authExpired, setAuthExpired] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [handledSaveFailed, setHandledSaveFailed] = useState(false);
  const inFlight = useRef<string | null>(null);
  const forced = useRef<Set<string>>(new Set());
  const handledVersion = useRef<Record<string, number>>({});
  const handledChain = useRef<Map<string, Promise<void>>>(new Map());

  const selected = emails.find((e) => e.id === selectedId) ?? emails[0] ?? null;

  const suggestions = useMemo(() => {
    const merged: Record<string, Suggestion> = { ...stored };
    for (const [id, s] of Object.entries(localSuggestions)) {
      if (s) merged[id] = s;
      else delete merged[id];
    }
    return merged;
  }, [stored, localSuggestions]);

  const handledIds = useMemo(() => {
    const set = new Set(storedHandled);
    for (const [id, { value }] of Object.entries(handledOverride)) {
      if (value) set.add(id);
      else set.delete(id);
    }
    return set;
  }, [storedHandled, handledOverride]);

  // A fresh server answer replaces local handled changes that were already saved, or that it agrees with.
  // Changes that are still being saved, or that failed to save, are kept.
  useEffect(() => {
    const server = new Set(storedHandled);
    setHandledOverride((prev) => {
      const entries = Object.entries(prev).filter(([id, o]) => !o.confirmed && server.has(id) !== o.value);
      return entries.length === Object.keys(prev).length ? prev : Object.fromEntries(entries);
    });
  }, [storedHandled]);

  // Generate suggestions one at a time: the selected email first, then the newest few.
  useEffect(() => {
    if (inFlight.current || authExpired) return;
    const candidates = [selected, ...emails.slice(0, PREFETCH)].filter((e): e is NonNullable<typeof e> => !!e);
    const next = candidates.find((e) => !suggestions[e.id] && !failed.has(e.id));
    if (!next) return;
    inFlight.current = next.id;
    setLoadingId(next.id);
    const regenerate = forced.current.delete(next.id);
    void (async () => {
      try {
        const res = await fetch('/api/suggest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(regenerate ? { id: next.id, regenerate: true } : { id: next.id }),
        });
        if (res.status === 401) {
          setAuthExpired(true);
          return;
        }
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { suggestion: Suggestion; saved?: boolean };
        setLocalSuggestions((p) => ({ ...p, [next.id]: data.suggestion }));
        if (data.saved === false) setSaveFailed(true);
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
    forced.current.add(id);
    setLocalSuggestions((p) => ({ ...p, [id]: null }));
    setFailed((p) => {
      const n = new Set(p);
      n.delete(id);
      return n;
    });
  }

  function toggleHandled(id: string) {
    const value = !handledIds.has(id);
    const version = (handledVersion.current[id] ?? 0) + 1;
    handledVersion.current[id] = version;
    setHandledOverride((p) => ({ ...p, [id]: { value, confirmed: false } }));
    // Saves for one email run one after another so the last click is the last write.
    const previous = handledChain.current.get(id) ?? Promise.resolve();
    const run = previous.then(async () => {
      try {
        const res = await fetch('/api/handled', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, handled: value }),
        });
        if (!res.ok) throw new Error(String(res.status));
        setHandledSaveFailed(false);
        if (handledVersion.current[id] === version) {
          setHandledOverride((p) => (p[id] ? { ...p, [id]: { ...p[id], confirmed: true } } : p));
        }
      } catch {
        setHandledSaveFailed(true);
      }
    });
    handledChain.current.set(id, run);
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
      {storage === 'off' && status === 'ok' && (
        <div className="banner">Airtable isn&apos;t configured, so suggestions are not saved.</div>
      )}
      {storage === 'unavailable' && (
        <div className="banner">Airtable is unavailable, so suggestions and handled status are not being saved.</div>
      )}
      {saveFailed && <div className="banner">Some suggestions couldn&apos;t be saved to Airtable.</div>}
      {handledSaveFailed && <div className="banner">Handled status couldn&apos;t be saved.</div>}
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
