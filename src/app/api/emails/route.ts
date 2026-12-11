import { getAccessToken } from '@/auth';
import { fetchRecentEmails } from '@/lib/graph';
import { graphFailure, jsonError } from '@/lib/api-errors';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const access = await getAccessToken();
  if ('error' in access) return jsonError(access.error, 401);
  try {
    const emails = await fetchRecentEmails(access.token);
    return Response.json({ emails });
  } catch (e) {
    return graphFailure(e);
  }
}
