import { getAccessToken } from '@/auth';
import { storeFromEnv } from '@/lib/airtable';
import { fetchRecentEmails } from '@/lib/graph';
import { graphFailure, jsonError, logAirtable } from '@/lib/api-errors';
import type { Suggestion } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const access = await getAccessToken();
  if ('error' in access) return jsonError(access.error, 401);

  let emails;
  try {
    emails = await fetchRecentEmails(access.token);
  } catch (e) {
    return graphFailure(e);
  }

  const store = storeFromEnv();
  const suggestions: Record<string, Suggestion> = {};
  const handled: string[] = [];
  let storage: 'ok' | 'off' | 'unavailable' = store ? 'ok' : 'off';
  if (store) {
    try {
      const stored = await store.getByMessageIds(emails.map((e) => e.id));
      for (const [id, entry] of stored) {
        if (entry.suggestion) suggestions[id] = entry.suggestion;
        if (entry.handled) handled.push(id);
      }
    } catch (e) {
      logAirtable('lookup', e);
      storage = 'unavailable';
    }
  }
  return Response.json({ emails, suggestions, handled, storage });
}
