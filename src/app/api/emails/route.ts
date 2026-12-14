import { storeFromEnv } from '@/lib/airtable';
import { jsonError, logAirtable } from '@/lib/api-errors';
import { hasValidSession } from '@/lib/server-session';
import type { Suggestion } from '@/lib/types';

export const dynamic = 'force-dynamic';

const LIMIT = 50;

export async function GET(): Promise<Response> {
  if (!(await hasValidSession())) return jsonError('unauthenticated', 401);

  const store = storeFromEnv();
  const empty = { emails: [], suggestions: {}, handled: [] as string[] };
  if (!store) return Response.json({ ...empty, storage: 'off' });

  try {
    const items = await store.listRecent(LIMIT);
    const suggestions: Record<string, Suggestion> = {};
    const handled: string[] = [];
    for (const i of items) {
      if (i.suggestion) suggestions[i.email.id] = i.suggestion;
      if (i.handled) handled.push(i.email.id);
    }
    return Response.json({ emails: items.map((i) => i.email), suggestions, handled, storage: 'ok' });
  } catch (e) {
    logAirtable('list', e);
    return Response.json({ ...empty, storage: 'unavailable' });
  }
}
