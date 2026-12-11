import { describe, it, expect } from 'vitest';
import { applyFilter, computeStats, type Item } from '@/lib/filters';
import type { Email, Suggestion } from '@/lib/types';

const email = (id: string, isRead = false): Email => ({
  id, subject: id, fromName: id, fromAddress: `${id}@x.com`, receivedAt: '2026-12-10T09:00:00Z',
  isRead, bodyText: '', preview: '',
});
const sug = (priority: Suggestion['priority'], replyNeeded: boolean): Suggestion => ({
  summary: '', priority, replyNeeded, suggestedReply: '', keyPoints: [], risks: [],
});

const items: Item[] = [
  { email: email('a'), suggestion: sug('High', true), handled: false },
  { email: email('b', true), suggestion: sug('Low', false), handled: false },
  { email: email('c'), suggestion: sug('High', true), handled: true },
  { email: email('d'), suggestion: null, handled: false },
];
const ids = (xs: Item[]) => xs.map((i) => i.email.id);

describe('applyFilter', () => {
  it('all returns everything', () => expect(ids(applyFilter(items, 'all'))).toEqual(['a', 'b', 'c', 'd']));
  it('needsReply excludes handled and no-reply items', () =>
    expect(ids(applyFilter(items, 'needsReply'))).toEqual(['a']));
  it('high excludes handled items', () => expect(ids(applyFilter(items, 'high'))).toEqual(['a']));
  it('handled returns only handled items', () => expect(ids(applyFilter(items, 'handled'))).toEqual(['c']));
});

describe('computeStats', () => {
  it('counts unread, needs-reply and high; items without a suggestion count as neither', () => {
    expect(computeStats(items)).toEqual({ newCount: 3, needsReply: 1, high: 1 });
  });
  it('is all zero for an empty inbox', () => {
    expect(computeStats([])).toEqual({ newCount: 0, needsReply: 0, high: 0 });
  });
});
