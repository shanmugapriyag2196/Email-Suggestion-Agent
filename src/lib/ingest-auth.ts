import { createHash, timingSafeEqual } from 'node:crypto';
import { jsonError } from './api-errors';

const digest = (s: string) => createHash('sha256').update(s).digest();

/** Returns an error Response when the bearer token is missing or wrong, otherwise null. */
export function checkIngestAuth(req: Request): Response | null {
  const expected = process.env.INGEST_TOKEN;
  if (!expected) return jsonError('not_configured', 503);
  const header = req.headers.get('authorization') ?? '';
  const given = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!given || !timingSafeEqual(digest(given), digest(expected))) return jsonError('unauthorized', 401);
  return null;
}
