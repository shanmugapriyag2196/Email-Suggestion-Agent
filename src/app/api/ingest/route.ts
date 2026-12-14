import { storeFromEnv } from '@/lib/airtable';
import { jsonError, logAirtable } from '@/lib/api-errors';
import { checkIngestAuth } from '@/lib/ingest-auth';
import { ingestBody, readJson } from '@/lib/ingest-schema';

export const dynamic = 'force-dynamic';

export async function POST(req: Request): Promise<Response> {
  const denied = checkIngestAuth(req);
  if (denied) return denied;
  const store = storeFromEnv();
  if (!store) return jsonError('storage_unavailable', 503);

  const parsed = ingestBody.safeParse(await readJson(req));
  if (!parsed.success) return jsonError('bad_request', 400);

  try {
    await store.saveEmails(parsed.data.emails);
    return Response.json({ saved: parsed.data.emails.length });
  } catch (e) {
    logAirtable('ingest', e);
    return jsonError('storage_unavailable', 503);
  }
}
