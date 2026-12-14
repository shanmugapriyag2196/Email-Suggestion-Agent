import { storeFromEnv } from '@/lib/airtable';
import { jsonError, logAirtable } from '@/lib/api-errors';
import { hasValidSession } from '@/lib/server-session';

export const dynamic = 'force-dynamic';

export async function POST(req: Request): Promise<Response> {
  if (!(await hasValidSession())) return jsonError('unauthenticated', 401);

  let id: unknown;
  let handled: unknown;
  try {
    ({ id, handled } = (await req.json()) as { id?: unknown; handled?: unknown });
  } catch {
    return jsonError('bad_request', 400);
  }
  if (typeof id !== 'string' || !id || id.length > 512 || typeof handled !== 'boolean') {
    return jsonError('bad_request', 400);
  }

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
