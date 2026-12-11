import { z } from 'zod';
import type { Suggestion } from './types';

const KEY = (id: string) => `esd:suggestion:${id}`;
const HANDLED = 'esd:handled';

const suggestionSchema = z.object({
  summary: z.string(),
  priority: z.enum(['High', 'Medium', 'Low']),
  replyNeeded: z.boolean(),
  suggestedReply: z.string(),
  keyPoints: z.array(z.string()),
  risks: z.array(z.string()),
});

function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

export function getCachedSuggestion(id: string): Suggestion | null {
  const parsed = suggestionSchema.safeParse(read(KEY(id)));
  return parsed.success ? parsed.data : null;
}

export function setCachedSuggestion(id: string, s: Suggestion): void {
  try {
    localStorage.setItem(KEY(id), JSON.stringify(s));
  } catch {
    /* storage full or unavailable: suggestion just won't be cached */
  }
}

export function clearCachedSuggestion(id: string): void {
  try {
    localStorage.removeItem(KEY(id));
  } catch {
    /* ignore */
  }
}

function handledSet(): Set<string> {
  const v = read(HANDLED);
  return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
}

export function isHandled(id: string): boolean {
  return handledSet().has(id);
}

export function setHandled(id: string, value: boolean): void {
  const set = handledSet();
  if (value) set.add(id);
  else set.delete(id);
  try {
    localStorage.setItem(HANDLED, JSON.stringify([...set]));
  } catch {
    /* ignore */
  }
}
