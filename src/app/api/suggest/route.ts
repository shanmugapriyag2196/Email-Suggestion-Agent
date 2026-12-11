import { getAccessToken } from '@/auth';
import { fetchEmailById } from '@/lib/graph';
import { generateSuggestion } from '@/lib/suggest';
import { graphFailure, jsonError } from '@/lib/api-errors';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: Request): Promise<Response> {
  const access = await getAccessToken();
  if ('error' in access) return jsonError(access.error, 401);

  let id: unknown;
  try {
    id = ((await req.json()) as { id?: unknown }).id;
  } catch {
    return jsonError('bad_request', 400);
  }
  if (typeof id !== 'string' || !id) return jsonError('bad_request', 400);

  let email;
  try {
    email = await fetchEmailById(access.token, id);
  } catch (e) {
    return graphFailure(e);
  }
  if (!email) return jsonError('not_found', 404);

  try {
    return Response.json({ suggestion: await generateSuggestion(email) });
  } catch {
    return jsonError('suggestion_failed', 502);
  }
}
