import { getAccessToken } from '@/auth';
import { storeFromEnv } from '@/lib/airtable';
import { fetchEmailById } from '@/lib/graph';
import { generateSuggestion } from '@/lib/suggest';
import { graphFailure, jsonError, logAirtable } from '@/lib/api-errors';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: Request): Promise<Response> {
  const access = await getAccessToken();
  if ('error' in access) return jsonError(access.error, 401);

  let id: unknown;
  let regenerate = false;
  try {
    const body = (await req.json()) as { id?: unknown; regenerate?: unknown };
    id = body.id;
    regenerate = body.regenerate === true;
  } catch {
    return jsonError('bad_request', 400);
  }
  if (typeof id !== 'string' || !id) return jsonError('bad_request', 400);

  const store = storeFromEnv();

  if (store && !regenerate) {
    try {
      const stored = (await store.getByMessageIds([id])).get(id)?.suggestion;
      if (stored) return Response.json({ suggestion: stored, saved: true });
    } catch (e) {
      logAirtable('lookup', e); // fall through and generate a fresh suggestion
    }
  }

  let email;
  try {
    email = await fetchEmailById(access.token, id);
  } catch (e) {
    return graphFailure(e);
  }
  if (!email) return jsonError('not_found', 404);

  let suggestion;
  try {
    suggestion = await generateSuggestion(email);
  } catch {
    return jsonError('suggestion_failed', 502);
  }

  let saved = false;
  if (store) {
    try {
      await store.saveSuggestion(id, suggestion);
      saved = true;
    } catch (e) {
      logAirtable('save', e); // shown to the user as "not saved"
    }
  }
  return Response.json({ suggestion, saved });
}
