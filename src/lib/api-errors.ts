import { AirtableError } from './airtable';

export function jsonError(error: string, status: number): Response {
  return Response.json({ error }, { status });
}

/** Logs an Airtable failure for the server logs: status only, never ids, bodies or tokens. */
export function logAirtable(operation: string, e: unknown): void {
  console.error('[airtable]', operation, e instanceof AirtableError ? e.status : 'error');
}
