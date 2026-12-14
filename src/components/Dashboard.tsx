'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useEmails } from '@/hooks/useEmails';
import { applyFilter, computeStats, type Filter, type Item } from '@/lib/filters';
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

export function Dashboard() {
  const { emails, suggestions, handled: storedHandled, storage, status } = useEmails();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [handledOverride, setHandledOverride] = useState<Record<string, { value: boolean; confirmed: boolean }>>({});
  const [handledSaveFailed, setHandledSaveFailed] = useState(false);
  const handledVersion = useRef<Record<string, number>>({});
  const handledChain = useRef<Map<string, Promise<void>>>(new Map());

  const selected = emails.find((e) => e.id === selectedId) ?? emails[0] ?? null;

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

  const items: Item[] = useMemo(
    () => emails.map((email) => ({ email, suggestion: suggestions[email.id] ?? null, handled: handledIds.has(email.id) })),
    [emails, suggestions, handledIds],
  );
  const visible = applyFilter(items, filter);
  const stats = computeStats(items);
  const selectedItem = selected ? items.find((i) => i.email.id === selected.id) : undefined;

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

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/vg-logo-white.png" alt="Value Global" width={126} height={30} />
          <span className="divider" aria-hidden="true" />
          <h1>Email Suggestions</h1>
        </div>
        <div className="who">
          <form action="/api/logout" method="post">
            <button type="submit" className="link">Sign out</button>
          </form>
        </div>
      </header>

      {status === 'expired' && (
        <div className="banner error">
          Your session has expired. <a href="/login">Sign in again</a>
        </div>
      )}
      {storage === 'off' && status === 'ok' && (
        <div className="banner">Airtable isn&apos;t configured, so no emails can be shown.</div>
      )}
      {storage === 'unavailable' && (
        <div className="banner">Airtable is unavailable. Showing the last data loaded; changes may not be saved.</div>
      )}
      {handledSaveFailed && <div className="banner">Handled status couldn&apos;t be saved.</div>}
      {status === 'error' && emails.length > 0 && (
        <div className="banner">Couldn&apos;t refresh your inbox. Retrying in a minute.</div>
      )}

      {status === 'loading' && emails.length === 0 && <p className="state">Loading emails…</p>}
      {status === 'ok' && storage === 'unavailable' && emails.length === 0 && (
        <p className="state">Nothing to show yet. Airtable will be retried in a minute.</p>
      )}
      {status === 'error' && emails.length === 0 && (
        <p className="state">Couldn&apos;t load your emails. Retrying in a minute.</p>
      )}
      {status === 'ok' && storage === 'ok' && emails.length === 0 && (
        <p className="state">No emails yet. New emails appear here after the next scheduled check.</p>
      )}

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
                  handled={selectedItem.handled}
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
