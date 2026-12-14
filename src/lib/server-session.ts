import { cookies } from 'next/headers';
import { SESSION_COOKIE, verifySession } from './session';

/** True when the request carries a valid dashboard session cookie. */
export async function hasValidSession(): Promise<boolean> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return verifySession(token, process.env.SESSION_SECRET);
}
