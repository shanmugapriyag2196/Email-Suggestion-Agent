import { storeFromEnv } from '@/lib/airtable';
import { jsonError, logAirtable } from '@/lib/api-errors';
import { checkIngestAuth } from '@/lib/ingest-auth';
import { checkBody, readJson } from '@/lib/ingest-schema';

export const dynamic = 'force-dynamic';

/** Tells the scheduled task which of these message ids already have a stored suggestion. */
export async function POST(req: Request): Promise<Response> {
  const denied = checkIngestAuth(req);
  if (denied) return denied;
  const store = storeFromEnv();
  if (!store) return jsonError('storage_unavailable', 503);

  const parsed = checkBody.safeParse(await readJson(req));
  if (!parsed.success) return jsonError('bad_request', 400);

  try {
    const stored = await store.getByMessageIds(parsed.data.ids);
    const known = parsed.data.ids.filter((id) => stored.get(id)?.suggestion);
    return Response.json({ known });
  } catch (e) {
    logAirtable('check', e);
    return jsonError('storage_unavailable', 503);
  }
}
