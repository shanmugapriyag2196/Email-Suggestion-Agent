import { describe, it, expect, beforeEach } from 'vitest';
import { getCachedSuggestion, setCachedSuggestion, isHandled, setHandled, clearCachedSuggestion } from '@/lib/cache';
import type { Suggestion } from '@/lib/types';

const s: Suggestion = {
  summary: 'x', priority: 'High', replyNeeded: true, suggestedReply: 'r', keyPoints: ['k'], risks: [],
};

beforeEach(() => localStorage.clear());

describe('suggestion cache', () => {
  it('round-trips a suggestion', () => {
    setCachedSuggestion('m1', s);
    expect(getCachedSuggestion('m1')).toEqual(s);
  });
  it('returns null when nothing is cached', () => {
    expect(getCachedSuggestion('none')).toBeNull();
  });
  it('returns null for malformed stored data', () => {
    localStorage.setItem('esd:suggestion:m1', '{not json');
    expect(getCachedSuggestion('m1')).toBeNull();
    localStorage.setItem('esd:suggestion:m2', JSON.stringify({ summary: 1 }));
    expect(getCachedSuggestion('m2')).toBeNull();
  });
  it('can clear one suggestion', () => {
    setCachedSuggestion('m1', s);
    clearCachedSuggestion('m1');
    expect(getCachedSuggestion('m1')).toBeNull();
  });
});

describe('handled set', () => {
  it('marks and unmarks an email', () => {
    expect(isHandled('m1')).toBe(false);
    setHandled('m1', true);
    expect(isHandled('m1')).toBe(true);
    setHandled('m1', false);
    expect(isHandled('m1')).toBe(false);
  });
  it('survives corrupted stored data', () => {
    localStorage.setItem('esd:handled', 'garbage');
    expect(isHandled('m1')).toBe(false);
    setHandled('m1', true);
    expect(isHandled('m1')).toBe(true);
  });
});
