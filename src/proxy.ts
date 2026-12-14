import { NextResponse, type NextRequest } from 'next/server';
import { accessDecision } from '@/lib/access';
import { SESSION_COOKIE, verifySession } from '@/lib/session';

export function proxy(req: NextRequest) {
  const signedIn = verifySession(req.cookies.get(SESSION_COOKIE)?.value, process.env.SESSION_SECRET);
  const decision = accessDecision(signedIn, req.nextUrl.pathname);
  if (decision === 'unauthorized') return NextResponse.json({ error: 'unauthenticated' }, { status: 401 });
  if (decision === 'redirect') return NextResponse.redirect(new URL('/login', req.nextUrl.origin));
  return NextResponse.next();
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|vg-logo[a-z-]*\\.png).*)'] };
