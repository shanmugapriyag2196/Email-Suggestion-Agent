import { checkPasscode, sessionCookie, signSession } from '@/lib/session';
import { jsonError } from '@/lib/api-errors';

export const dynamic = 'force-dynamic';

const FAIL_DELAY_MS = 600;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function POST(req: Request): Promise<Response> {
  let passcode: unknown;
  try {
    passcode = ((await req.json()) as { passcode?: unknown }).passcode;
  } catch {
    return jsonError('bad_request', 400);
  }
  if (typeof passcode !== 'string') return jsonError('bad_request', 400);

  const expected = process.env.DASHBOARD_PASSCODE;
  const secret = process.env.SESSION_SECRET;
  if (!expected || !secret) return jsonError('not_configured', 503);

  if (!checkPasscode(passcode, expected)) {
    await sleep(FAIL_DELAY_MS); // slows down guessing
    return jsonError('invalid_passcode', 401);
  }
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Set-Cookie': sessionCookie(signSession(secret)) },
  });
}
