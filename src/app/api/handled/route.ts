import { getAccessToken } from '@/auth';
import { storeFromEnv } from '@/lib/airtable';
import { jsonError, logAirtable } from '@/lib/api-errors';

export const dynamic = 'force-dynamic';

export async function POST(req: Request): Promise<Response> {
  const access = await getAccessToken();
  if ('error' in access) return jsonError(access.error, 401);

  let id: unknown;
  let handled: unknown;
  try {
    ({ id, handled } = (await req.json()) as { id?: unknown; handled?: unknown });
  } catch {
    return jsonError('bad_request', 400);
  }
  if (typeof id !== 'string' || !id || typeof handled !== 'boolean') return jsonError('bad_request', 400);

  const store = storeFromEnv();
  if (!store) return jsonError('storage_unavailable', 503);
  try {
    await store.setHandled(id, handled);
    return Response.json({ ok: true });
  } catch (e) {
    logAirtable('handled', e);
    return jsonError('storage_unavailable', 503);
  }
}
