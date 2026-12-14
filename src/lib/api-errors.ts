import { AirtableError } from './airtable';
import { GraphError } from './graph';

export function jsonError(error: string, status: number): Response {
  return Response.json({ error }, { status });
}

/** Maps a failure from Microsoft Graph to the API's error contract. */
export function graphFailure(e: unknown): Response {
  if (e instanceof GraphError) {
    if (e.status === 401 || e.status === 403) return jsonError('session_expired', 401);
    if (e.status === 429) return jsonError('rate_limited', 429);
  }
  return jsonError('graph_failed', 502);
}

/** Logs an Airtable failure for the server logs: status only, never ids, bodies or tokens. */
export function logAirtable(operation: string, e: unknown): void {
  console.error('[airtable]', operation, e instanceof AirtableError ? e.status : 'error');
}
